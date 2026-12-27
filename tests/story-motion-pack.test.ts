import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { assetConfig } from "../src/config/assets";
import {
  MOTION_PACK_FORMAT,
  assemblePrefabWithMotionPacks,
  extractNeededMotions,
  mergeMotionPacksIntoPrefab,
  prefabClipNames,
} from "../src/lib/story/assembly/motion-pack";
import { createStoryAssemblyFetch } from "../src/lib/story/assembly/fetch";
import { loadStoryStore } from "../node_modules/ournotes-player/src/story/assets.js";
// @ts-expect-error internal pure-math prefab class of ournotes-player
import { Prefab } from "../node_modules/ournotes-player/src/engine/prefab.js";
import { Live2DClip, Live2DFadeMotion } from "../node_modules/ournotes-player/src/live2d/motion.js";
import { ModelSession } from "../node_modules/ournotes-player/src/live2d/session.js";
import { ModelPlayer } from "../node_modules/ournotes-player/src/live2d/player.js";
import { findPythonParity } from "./helpers/python-parity";

const pythonParity = findPythonParity("updater.story_motion_packs");
const hasPythonParity = pythonParity !== null;
const POOL_CDN = "https://pool-cdn.example.test/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;

const savedPoolCdn = assetConfig.poolCdn;
const savedStoryPoolCdn = assetConfig.storyPoolCdn;
Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN });

const tempDirs: string[] = [];
afterAll(() => {
  Object.assign(assetConfig, { poolCdn: savedPoolCdn, storyPoolCdn: savedStoryPoolCdn });
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

function runPython(script: string, input: unknown): unknown {
  if (!pythonParity) throw new Error("Python story_motion_packs parity is unavailable");
  const result = spawnSync(pythonParity.pythonExe, ["-B", "-c", script], {
    cwd: pythonParity.assetsRoot,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: pythonParity.assetsRoot },
    input: JSON.stringify(input),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`python failed (${result.status}): ${result.stderr}`);
  return JSON.parse(result.stdout);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function splitModelPrefabFixture(
  prefab: Record<string, any>,
  options: { defaultMotions?: string[]; poolAssetsDir?: string } = {},
): {
  core_prefab: Record<string, unknown>;
  packs: Array<Record<string, unknown>>;
  motion_index: Record<string, { asset: string; size: number; stored: number }>;
} {
  const chComp = prefab.nodes
    .flatMap((n: Record<string, any>) => (Array.isArray(n.components) ? n.components : []))
    .find((c: Record<string, any>) => c.class === "Live2DCharacter" || c.type === "Live2DCharacter");
  const fcComp = prefab.nodes
    .flatMap((n: Record<string, any>) => (Array.isArray(n.components) ? n.components : []))
    .find((c: Record<string, any>) => c.class === "CubismFadeController" || c.type === "CubismFadeController");

  const originalClips: Array<Record<string, any>> = structuredClone(chComp?._motionList ?? []);
  const fadeList = fcComp?.CubismFadeMotionList;
  const fadeIds: unknown[] = [...(fadeList?.MotionInstanceIds ?? [])];
  const fadeObjs: unknown[] = structuredClone(fadeList?.CubismFadeMotionObjects ?? []);

  const defaults = new Set<string>((options.defaultMotions ?? []).filter((d) => typeof d === "string" && d));
  if (typeof chComp?.DefaultMotionName === "string" && chComp.DefaultMotionName) defaults.add(chComp.DefaultMotionName);
  if (!defaults.size && originalClips.length) defaults.add(originalClips[0]!.clip);

  const instanceIdOf = (clip: Record<string, any>) => {
    const ev = Array.isArray(clip.events)
      ? clip.events.slice().reverse().find((e: Record<string, unknown>) => e && e.functionName === "InstanceId" && "intParameter" in e)
      : undefined;
    if (ev) return ev.intParameter;
    return "instanceId" in clip ? clip.instanceId : null;
  };

  const keptClips: Array<Record<string, unknown>> = [];
  const packs: Array<Record<string, unknown>> = [];
  const keptIds = new Set<unknown>();

  originalClips.forEach((clip, idx) => {
    const name = clip.clip;
    if (!name) return;
    const cid = instanceIdOf(clip);
    if (defaults.has(name)) {
      keptClips.push(structuredClone(clip));
      if (cid !== null) keptIds.add(cid);
      return;
    }
    let fade = (idx < fadeIds.length && fadeIds[idx] === cid && fadeObjs[idx] && typeof fadeObjs[idx] === "object")
      ? fadeObjs[idx]
      : fadeIds.findIndex((id) => id === cid) >= 0
        ? fadeObjs[fadeIds.findIndex((id) => id === cid)]
        : undefined;
    if (!fade || typeof fade !== "object") {
      fade = fadeObjs.find((f) => f && typeof f === "object" && (f as Record<string, unknown>).m_Name === `${name}.fade`);
    }
    packs.push({
      format: MOTION_PACK_FORMAT,
      name,
      clip: structuredClone(clip),
      fade: fade && typeof fade === "object" ? structuredClone(fade) : null,
      instanceId: cid,
      order: idx,
    });
  });

  const removedIds = new Set(packs.map((p) => p.instanceId).filter((id) => id !== null && !keptIds.has(id)));
  const removedFadeNames = new Set(packs.map((p) => `${p.name}.fade`));
  const nextIds: unknown[] = [];
  const nextObjs: unknown[] = [];
  const pairCount = Math.max(fadeIds.length, fadeObjs.length);
  for (let k = 0; k < pairCount; k++) {
    const fid = k < fadeIds.length ? fadeIds[k] : null;
    const fobj = k < fadeObjs.length ? fadeObjs[k] : null;
    const fname = fobj && typeof fobj === "object" ? (fobj as Record<string, unknown>).m_Name : undefined;
    const isRemoved = (fid !== null && removedIds.has(fid))
      || (typeof fname === "string" && removedFadeNames.has(fname) && !keptIds.has(fid));
    if (!isRemoved) {
      nextIds.push(fid);
      nextObjs.push(structuredClone(fobj));
    }
  }

  const corePrefab = structuredClone(prefab);
  const coreChComp = corePrefab.nodes
    .flatMap((n: Record<string, any>) => (Array.isArray(n.components) ? n.components : []))
    .find((c: Record<string, any>) => c.class === "Live2DCharacter");
  coreChComp._motionList = keptClips;
  const coreFcComp = corePrefab.nodes
    .flatMap((n: Record<string, any>) => (Array.isArray(n.components) ? n.components : []))
    .find((c: Record<string, any>) => c.class === "CubismFadeController");
  coreFcComp.CubismFadeMotionList.MotionInstanceIds = nextIds;
  coreFcComp.CubismFadeMotionList.CubismFadeMotionObjects = nextObjs;
  corePrefab.motionNames = [...new Set(originalClips.map((c) => c.clip).filter(Boolean))];

  const motionIndex: Record<string, { asset: string; size: number; stored: number }> = {};
  if (options.poolAssetsDir) {
    mkdirSync(options.poolAssetsDir, { recursive: true });
    for (const pack of packs) {
      const raw = new TextEncoder().encode(canonicalJson(pack));
      const digest = createHash("sha256").update(raw).digest("hex");
      const gz = gzipSync(raw, { level: 6, mtime: 0 });
      writeFileSync(join(options.poolAssetsDir, `${digest}.json.gz`), gz);
      motionIndex[pack.name as string] = { asset: `assets/${digest}.json.gz`, size: raw.byteLength, stored: gz.byteLength };
    }
    corePrefab.motionIndex = structuredClone(motionIndex);
  }

  return { core_prefab: corePrefab, packs, motion_index: motionIndex };
}

function makeClip(name: string, instanceId: number, seed: number) {
  return {
    clip: name,
    sampleRate: 30,
    wrapMode: 1,
    startTime: 0,
    stopTime: 1.5 + (seed % 4) * 0.25,
    loopTime: seed % 3 === 0,
    cycleOffset: 0,
    events: [{ time: 0, functionName: "InstanceId", data: "", floatParameter: 0, intParameter: instanceId, messageOptions: 1 }],
    bindings: [{ path: "Parameters/ParamAngleX", class: "CubismParameter", attribute: "Value" }],
    streamed: {
      curveCount: 1,
      frames: [
        [0, [[0, 0, 0.2, 0, 0.5]]],
        [1.5, [[0, 1, 0, -0.2, 0.5]]],
      ],
    },
    dense: { curveCount: 0 },
    constant: [],
  };
}

function makeFade(name: string, seed: number) {
  return {
    asset: "CubismFadeMotionData",
    name: `${name}.fade`,
    m_Name: `${name}.fade`,
    m_Enabled: 1,
    MotionName: `Assets/motions/${name}.motion3.json`,
    ModelFadeInTime: 0.5,
    ModelFadeOutTime: 0.5,
    FadeInTime: 0.4 + (seed % 5) * 0.02,
    FadeOutTime: 0.3,
    ParameterIds: ["ParamAngleX"],
    ParameterCurves: [{ m_Curve: [{ time: 0, value: 1 }, { time: 1.5, value: 0 }] }],
    ParameterFadeInTimes: [0.4],
    ParameterFadeOutTimes: [0.3],
    MotionLength: 1.5 + (seed % 4) * 0.25,
  };
}

function makeModelPrefab(modelKey: string, count: number, seedBase: number) {
  const clips: ReturnType<typeof makeClip>[] = [];
  const ids: number[] = [];
  const fades: ReturnType<typeof makeFade>[] = [];
  const names = [`mtn_${modelKey}_idle`];
  for (let i = 1; i < count; i++) names.push(i <= 4 ? `mtn_common_${i}` : `mtn_${modelKey}_act${i}`);
  for (let i = 0; i < names.length; i++) {
    const iid = seedBase + i * 31;
    ids.push(iid);
    clips.push(makeClip(names[i]!, iid, i));
    fades.push(makeFade(names[i]!, i));
  }
  // Parameter-loop-only fade motions (MotionLoop misc_* targets) with no clip entry.
  const miscNames = [`misc_${modelKey}_loop0`, `misc_${modelKey}_loop1`];
  for (let m = 0; m < miscNames.length; m++) {
    ids.push(seedBase - 500 - m);
    fades.push(makeFade(miscNames[m]!, m));
  }

  const rootName = `model_${modelKey}`;
  return {
    prefab: {
      key: `Character/Live2D/${modelKey}/${rootName}/model/${rootName}`,
      canvas: { width: 6000, height: 9000, pixelsPerUnit: 6000, originX: 3000, originY: 4500 },
      nodes: [
        {
          path: rootName,
          name: rootName,
          active: true,
          layer: 0,
          localPosition: { x: 0, y: 0, z: 0 },
          localRotation: { x: 0, y: 0, z: 0, w: 1 },
          localScale: { x: 1, y: 1, z: 1 },
          components: [
            { class: "CubismModel", moc: `${rootName}.moc3` },
            {
              class: "Live2DCharacter",
              type: "MonoBehaviour",
              DefaultMotionName: names[0],
              DefaultExpressionName: "exp_smile",
              _motionList: clips,
              _expressionList: ["exp_smile"],
            },
            {
              class: "CubismFadeController",
              type: "MonoBehaviour",
              CubismFadeMotionList: {
                asset: "CubismFadeMotionList",
                name: "common.fadeMotionList",
                MotionInstanceIds: ids,
                CubismFadeMotionObjects: fades,
              },
            },
            { class: "CubismPhysicsController", _rig: { subRigs: [] } },
            {
              class: "CubismExpressionController",
              UseLegacyBlendCalculation: false,
              ExpressionsList: { CubismExpressionObjects: [{ name: "exp_smile.exp3", Parameters: [] }] },
            },
          ],
        },
        {
          path: `${rootName}/Drawable`,
          name: "Drawable",
          active: true,
          localPosition: { x: 0, y: 0, z: 0 },
          localRotation: { x: 0, y: 0, z: 0, w: 1 },
          localScale: { x: 1, y: 1, z: 1 },
          components: [{ class: "CubismDrawable", _drawableId: 0 }],
        },
      ],
    },
    defaultMotion: names[0]!,
    allClipNames: names,
    miscNames,
  };
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mockParams = { index: { has: () => true }, idx: () => 0 };

describe("S3 motion packs", () => {
  test("MOTION_PACK_FORMAT is stamped and merge is pure / deduplicating", () => {
    expect(MOTION_PACK_FORMAT).toBe("moenotes.live2d-motion-pack/1");

    const model = makeModelPrefab("alpha", 8, -10000);
    type ChComp = { _motionList: Array<{ clip: string }> };
    type FcComp = { CubismFadeMotionList: { MotionInstanceIds: number[]; CubismFadeMotionObjects: unknown[] } };
    const cleanCore = structuredClone(model.prefab);
    const cleanCh = cleanCore.nodes[0]!.components[1] as unknown as ChComp;
    const cleanFc = cleanCore.nodes[0]!.components[2] as unknown as FcComp;
    cleanCh._motionList = cleanCh._motionList.slice(0, 2);
    cleanFc.CubismFadeMotionList.MotionInstanceIds = cleanFc.CubismFadeMotionList.MotionInstanceIds.slice(0, 2);
    cleanFc.CubismFadeMotionList.CubismFadeMotionObjects = cleanFc.CubismFadeMotionList.CubismFadeMotionObjects.slice(0, 2);

    const packs = model.allClipNames.slice(2).map((name, i) => ({
      format: MOTION_PACK_FORMAT,
      name,
      clip: makeClip(name, -10000 + (i + 2) * 31, i + 2),
      fade: makeFade(name, i + 2),
      instanceId: -10000 + (i + 2) * 31,
      order: i + 2,
    }));
    // Duplicate pack for an existing default motion must not duplicate the clip.
    const withDuplicate = [...packs, { ...packs[0]!, name: model.defaultMotion, clip: packs[0]!.clip }];
    const snapshot = JSON.stringify(cleanCore);
    const merged = mergeMotionPacksIntoPrefab(cleanCore, withDuplicate) as unknown as typeof model.prefab;
    expect(JSON.stringify(cleanCore)).toBe(snapshot);
    expect(merged).not.toBe(cleanCore);
    const mergedCh = merged.nodes[0].components[1] as unknown as { _motionList: Array<{ clip: string }> };
    const mergedFc = merged.nodes[0].components[2] as unknown as { CubismFadeMotionList: { MotionInstanceIds: number[]; CubismFadeMotionObjects: unknown[] } };
    expect(new Set(mergedCh._motionList.map((c) => c.clip)).size).toBe(model.allClipNames.length);
    expect(mergedCh._motionList.length).toBe(model.allClipNames.length);
    expect(mergedFc.CubismFadeMotionList.MotionInstanceIds.length).toBe(mergedFc.CubismFadeMotionList.CubismFadeMotionObjects.length);
    // Unrelated minimal object with empty packs stays structurally untouched.
    const tiny = { list: [1, 2] };
    expect(mergeMotionPacksIntoPrefab(tiny, [])).toEqual(tiny);
  });

  test("extractNeededMotions extracts non-ignored Motion/MotionLoop names with defaults, sorted and deduplicated", () => {
    expect(extractNeededMotions([
      { cmd: "Motion", MotionName: "mtn_b" },
      { cmd: "MotionLoop", MotionName: "misc_a" },
      { cmd: "Motion", MotionName: "mtn_ignored_true", IgnoreData: true },
      { cmd: "Motion", MotionName: "mtn_ignored_one", IgnoreData: 1 },
      { cmd: "Motion", MotionName: "mtn_kept_false", IgnoreData: false },
      { cmd: "Motion", MotionName: "mtn_kept_zero", IgnoreData: 0 },
      { cmd: "Motion", MotionName: "mtn_kept_empty_arr", IgnoreData: [] },
      { cmd: "Motion", MotionName: "mtn_kept_empty_obj", IgnoreData: {} },
      { cmd: "Talk", MotionName: "mtn_talk" },
      { cmd: "Motion", MotionName: "" },
      { command: "Motion", _motionName: "mtn_alt_keys" },
      null,
    ], ["mtn_default", "mtn_b", ""])).toEqual([
      "misc_a", "mtn_alt_keys", "mtn_b", "mtn_default", "mtn_kept_empty_arr", "mtn_kept_empty_obj", "mtn_kept_false", "mtn_kept_zero",
    ]);
    expect(extractNeededMotions({ commands: [{ cmd: "Motion", MotionName: "x" }] })).toEqual(["x"]);
    expect(extractNeededMotions(null)).toEqual([]);
  });

  test.skipIf(!hasPythonParity)("MOTION_PACK_FORMAT and extractNeededMotions match Python across randomized command sets", () => {
    const pyFormat = runPython("import json,sys; from updater.story_motion_packs import MOTION_PACK_FORMAT; sys.stdout.write(json.dumps(MOTION_PACK_FORMAT))", {});
    expect(MOTION_PACK_FORMAT).toBe(pyFormat);

    const rng = mulberry32(9911);
    const cases: Array<{ rows: Array<Record<string, unknown>>; defaults: string[] }> = [];
    for (let round = 0; round < 12; round++) {
      const rows: Array<Record<string, unknown>> = [];
      for (let j = 0; j < 30; j++) {
        const kind = rng();
        const cmd = kind < 0.35 ? "Motion" : kind < 0.65 ? "MotionLoop" : kind < 0.8 ? "Talk" : "In";
        const row: Record<string, unknown> = { cmd };
        const nameRoll = rng();
        if (nameRoll > 0.2) row.MotionName = `m_${Math.floor(rng() * 12)}`;
        else row.MotionName = "";
        if (rng() < 0.2) row.IgnoreData = [true, 1, 0, false, null, [], {}][Math.floor(rng() * 7)];
        rows.push(row);
      }
      const defaults = ["mtn_idle", `m_${Math.floor(rng() * 5)}`];
      cases.push({ rows, defaults });
    }
    const pyResults = runPython(
      "import json,sys; from updater.story_motion_packs import extract_needed_motions; d=json.load(sys.stdin); sys.stdout.write(json.dumps([extract_needed_motions(c['rows'], default_motions=c['defaults']) for c in d]))",
      cases,
    ) as string[][];
    expect(pyResults).toHaveLength(cases.length);
    cases.forEach((c, i) => {
      expect(extractNeededMotions(c.rows, c.defaults)).toEqual(pyResults[i]!);
    });
  });

  test("assemblePrefabWithMotionPacks handles gz/plain packs, enforces pool URLs and real SHA-256", async () => {
    const model = makeModelPrefab("gamma", 9, -20000);
    const tmp = mkdtempSync(join(tmpdir(), "m9-motion-unit-"));
    tempDirs.push(tmp);
    const assetsDir = join(tmp, "assets");

    const pySplit = splitModelPrefabFixture(model.prefab, { poolAssetsDir: assetsDir });

    const fetched: string[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      fetched.push(url);
      const rel = new URL(url).pathname.replace(/^\/story-pool\//, "");
      const file = join(tmp, rel);
      if (!existsSync(file)) return new Response("missing", { status: 404 });
      return new Response(new Uint8Array(readFileSync(file)), { status: 200 });
    }) as typeof fetch;

    const needed = [model.allClipNames[2]!, model.allClipNames[4]!, "mtn_from_other_model"];
    const assembled = await assemblePrefabWithMotionPacks({
      corePrefab: pySplit.core_prefab,
      motionIndex: pySplit.motion_index,
      neededMotions: needed,
      assetBase: STORY_POOL_CDN,
      fetchFn,
    });
    expect(assembled.size).toBe(assembled.bytes.byteLength);
    expect(assembled.sha256).toBe(createHash("sha256").update(assembled.bytes).digest("hex"));
    expect(fetched.length).toBe(2);
    expect(assembled.bytes.byteLength).toBeGreaterThan(0);
    expect(JSON.parse(new TextDecoder().decode(assembled.bytes))).toEqual(assembled.prefab);
    const names = prefabClipNames(assembled.prefab);
    for (const n of [model.defaultMotion, ...needed.slice(0, 2)]) expect(names).toContain(n);
    expect(names).not.toContain(needed[2]!);

    // Non-pool motion pack URL must fail closed before fetch.
    const beforeCalls = fetched.length;
    const evilIndex = { ...pySplit.motion_index, [model.allClipNames[3]!]: { asset: "https://evil.example.test/pack.json" } };
    await expect(assemblePrefabWithMotionPacks({
      corePrefab: pySplit.core_prefab,
      motionIndex: evilIndex,
      neededMotions: [model.allClipNames[3]!],
      assetBase: STORY_POOL_CDN,
      fetchFn,
    })).rejects.toThrow(/non-pool/);
    expect(fetched.length).toBe(beforeCalls);

    // Bare uncompressed pack URL (no gzip magic bytes) works too.
    const plainPack = { format: MOTION_PACK_FORMAT, name: model.allClipNames[3]!, clip: makeClip(model.allClipNames[3]!, -99991, 3), fade: makeFade(model.allClipNames[3]!, 3), instanceId: -99991 };
    const plainFetch = (async () => new Response(JSON.stringify(plainPack), { status: 200 })) as unknown as typeof fetch;
    const plain = await assemblePrefabWithMotionPacks({
      corePrefab: pySplit.core_prefab,
      motionIndex: { [model.allClipNames[3]!]: { asset: "packs/plain.json" } },
      neededMotions: [model.allClipNames[3]!],
      assetBase: STORY_POOL_CDN,
      fetchFn: plainFetch,
    });
    expect(prefabClipNames(plain.prefab)).toContain(model.allClipNames[3]!);
  });

  test("200-episode S3 closure parity (ADV + Overlay, Motion/MotionLoop, IgnoreData, multi-character defaults)", async () => {
    const models = [makeModelPrefab("alpha", 16, -30000), makeModelPrefab("beta", 14, -50000), makeModelPrefab("gamma", 18, -70000)];
    const tmp = mkdtempSync(join(tmpdir(), "m9-s3-200-"));
    tempDirs.push(tmp);
    const assetsDir = join(tmp, "assets");

    const splits = models.map((m, i) => splitModelPrefabFixture(m.prefab, {
      defaultMotions: i === 0 ? [m.allClipNames[1]!] : [],
      poolAssetsDir: assetsDir,
    }));

    const coreSnapshots = splits.map((s) => JSON.stringify(s.core_prefab));
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const rel = new URL(url).pathname.replace(/^\/story-pool\//, "");
      const file = join(tmp, rel);
      if (!existsSync(file)) return new Response("missing", { status: 404 });
      return new Response(new Uint8Array(readFileSync(file)), { status: 200 });
    }) as typeof fetch;

    const rng = mulberry32(20261225);
    let passed = 0;
    let advCount = 0, overlayCount = 0, multiCharCount = 0, motionLoopCount = 0;
    const rootNames = models.map((m) => (m.prefab.nodes[0] as { name: string }).name);

    for (let ep = 0; ep < 200; ep++) {
      const playbackMode = ep % 3 === 0 ? 1 : 0;
      if (playbackMode === 1) overlayCount++; else advCount++;
      const charCount = 1 + Math.floor(rng() * 3);
      if (charCount > 1) multiCharCount++;
      const charModels: number[] = [];
      for (let c = 0; c < charCount; c++) charModels.push((ep + c) % models.length);

      const commands: Array<Record<string, unknown>> = [];
      const perModelRequiredClips = new Map<number, Set<string>>();
      const perModelRequiredLoops = new Map<number, Set<string>>();
      const modelRequiredLoops = (mi: number) => {
        if (!perModelRequiredLoops.has(mi)) perModelRequiredLoops.set(mi, new Set());
        return perModelRequiredLoops.get(mi)!;
      };
      const modelRequiredClips = (mi: number) => {
        if (!perModelRequiredClips.has(mi)) perModelRequiredClips.set(mi, new Set());
        return perModelRequiredClips.get(mi)!;
      };

      for (const mi of charModels) {
        modelRequiredClips(mi).add(models[mi]!.defaultMotion);
        if (mi === 0) modelRequiredClips(mi).add(models[0]!.allClipNames[1]!); // explicit extra default
      }

      const rowsCount = 12 + Math.floor(rng() * 20);
      for (let r = 0; r < rowsCount; r++) {
        const mi = charModels[Math.floor(rng() * charModels.length)]!;
        const pool = models[mi]!.allClipNames;
        const ignored = rng() < 0.15;
        const kind = rng();
        if (kind < 0.55) {
          const motionName = rng() < 0.08 ? "mtn_BOGUS_IGNORED" : pool[Math.floor(rng() * pool.length)]!;
          commands.push({ cmd: "Motion", MotionName: motionName, TargetName: `char_${mi}`, ...(ignored ? { IgnoreData: true } : {}) });
          if (!ignored && motionName !== "mtn_BOGUS_IGNORED") modelRequiredClips(mi).add(motionName);
        } else if (kind < 0.85) {
          const loopName = rng() < 0.5 ? models[mi]!.miscNames[Math.floor(rng() * models[mi]!.miscNames.length)]! : pool[Math.floor(rng() * pool.length)]!;
          commands.push({ cmd: "MotionLoop", MotionName: loopName, Parameter1: rng() < 0.8 ? "play" : "stop", TargetName: `char_${mi}`, ...(ignored ? { IgnoreData: 1 } : {}) });
          if (!ignored) modelRequiredLoops(mi).add(loopName);
        } else {
          commands.push({ cmd: "Talk", AdvTextID: String(100 + r), TargetName: `char_${mi}` });
        }
      }
      if (commands.some((c) => c.cmd === "MotionLoop")) motionLoopCount++;

      const defaultMotions = [...perModelRequiredClips.values()].flatMap((s) => [...s]);
      const neededMotions = extractNeededMotions(commands, defaultMotions);

      const episodeManifest: Record<string, unknown> = {
        format: "ournotes.story-manifest/2",
        playbackMode,
        story: { playbackMode },
        neededMotions,
      };
      expect(episodeManifest.playbackMode === 1 || episodeManifest.playbackMode === 0).toBe(true);

      const usedModels = [...new Set(charModels)];
      for (const mi of usedModels) {
        const split = splits[mi]!;
        const { prefab, sha256 } = await assemblePrefabWithMotionPacks({
          corePrefab: split.core_prefab,
          motionIndex: split.motion_index,
          neededMotions,
          assetBase: STORY_POOL_CDN,
          fetchFn,
        });
        expect(sha256).toMatch(/^[0-9a-f]{64}$/);

        // Real ournotes-player Prefab parser + Live2DClip / Live2DFadeMotion parser construction (character.js:71-76).
        const parsed = new Prefab(prefab);
        expect(parsed.root.name).toBe(rootNames[mi]!);
        const rootPath = parsed.root.name;
        const chComp = parsed.component(rootPath, "Live2DCharacter") as { _motionList: unknown[] };
        const flComp = parsed.component(rootPath, "CubismFadeController") as { CubismFadeMotionList: { MotionInstanceIds: number[]; CubismFadeMotionObjects: unknown[] } };
        const fl = flComp.CubismFadeMotionList;
        expect(chComp._motionList.length).toBe(prefabClipNames(prefab).length);
        const clips = new Map(chComp._motionList.map((c) => {
          const entry = c as Record<string, unknown>;
          return [entry.clip, new Live2DClip(entry, mockParams)] as const;
        }));
        const fadeById = new Map(fl.MotionInstanceIds.map((id, k) => [id, new Live2DFadeMotion(fl.CubismFadeMotionObjects[k] as Record<string, unknown>, mockParams)]));
        const fadeNames = new Set(fl.CubismFadeMotionObjects.map((o) => (o as { m_Name?: string }).m_Name));

        for (const name of modelRequiredClips(mi)) {
          expect(clips.has(name)).toBe(true);
          const clip = clips.get(name)!;
          expect(fadeById.has(clip.instanceId)).toBe(true);
        }
        for (const loopName of modelRequiredLoops(mi)) {
          // MotionLoop misc_* parameter loops live in CubismFadeMotionObjects; clip loops are in clips.
          if (loopName.startsWith("misc_")) expect(fadeNames.has(`${loopName}.fade`)).toBe(true);
          else expect(clips.has(loopName) || fadeNames.has(`${loopName}.fade`)).toBe(true);
        }
        expect(clips.has("mtn_BOGUS_IGNORED")).toBe(false);
      }
      passed++;
    }

    expect(passed).toBe(200);
    expect(advCount + overlayCount).toBe(200);
    expect(overlayCount).toBeGreaterThan(0);
    expect(multiCharCount).toBeGreaterThan(0);
    expect(motionLoopCount).toBeGreaterThan(0);
    expect(splits.map((s) => JSON.stringify(s.core_prefab))).toEqual(coreSnapshots);
    // Report summary line for verification logs.
    console.log(`[200-episode S3 parity] ${passed}/200 ok (ADV ${advCount}, Overlay ${overlayCount}, multi-char ${multiCharCount}, MotionLoop episodes ${motionLoopCount})`);
  });

  test("createStoryAssemblyFetch merges S3 prefabs before loadStoryStore / AssetStore consumes them", async () => {
    const model = makeModelPrefab("delta", 12, -90000);
    const tmp = mkdtempSync(join(tmpdir(), "m9-fetch-s3-"));
    tempDirs.push(tmp);
    const assetsDir = join(tmp, "assets");
    const split = splitModelPrefabFixture(model.prefab, { poolAssetsDir: assetsDir });

    const prefabPath = "model_delta.prefab.json";
    const coreJson = new TextEncoder().encode(JSON.stringify(split.core_prefab));
    const coreGz = gzipSync(coreJson, { mtime: 0 });
    const coreSha = createHash("sha256").update(coreJson).digest("hex");
    const coreAsset = `assets/${coreSha}.json.gz`;
    const coreUrl = new URL(coreAsset, STORY_POOL_CDN).href;
    const modelManifest = {
      format: 2,
      id: "delta",
      files: {
        [prefabPath]: { asset: coreAsset, size: coreJson.byteLength, stored: coreGz.byteLength, motionIndex: split.motion_index },
      },
    };

    const manifest = {
      format: "ournotes.story-manifest/2",
      root: "../",
      advId: 99001,
      asset: "adv_s3_test",
      language: "ja",
      story: { advId: 99001, playbackMode: 0 },
      models: { delta: "models/delta.json" },
      files: {},
      languages: { ja: { files: {} } },
      requires: { commands: [], cubismCore: false, motionSync: false },
    };
    const virtualManifestUrl = new URL("stories/99001.json", STORY_POOL_CDN).href;
    const neededMotions = extractNeededMotions([
      { cmd: "Motion", MotionName: model.allClipNames[3] },
      { cmd: "MotionLoop", MotionName: model.miscNames[0] },
      { cmd: "Motion", MotionName: "mtn_IGNORED", IgnoreData: true },
    ], [model.defaultMotion]);

    const blobs = new Map<string, Uint8Array>([[coreUrl, coreGz]]);
    for (const entry of Object.values(split.motion_index)) {
      blobs.set(new URL(entry.asset, STORY_POOL_CDN).href, new Uint8Array(readFileSync(join(tmp, entry.asset))));
    }
    const packFetchCalls: string[] = [];
    const baseFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === new URL("models/delta.json", STORY_POOL_CDN).href) {
        return new Response(JSON.stringify(modelManifest), { status: 200, headers: { "content-type": "application/json" } });
      }
      packFetchCalls.push(url);
      const blob = blobs.get(url);
      if (!blob) return new Response("missing", { status: 404 });
      return new Response(blob, { status: 200 });
    }) as typeof fetch;

    const assemblyFetch = createStoryAssemblyFetch({
      virtualManifestUrl,
      manifest,
      assetBase: STORY_POOL_CDN,
      virtualAssets: new Map(),
      baseFetch,
      packFetch: baseFetch,
      neededMotions,
    });

    const store = await loadStoryStore(virtualManifestUrl, { fetch: assemblyFetch, lang: "ja" });
    const assembledPrefab = store.json(`live2d/delta/${prefabPath}`) as Record<string, unknown>;
    const names = prefabClipNames(assembledPrefab);
    expect(names).toContain(model.defaultMotion);
    expect(names).toContain(model.allClipNames[3]);
    expect(names).not.toContain("mtn_IGNORED");
    // Core prefab fetched once + 1 non-default needed motion pack (default motion already in core -> 0 pack for it).
    expect(packFetchCalls).toContain(coreUrl);
    expect(packFetchCalls.filter((u) => u !== coreUrl)).toHaveLength(1);
  });
});

describe("Viewer ModelSession.ensureMotion / ModelPlayer.ensureMotion (patched package)", () => {
  test("fast-path cached, lazy gzip/plain fetch with in-flight dedup, motionNames listing and sync playMotion", async () => {
    const idleClip = makeClip("mtn_idle", -1001, 0);
    const waveClip = makeClip("mtn_wave", -1002, 1);
    const waveFade = makeFade("mtn_wave", 1);
    const plainClip = makeClip("mtn_plain", -1003, 2);
    const plainFade = makeFade("mtn_plain", 2);

    const ch: Record<string, any> = {
      name: "viewer_test_model",
      clips: new Map([["mtn_idle", new Live2DClip(idleClip, mockParams)]]),
      fadeById: new Map([[-1001, new Live2DFadeMotion(makeFade("mtn_idle", 0), mockParams)]]),
      params: mockParams,
      defaultMotionName: "mtn_idle",
      ctl: { loopMotion: false, nextMotion: "", nextMotionFade: -1 },
      paramLoop: { fadeMotions: [] },
      played: [] as Array<[string, number]>,
      playMotion(name: string, fade: number) { ch.played.push([name, fade]); },
    };

    const session = new ModelSession();
    session.character = ch as never;
    session.motions = ["mtn_idle"];
    session._motionBase = STORY_POOL_CDN;
    session._prefab = {
      motionNames: ["mtn_idle", "mtn_wave", "mtn_plain"],
      motionIndex: {
        mtn_wave: { asset: "assets/wave.json.gz" },
        mtn_plain: { asset: "packs/plain.json" },
      },
    };

    let waveFetches = 0;
    const wavePack = { format: MOTION_PACK_FORMAT, name: "mtn_wave", clip: waveClip, fade: waveFade, instanceId: -1002 };
    const plainPack = { format: MOTION_PACK_FORMAT, name: "mtn_plain", clip: plainClip, fade: plainFade, instanceId: -1003 };
    const mockFetch = (async (url: string) => {
      if (url.endsWith("wave.json.gz")) {
        waveFetches++;
        await new Promise((r) => setTimeout(r, 25));
        return new Response(gzipSync(new TextEncoder().encode(JSON.stringify(wavePack)), { mtime: 0 }), { status: 200 });
      }
      if (url.endsWith("plain.json")) {
        return new Response(JSON.stringify(plainPack), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;
    session._motionFetch = mockFetch;

    // motionNames getter exposes all buttons before lazy loading.
    expect(session.motions).toEqual(["mtn_idle", "mtn_wave", "mtn_plain"]);

    // Cached fast-path: no fetch.
    await session.ensureMotion("mtn_idle");
    expect(waveFetches).toBe(0);

    // Concurrent uncached calls dedupe to 1 fetch, then synchronous playMotion works immediately.
    const [p1, p2] = [session.ensureMotion("mtn_wave"), session.ensureMotion("mtn_wave")];
    await Promise.all([p1, p2]);
    expect(waveFetches).toBe(1);
    expect(ch.clips.has("mtn_wave")).toBe(true);
    expect(ch.fadeById.has(-1002)).toBe(true);
    expect(session.motions).toContain("mtn_wave");

    session.playMotion("mtn_wave", { loop: true }); // synchronous, no lazy load inside
    const queued = session._pending!.splice(0) as Array<() => void>;
    for (const fn of queued) fn();
    expect(ch.played).toEqual([["mtn_wave", -1]]);
    expect(ch.ctl.loopMotion).toBe(true);

    // Plain non-gzip pack path.
    await session.ensureMotion("mtn_plain");
    expect(ch.clips.has("mtn_plain")).toBe(true);
    expect(ch.fadeById.has(-1003)).toBe(true);

    // Name absent from motionIndex resolves gracefully and leaves playMotion's own unknown error intact.
    await session.ensureMotion("mtn_unknown");
    expect(waveFetches).toBe(1);
    expect(() => session.playMotion("mtn_unknown")).toThrow(/no motion/);

    // ModelPlayer delegation (both ready and disposed player).
    expect(typeof ModelPlayer.prototype.ensureMotion).toBe("function");
    await ModelPlayer.prototype.ensureMotion.call({ disposed: false, session }, "mtn_idle");
    await ModelPlayer.prototype.ensureMotion.call({ disposed: true, session: null }, "mtn_wave");
  });
});
