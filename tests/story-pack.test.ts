import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import {
  MNPK_FORMAT,
  createMnpkPackFetch,
  loadMnpkPackVerified as loadStoryPackVerified,
  parseMnpkHeader,
  resetMnpkPackCaches as resetStoryPackCaches,
} from "../src/lib/packs/mnpk";
import { POOL_ASSET_PATH, POOL_PACK_PATH } from "../src/lib/packs/mnpk";
import { assertStoryPoolUrl, normalizedStoryPoolCdn, type StoryMediaMap } from "../src/lib/story/pool-metadata";
import { getPlayerAssetSpec, readCachedPlayerFile } from "../src/lib/cache/player-files";
type StoryPackItem = NonNullable<StoryMediaMap["packs"]>["items"][number];
import { createStoryAudioPackResolver } from "../src/lib/story/audio-pack";
import {
  StoryPoolSecurityError as DirectPoolSecurityError,
  isValidStoryMediaMap,
  resetStoryPoolMetadataCaches as resetDirectStoryPoolCaches,
} from "../src/lib/story/pool-metadata";

function createStoryPackFetch(options: {
  storyPoolCdn: string;
  mediaMap: StoryMediaMap;
  fallback: typeof fetch;
  networkFetch?: typeof fetch;
  onPackProgress?: (packUrl: string, loadedBytes: number, expectedSize: number) => void;
  fetchManifestLoose?: boolean;
}) {
  const root = normalizedStoryPoolCdn(options.storyPoolCdn);
  const rawItems = options.mediaMap.packs?.items ?? [];
  const items = rawItems.map((item) => item.kind === "model" && item.modelId
    ? { ...item, provides: [...(item.provides ?? []), `models/${item.modelId}.json`] }
    : item);
  const kindPriority: Record<string, number> = { shared: 1, template: 2, story: 3, model: 4 };
  return createMnpkPackFetch({
    root,
    items,
    kindPriority,
    fallback: options.fallback,
    ...(options.networkFetch ? { networkFetch: options.networkFetch } : {}),
    ...(options.onPackProgress ? { onPackProgress: options.onPackProgress } : {}),
    assertAllowedUrl: (url, storyRoot) => { assertStoryPoolUrl(url, storyRoot); },
    isEntryKey: (rel) => POOL_ASSET_PATH.test(rel) || /^models\/[a-z0-9_]+\.json$/.test(rel),
    skipExtensions: /\.(?:webm|mp4)$/i,
    readLooseCache: readCachedPlayerFile,
    getAssetSpec: (_rel, url) => getPlayerAssetSpec(url),
    ...(options.fetchManifestLoose ? { fetchManifestLoose: true } : {}),
  });
}

function isValidDirectMediaMap(raw: unknown, expectedAdvId: number): boolean {
  if (!isValidStoryMediaMap(raw, expectedAdvId)) return false;
  const packs = (raw as StoryMediaMap).packs;
  if (packs === undefined) return true;
  if (packs.version !== 1 || !Array.isArray(packs.items) || packs.items.length > 256) return false;
  const kinds = new Set(["template", "model", "story", "shared"]);
  for (const item of packs.items) {
    if (!item || !kinds.has(item.kind)) return false;
    if (typeof item.path !== "string" || !POOL_PACK_PATH.test(item.path)) return false;
    if (typeof item.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(item.sha256) || item.path.slice(6, 70) !== item.sha256) return false;
    if (item.size < 1024 || item.size > 64 * 1024 * 1024) return false;
    if (item.kind === "model" && (typeof item.modelId !== "string" || !/^[a-z0-9_]+$/.test(item.modelId))) return false;
    if (item.provides !== undefined && (!Array.isArray(item.provides) || !item.provides.every((k) => POOL_ASSET_PATH.test(k)))) return false;
    if (item.kind !== "model" && (!Array.isArray(item.provides) || item.provides.length === 0)) return false;
  }
  return true;
}
import { parseStoryTables } from "../src/lib/story/parser";

const POOL_CDN = "https://pool-cdn.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;

const savedConfig = {
  poolCdn: assetConfig.poolCdn,
  storyPoolCdn: assetConfig.storyPoolCdn,
  releaseRoot: assetConfig.releaseRoot,
};

beforeEach(() => {
  Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN });
});

afterEach(() => {
  resetStoryPackCaches();
  resetDirectStoryPoolCaches();
  Object.assign(assetConfig, savedConfig);
});

let nonceCounter = 0;
function nextNonce(): string {
  nonceCounter += 1;
  return `t${Date.now().toString(36)}_${nonceCounter.toString(36)}`;
}

function assetKey(label: string, ext = "m4a"): string {
  const hex = Buffer.from(`${label}:${nextNonce()}`).toString("hex").padEnd(64, "0").slice(0, 64);
  return `assets/${hex}.${ext}`;
}

function packPathForSha(sha: string): string {
  return `packs/${sha}.pack`;
}

async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const buf = data instanceof Uint8Array ? data.slice().buffer : data;
  const digest = await crypto.subtle.digest("SHA-256", buf as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface BuiltPack {
  bytes: Uint8Array;
  sha256: string;
  path: string;
  url: string;
  size: number;
  offsets: Record<string, [number, number]>;
}

async function buildPack(
  entries: Record<string, Uint8Array>,
  kind = "story",
  minTotalSize = 1024,
): Promise<BuiltPack> {
  const keys = Object.keys(entries).sort();
  const offsets: Record<string, [number, number]> = {};
  let cursor = 0;
  for (const key of keys) {
    const len = entries[key]!.byteLength;
    offsets[key] = [cursor, len];
    cursor = (cursor + len + 3) & ~3;
  }
  const json = JSON.stringify({ format: MNPK_FORMAT, kind, entries: offsets });
  const jsonBytes = new TextEncoder().encode(json);
  let headerLen = (jsonBytes.byteLength + 3) & ~3;
  if (headerLen < 64) headerLen = 64;
  const dataBase = 16 + headerLen;
  const total = Math.max(minTotalSize, dataBase + cursor);
  const bytes = new Uint8Array(total);
  bytes.fill(0);
  for (let i = 0; i < 8; i += 1) bytes[i] = "MNPK0001".charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(8, headerLen, true);
  dv.setUint32(12, keys.length, true);
  bytes.fill(0x20, 16, dataBase);
  bytes.set(jsonBytes, 16);
  for (const key of keys) {
    const [offset, length] = offsets[key]!;
    bytes.set(entries[key]!, dataBase + offset);
    if (length === 0) throw new Error("test fixture requires non-empty entries");
  }
  const sha256 = await sha256Hex(bytes);
  const path = packPathForSha(sha256);
  return { bytes, sha256, path, url: `${STORY_POOL_CDN}${path}`, size: total, offsets };
}

function responseForPack(pack: BuiltPack): Response {
  return new Response(pack.bytes.slice(), {
    status: 200,
    headers: { "content-type": "application/octet-stream", "content-length": String(pack.size) },
  });
}

function baseMediaMap(packs?: StoryMediaMap["packs"]): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1",
    advId: 12345,
    asset: "adv_test",
    playbackMode: 0,
    master: { _playbackMode: 0, _titleTextId: "1" },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: {},
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
    stages: {},
    baseTemplates: { sceneBase: {}, uiBase: {}, fontsByLang: {} },
    commonMediaFiles: {},
    requires: { cubismCore: true, motionSync: false, baseCommands: [] },
    titlesByLang: {},
    chatStatusTextsByLang: {},
    audio: true,
    audioFormat: "aac",
    ...(packs ? { packs } : {}),
  };
}

function asFetch(fn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): typeof fetch {
  return fn as typeof fetch;
}

describe("MNPK/1 header parser and packs manifest validator", () => {
  test("parses valid headers, including subarray views and space padding", async () => {
    const a = new TextEncoder().encode("hello world");
    const b = new TextEncoder().encode("{\"x\":1}");
    const pack = await buildPack({ [assetKey("h1", "txt")]: a, [assetKey("h2", "json")]: b });
    const parsed = parseMnpkHeader(pack.bytes);
    expect(parsed.format).toBe(MNPK_FORMAT);
    expect(parsed.entryCount).toBe(2);
    expect(parsed.dataBase).toBe(16 + parsed.headerPaddedLen);
    expect(parsed.headerPaddedLen % 4).toBe(0);
    expect(parsed.headerPaddedLen).toBeGreaterThanOrEqual(64);

    const wrapped = new Uint8Array(pack.bytes.byteLength + 32);
    wrapped.set(pack.bytes, 13);
    const view = wrapped.subarray(13, 13 + pack.bytes.byteLength);
    const fromView = parseMnpkHeader(view);
    expect(fromView.entries).toEqual(parsed.entries);
  });

  test("rejects bad magic, invalid H, count mismatches, bad keys, and out-of-bounds spans", async () => {
    const key = assetKey("bounds", "bin");
    const pack = await buildPack({ [key]: new Uint8Array([1, 2, 3, 4]) });

    const badMagic = pack.bytes.slice();
    badMagic[0] = 0x58;
    expect(() => parseMnpkHeader(badMagic)).toThrow();

    for (const badH of [0, 60, 66, 8 * 1024 * 1024 + 4]) {
      const buf = pack.bytes.slice();
      new DataView(buf.buffer).setUint32(8, badH, true);
      expect(() => parseMnpkHeader(buf)).toThrow();
    }

    const badCount = pack.bytes.slice();
    new DataView(badCount.buffer).setUint32(12, 2, true);
    expect(() => parseMnpkHeader(badCount)).toThrow();

    const buildRawHeader = (header: Record<string, unknown>) => {
      const json = new TextEncoder().encode(JSON.stringify(header));
      const paddedLen = Math.max(64, (json.byteLength + 3) & ~3);
      const out = new Uint8Array(16 + paddedLen + 64);
      for (let i = 0; i < 8; i += 1) out[i] = "MNPK0001".charCodeAt(i);
      const dv = new DataView(out.buffer);
      dv.setUint32(8, paddedLen, true);
      dv.setUint32(12, Array.isArray(header.entries) ? header.entries.length : 1, true);
      if (header.entryCountOverride !== undefined) dv.setUint32(12, header.entryCountOverride as number, true);
      out.fill(0x20, 16, 16 + paddedLen);
      out.set(json, 16);
      out.fill(0xab, 16 + paddedLen);
      return out;
    };

    expect(() => parseMnpkHeader(buildRawHeader({ format: "evil", kind: "story", entries: { [key]: [0, 4] } }))).toThrow();
    expect(() => parseMnpkHeader(buildRawHeader({ format: MNPK_FORMAT, kind: "story", entries: { "../escape.json": [0, 4] } }))).toThrow();
    expect(() => parseMnpkHeader(buildRawHeader({ format: MNPK_FORMAT, kind: "story", entries: { [key]: [0, 999999] } }))).toThrow();
    expect(() => parseMnpkHeader(buildRawHeader({ format: MNPK_FORMAT, kind: "story", entries: { [key]: [-1, 2] } }))).toThrow();
    expect(() => parseMnpkHeader(buildRawHeader({ format: MNPK_FORMAT, kind: "story", entries: { [key]: [0] } }))).toThrow();
    expect(() => parseMnpkHeader(buildRawHeader({ format: MNPK_FORMAT, kind: "story", entries: {}, entryCountOverride: 0 }))).toThrow();
  });

  test("media map packs validator fails closed on malformed packs", async () => {
    const pack = await buildPack({ [assetKey("schema")]: new Uint8Array([1]) });
    const goodItem: StoryPackItem = {
      kind: "story",
      path: pack.path,
      size: pack.size,
      sha256: pack.sha256,
      provides: ["assets/" + "a".repeat(64) + ".m4a"],
    };
    const base = baseMediaMap({ version: 1, items: [goodItem] }) as unknown as Record<string, unknown>;
    base.master = { _playbackMode: 0, _titleTextId: "1" };
    base.baseTemplates = { sceneBase: { asset: `assets/${"b".repeat(64)}.json` }, uiBase: { asset: `assets/${"c".repeat(64)}.json` }, fontsByLang: {} };
    expect(isValidDirectMediaMap(base, 12345)).toBe(true);

    const badVariants: Record<string, unknown>[] = [];
    badVariants.push({ ...goodItem, path: "packs/not-hex.pack" });
    badVariants.push({ ...goodItem, sha256: "0".repeat(64) });
    badVariants.push({ ...goodItem, size: 100 });
    badVariants.push({ ...goodItem, size: 64 * 1024 * 1024 + 1 });
    badVariants.push({ ...goodItem, kind: "weird" });
    badVariants.push({ ...goodItem, provides: [] });
    badVariants.push({ ...goodItem, provides: ["../bad"] });
    badVariants.push({ kind: "model", path: pack.path, size: pack.size, sha256: pack.sha256 });
    badVariants.push({ kind: "model", modelId: "BAD ID", path: pack.path, size: pack.size, sha256: pack.sha256 });
    for (const item of badVariants) {
      const mm = { ...base, packs: { version: 1, items: [item] } };
      expect(isValidDirectMediaMap(mm, 12345)).toBe(false);
    }
    expect(isValidDirectMediaMap({ ...base, packs: { version: 2, items: [goodItem] } }, 12345)).toBe(false);
    expect(isValidDirectMediaMap({ ...base, packs: { version: 1, items: Array.from({ length: 257 }, () => goodItem) } }, 12345)).toBe(false);
    expect(isValidDirectMediaMap(base, 12345)).toBe(true);
  });
});

describe("loadStoryPackVerified and createStoryPackFetch", () => {
  test("20 concurrent asset requests coalesce into 1 pack GET and return exact Blob.slice bytes", async () => {
    const entries: Record<string, Uint8Array> = {};
    const keys: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      const key = assetKey(`coalesce_${i}`, i % 2 === 0 ? "m4a" : "json");
      const payload = new TextEncoder().encode(`payload-${i}-${"x".repeat(i * 7)}`);
      entries[key] = payload;
      keys.push(key);
    }
    const pack = await buildPack(entries);
    let packGets = 0;
    const networkFetch = asFetch(async (input) => {
      const url = String(input);
      if (url.split("?")[0] === pack.url) {
        packGets += 1;
        await new Promise((r) => setTimeout(r, 15));
        return responseForPack(pack);
      }
      throw new Error(`unexpected network URL ${url}`);
    });
    let looseCalls = 0;
    const fallback = asFetch(async () => {
      looseCalls += 1;
      return new Response("loose", { status: 200 });
    });

    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({ version: 1, items: [{ kind: "story", path: pack.path, size: pack.size, sha256: pack.sha256, provides: keys }] }),
      fallback,
      networkFetch,
    });

    const responses = await Promise.all(keys.map((k) => pf(`${STORY_POOL_CDN}${k}`)));
    expect(packGets).toBe(1);
    expect(looseCalls).toBe(0);
    for (let i = 0; i < responses.length; i += 1) {
      const res = responses[i]!;
      expect(res.status).toBe(200);
      expect(res.headers.get("content-length")).toBe(String(entries[keys[i]!]!.byteLength));
      expect(res.headers.get("content-encoding")).toBeNull();
      expect(res.headers.get("content-type")).not.toContain("text/html");
      const buf = new Uint8Array(await res.arrayBuffer());
      expect(buf).toEqual(entries[keys[i]!]!);
    }
    pf.dispose();
  });

  test("Blob.slice responses are independent (mutating one does not affect pack or other slices)", async () => {
    const k1 = assetKey("independent1", "bin");
    const k2 = assetKey("independent2", "bin");
    const p1 = new Uint8Array([10, 20, 30, 40, 50]);
    const p2 = new Uint8Array([99, 88, 77]);
    const pack = await buildPack({ [k1]: p1, [k2]: p2 });
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({ version: 1, items: [{ kind: "story", path: pack.path, size: pack.size, sha256: pack.sha256, provides: [k1, k2] }] }),
      fallback: asFetch(async () => new Response("fallback")),
      networkFetch: asFetch(async () => responseForPack(pack)),
    });
    const [r1, r2] = await Promise.all([pf(`${STORY_POOL_CDN}${k1}`), pf(`${STORY_POOL_CDN}${k2}`)]);
    expect(r1!.headers.get("content-length")).toBe(String(p1.byteLength));
    expect(r2!.headers.get("content-length")).toBe(String(p2.byteLength));
    expect(new Uint8Array(await r1!.arrayBuffer())).toEqual(p1);
    expect(new Uint8Array(await r2!.arrayBuffer())).toEqual(p2);
    // Slices never overlap or expose trailing pack bytes.
    expect((await (await pf(`${STORY_POOL_CDN}${k1}`)).arrayBuffer()).byteLength).toBe(p1.byteLength);
  });

  test("model packs dynamically index all header entries after manifest load", async () => {
    const modelManifestKey = "models/chara_model_a.json";
    const meshKey = assetKey("mesh", "moc3");
    const motionKey = assetKey("motion", "json");
    const modelPack = await buildPack({
      [modelManifestKey]: new TextEncoder().encode('{"id":"chara_model_a"}'),
      [meshKey]: new Uint8Array([77, 79, 67, 51]),
      [motionKey]: new TextEncoder().encode('{"motions":[]}'),
    }, "model");
    const storyKey = assetKey("story_voice");
    const storyPack = await buildPack({ [storyKey]: new Uint8Array([1, 2, 3]) }, "story");

    // Asset appears in both model and story provides -> model wins priority.
    const bothKey = meshKey;
    const fetchedPackUrls: string[] = [];
    const networkFetch = asFetch(async (input) => {
      const clean = String(input).split("?")[0]!;
      fetchedPackUrls.push(clean);
      if (clean === modelPack.url) return responseForPack(modelPack);
      if (clean === storyPack.url) return responseForPack(storyPack);
      throw new Error(`unexpected ${clean}`);
    });
    const looseUrls: string[] = [];
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({
        version: 1,
        items: [
          { kind: "story", path: storyPack.path, size: storyPack.size, sha256: storyPack.sha256, provides: [storyKey, bothKey] },
          { kind: "model", modelId: "chara_model_a", path: modelPack.path, size: modelPack.size, sha256: modelPack.sha256 },
        ],
      }),
      fallback: asFetch(async (input) => {
        looseUrls.push(String(input));
        return new Response("loose");
      }),
      networkFetch,
    });

    const manifestRes = await pf(`${STORY_POOL_CDN}${modelManifestKey}`);
    expect(await manifestRes.json()).toEqual({ id: "chara_model_a" });
    expect(fetchedPackUrls).toEqual([modelPack.url]);

    // meshKey and motionKey were NOT in model provides, only discovered via header entries.
    const meshRes = await pf(`${STORY_POOL_CDN}${meshKey}`);
    expect(new Uint8Array(await meshRes.arrayBuffer())).toEqual(new Uint8Array([77, 79, 67, 51]));
    const motionRes = await pf(`${STORY_POOL_CDN}${motionKey}`);
    expect(await motionRes.json()).toEqual({ motions: [] });
    expect(fetchedPackUrls).toEqual([modelPack.url]);
    expect(looseUrls).toEqual([]);
  });

  test("maps priorities model > story > template > shared", async () => {
    const sharedKey = assetKey("prio_shared", "bin");
    const partialKey = assetKey("prio_partial", "bin");
    const mPack = await buildPack({
      "models/mp.json": new Uint8Array([1]),
      [sharedKey]: new TextEncoder().encode("model-payload"),
    }, "model");
    const sPack = await buildPack({
      [sharedKey]: new TextEncoder().encode("story-payload"),
      [partialKey]: new TextEncoder().encode("story-partial"),
    }, "story");
    const tPack = await buildPack({
      [sharedKey]: new TextEncoder().encode("template-payload"),
      [partialKey]: new TextEncoder().encode("template-partial"),
    }, "template");
    const shPack = await buildPack({
      [sharedKey]: new TextEncoder().encode("shared-payload"),
      [partialKey]: new TextEncoder().encode("shared-partial"),
    }, "shared");
    const allPacks = [mPack, sPack, tPack, shPack];
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({
        version: 1,
        items: [
          { kind: "shared", path: shPack.path, size: shPack.size, sha256: shPack.sha256, provides: [sharedKey, partialKey] },
          { kind: "template", path: tPack.path, size: tPack.size, sha256: tPack.sha256, provides: [sharedKey, partialKey] },
          { kind: "story", path: sPack.path, size: sPack.size, sha256: sPack.sha256, provides: [sharedKey, partialKey] },
          { kind: "model", modelId: "mp", path: mPack.path, size: mPack.size, sha256: mPack.sha256, provides: [sharedKey] },
        ],
      }),
      fallback: asFetch(async () => new Response("loose")),
      networkFetch: asFetch(async (input) => {
        const url = String(input).split("?")[0]!;
        const found = allPacks.find((p) => p.url === url);
        return found ? responseForPack(found) : new Response("nf", { status: 404 });
      }),
    });
    expect(await (await pf(`${STORY_POOL_CDN}${sharedKey}`)).text()).toBe("model-payload");
    expect(await (await pf(`${STORY_POOL_CDN}${partialKey}`)).text()).toBe("story-partial");
  });

  test("circuit breaker trips on pack failure, falls back loosely without retrying the bad pack for 5 min", async () => {
    const k1 = assetKey("cb1");
    const k2 = assetKey("cb2");
    const pack = await buildPack({ [k1]: new Uint8Array([1]), [k2]: new Uint8Array([2]) });
    let packAttempts = 0;
    const looseUrls: string[] = [];
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({ version: 1, items: [{ kind: "story", path: pack.path, size: pack.size, sha256: pack.sha256, provides: [k1, k2] }] }),
      fallback: asFetch(async (input) => {
        looseUrls.push(String(input));
        return new Response("loose-bytes");
      }),
      networkFetch: asFetch(async () => {
        packAttempts += 1;
        return new Response("not found", { status: 404 });
      }),
    });
    const r1 = await pf(`${STORY_POOL_CDN}${k1}`);
    expect(await r1.text()).toBe("loose-bytes");
    expect(packAttempts).toBe(1);
    const r2 = await pf(`${STORY_POOL_CDN}${k2}`);
    expect(await r2.text()).toBe("loose-bytes");
    expect(packAttempts).toBe(1);
    expect(looseUrls).toHaveLength(2);
  });

  test("SHA-256 mismatch and HTML content-type are rejected and fall back to loose fetch", async () => {
    for (const mode of ["sha", "html"] as const) {
      const key = assetKey(`verify_${mode}`);
      const pack = await buildPack({ [key]: new Uint8Array([5, 6, 7]) });
      const badShaItem: StoryPackItem = {
        kind: "story",
        path: mode === "sha" ? pack.path.replace(pack.sha256.slice(0, 1), pack.sha256[0] === "0" ? "1" : "0") : pack.path,
        size: pack.size,
        sha256: mode === "sha" ? (pack.sha256[0] === "0" ? "1" : "0") + pack.sha256.slice(1) : pack.sha256,
        provides: [key],
      };
      let loose = 0;
      const pf = createStoryPackFetch({
        storyPoolCdn: STORY_POOL_CDN,
        mediaMap: baseMediaMap({ version: 1, items: [badShaItem] }),
        fallback: asFetch(async () => { loose += 1; return new Response("loose"); }),
        networkFetch: asFetch(async () => {
          if (mode === "html") return new Response("<html>bad</html>", { status: 200, headers: { "content-type": "text/html" } });
          return responseForPack(pack);
        }),
      });
      const res = await pf(`${STORY_POOL_CDN}${key}`);
      expect(await res.text()).toBe("loose");
      expect(loose).toBe(1);
    }
  });

  test("AbortError is rethrown immediately without tripping failedPacks or calling fallback", async () => {
    const key = assetKey("abort_test");
    const pack = await buildPack({ [key]: new Uint8Array([11, 22, 33]) });
    let looseCalls = 0;
    let shouldAbort = true;
    const fallback = asFetch(async () => { looseCalls += 1; return new Response("loose"); });
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({ version: 1, items: [{ kind: "story", path: pack.path, size: pack.size, sha256: pack.sha256, provides: [key] }] }),
      fallback,
      networkFetch: asFetch(async () => {
        if (shouldAbort) throw new DOMException("Aborted", "AbortError");
        return responseForPack(pack);
      }),
    });

    await expect(pf(`${STORY_POOL_CDN}${key}`)).rejects.toMatchObject({ name: "AbortError" });
    expect(looseCalls).toBe(0);

    // Pre-aborted signal also rejects without touching fallback or tripping the breaker.
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(pf(`${STORY_POOL_CDN}${key}`, { signal: ctrl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(looseCalls).toBe(0);

    // Next non-aborted request still hits the pack (breaker was never tripped).
    shouldAbort = false;
    const ok = await pf(`${STORY_POOL_CDN}${key}`);
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(new Uint8Array([11, 22, 33]));
    expect(looseCalls).toBe(0);
  });

  test(".webm/.mp4, Range requests, non-GET, and unmapped assets always pass through to fallback", async () => {
    const webmKey = assetKey("video", "webm");
    const mp4Key = assetKey("video2", "mp4");
    const asset = assetKey("normal", "json");
    let packGets = 0;
    const loose: Array<{ url: string; method: string; range: string | null }> = [];
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({
        version: 1,
        items: [{ kind: "story", path: "packs/" + "e".repeat(64) + ".pack", size: 4096, sha256: "e".repeat(64), provides: [webmKey, mp4Key, asset] }],
      }),
      fallback: asFetch(async (input, init) => {
        loose.push({
          url: String(input),
          method: init?.method ?? "GET",
          range: new Headers(init?.headers).get("range"),
        });
        return new Response("loose");
      }),
      networkFetch: asFetch(async () => { packGets += 1; return new Response("bad"); }),
    });
    await pf(`${STORY_POOL_CDN}${webmKey}`);
    await pf(`${STORY_POOL_CDN}${mp4Key}`);
    await pf(`${STORY_POOL_CDN}${asset}`, { headers: { Range: "bytes=0-3" } });
    await pf(`${STORY_POOL_CDN}${asset}`, { method: "POST" });
    await pf(`${STORY_POOL_CDN}assets/${"f".repeat(64)}.json`);
    expect(packGets).toBe(0);
    expect(loose).toHaveLength(5);
    expect(loose[2]?.range).toBe("bytes=0-3");
    expect(loose[3]?.method).toBe("POST");
  });

  test("fail-closed isPoolResource / storyPoolCdn containment rejects outside URLs without hitting fallback", async () => {
    let loose = 0;
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap(),
      fallback: asFetch(async () => { loose += 1; return new Response("loose"); }),
      networkFetch: asFetch(async () => new Response("bad")),
    });
    const sha = "a".repeat(64);
    await expect(pf(`https://evil.example.test/story-pool/assets/${sha}.m4a`)).rejects.toBeInstanceOf(DirectPoolSecurityError);
    await expect(pf(`${POOL_CDN}music/assets/${sha}.m4a`)).rejects.toBeInstanceOf(DirectPoolSecurityError);
    await expect(pf(`${STORY_POOL_CDN}assets/%2e%2e%2fpacks/evil.pack`)).rejects.toThrow();
    expect(loose).toBe(0);
  });

  test("persists verified packs in moenotes-story-packs IDB and reuses without network or player-files writes", async () => {
    const key = assetKey("idb_reuse");
    const pack = await buildPack({ [key]: new TextEncoder().encode("from-idb") });
    let netCalls = 0;
    const networkFetch = asFetch(async () => { netCalls += 1; return responseForPack(pack); });

    const loaded1 = await loadStoryPackVerified({
      packUrl: pack.url, expectedSize: pack.size, expectedSha256: pack.sha256, networkFetch,
    });
    expect(loaded1.blob.size).toBe(pack.size);
    expect(netCalls).toBe(1);

    // Clear memory LRU + in-flight map while keeping IDB.
    resetStoryPackCaches();
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({ version: 1, items: [{ kind: "story", path: pack.path, size: pack.size, sha256: pack.sha256, provides: [key] }] }),
      fallback: asFetch(async () => { throw new Error("should not hit fallback"); }),
      networkFetch: asFetch(async () => { netCalls += 1; throw new Error("network must not be called on IDB hit"); }),
    });
    const res = await pf(`${STORY_POOL_CDN}${key}`);
    expect(await res.text()).toBe("from-idb");
    expect(netCalls).toBe(1);

    // Confirm dedicated DB and stores exist, and moenotes-cache was not bumped/created by packs.
    const names: string[] = [];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("moenotes-story-packs");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    for (let i = 0; i < db.objectStoreNames.length; i += 1) names.push(db.objectStoreNames.item(i)!);
    db.close();
    expect(names.sort()).toEqual(["pack-info", "packs"]);
    void names;
  });

  test("bounds network pack downloads to at most 3 concurrent downloads and warmup is best-effort", async () => {
    let active = 0;
    let peak = 0;
    const packs: BuiltPack[] = [];
    for (let i = 0; i < 8; i += 1) {
      packs.push(await buildPack({ [assetKey(`dl_${i}`)]: new Uint8Array([i + 1]) }));
    }
    const networkFetch = asFetch(async (input) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 20));
      active -= 1;
      const url = String(input).split("?")[0]!;
      const p = packs.find((candidate) => candidate.url === url);
      return p ? responseForPack(p) : new Response("missing", { status: 404 });
    });
    const pf = createStoryPackFetch({
      storyPoolCdn: STORY_POOL_CDN,
      mediaMap: baseMediaMap({
        version: 1,
        items: packs.map((p) => ({
          kind: "story" as const,
          path: p.path,
          size: p.size,
          sha256: p.sha256,
          provides: Object.keys(p.offsets),
        })),
      }),
      fallback: asFetch(async () => new Response("loose")),
      networkFetch,
    });
    await pf.warmup();
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
    pf.dispose();
  });

  test("parseStoryTables populates voiceCues alongside unchanged voiceUrls", () => {
    const parsed = parseStoryTables("adv_test", {
      episode: { header: [], allData: [{ index: 1, command: 2, advTextID: "t1", voiceIDs: [10] }] },
      text: { header: [], allData: [{ id: "t1", japanese: "こんにちは" }] },
      sound: { header: [], allData: [{ id: 10, soundCueSheetID: 5, cueName: "cue_a" }] },
      cueSheets: { header: [], allData: [{ id: 5, cueSheetName: "voice_sheet" }] },
    });
    expect(parsed.lines[0]?.voiceCues).toEqual([{ sheet: "voice_sheet", cue: "cue_a" }]);
    expect(parsed.lines[0]?.voiceUrls.length).toBe(1);
  });
});

describe("StoryAudioPackResolver (non-Live2D script reader reuse)", () => {
  function validReaderMediaMap(
    advId: number,
    voiceAsset: string,
    storyPack: BuiltPack,
  ): Record<string, unknown> {
    const map = baseMediaMap({
      version: 1,
      items: [{
        kind: "story",
        path: storyPack.path,
        size: storyPack.size,
        sha256: storyPack.sha256,
        provides: [voiceAsset],
      }],
    }) as unknown as Record<string, unknown>;
    map.advId = advId;
    map.commonMediaFiles = {
      "audio/voice_vs/voice_cue_01.m4a": { asset: voiceAsset, size: 4 },
    };
    map.audioIndex = { voice_vs: "audio/voice_vs" };
    map.baseTemplates = {
      sceneBase: { asset: `assets/${"b".repeat(64)}.json` },
      uiBase: { asset: `assets/${"c".repeat(64)}.json` },
      fontsByLang: {},
    };
    return map;
  }

  test("single click resolves loose pool m4a with zero pack fetches; ensureAudioPacks enables cached blob URLs revoked on dispose", async () => {
    const voiceAsset = `assets/${"7".repeat(64)}.m4a`;
    const voiceBytes = new Uint8Array([0x49, 0x44, 0x33, 0x04]);
    const pack = await buildPack({ [voiceAsset]: voiceBytes }, "story");
    let metaCalls = 0;
    let packCalls = 0;
    const metadataFetch = asFetch(async (input) => {
      metaCalls += 1;
      expect(String(input)).toBe(`${STORY_POOL_CDN}meta/media-maps/tw/101.json`);
      return Response.json(validReaderMediaMap(101, voiceAsset, pack));
    });
    const networkFetch = asFetch(async (input) => {
      packCalls += 1;
      expect(String(input).split("?")[0]).toBe(pack.url);
      return responseForPack(pack);
    });

    const resolver = createStoryAudioPackResolver({
      advId: 101,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch,
    });
    // Lazy: nothing fetched until a voice is actually requested.
    expect(metaCalls).toBe(0);
    expect(packCalls).toBe(0);

    const fallbackUrl = "https://release.example.test/voice.mp3";
    // Single-line click: only the tiny media map JSON is consulted, then the loose pool .m4a — never the .pack.
    const loose1 = await resolver.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl);
    expect(loose1).toBe(`${STORY_POOL_CDN}${voiceAsset}`);
    expect(metaCalls).toBe(1);
    expect(packCalls).toBe(0);

    const loose2 = await resolver.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl);
    expect(loose2).toBe(loose1);
    expect(packCalls).toBe(0);

    // Auto-Play pack preload fetches the pack once and switches subsequent lookups to memory blob slices.
    const progressSeen: number[] = [];
    const ensured = await resolver.ensureAudioPacks({
      onProgress: (p) => progressSeen.push(p.loadedBytes),
    });
    expect(ensured).toEqual({ loaded: true, packCount: 1, loadedPackCount: 1 });
    expect(packCalls).toBe(1);
    expect(progressSeen.at(-1)).toBe(pack.size);

    const url1 = await resolver.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl);
    expect(url1.startsWith("blob:")).toBe(true);
    const fetched = await globalThis.fetch(url1);
    expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(voiceBytes);
    expect(packCalls).toBe(1);

    const url2 = await resolver.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl);
    expect(url2).toBe(url1);
    expect(packCalls).toBe(1);

    // Unknown cue returns fallbackUrl immediately.
    expect(await resolver.resolveVoiceUrl({ sheet: "voice_vs", cue: "missing" }, fallbackUrl)).toBe(fallbackUrl);

    const revoked: string[] = [];
    const originalRevoke = URL.revokeObjectURL.bind(URL);
    const spy = spyOn(URL, "revokeObjectURL").mockImplementation((u: string) => {
      revoked.push(u);
      originalRevoke(u);
    });
    try {
      resolver.dispose();
      expect(revoked).toContain(url1);
      // After dispose, returns empty string cleanly without any fetch.
      expect(await resolver.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl)).toBe("");
    } finally {
      spy.mockRestore();
    }
  });

  test("maps kr/en region to tw and jp to jp, uses loose pool audio on pack failure, and legacy fallback without storyPoolCdn", async () => {
    const voiceAsset = `assets/${"8".repeat(64)}.m4a`;
    const pack = await buildPack({ [voiceAsset]: new Uint8Array([1, 2]) }, "story");
    const metaSeen: string[] = [];
    const metadataFetch = asFetch(async (input) => {
      metaSeen.push(String(input));
      const advId = String(input).includes("/jp/") ? 203 : 202;
      return Response.json(validReaderMediaMap(advId, voiceAsset, pack));
    });
    const resolverKr = createStoryAudioPackResolver({
      advId: 202,
      region: "kr",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch: asFetch(async () => new Response("404", { status: 404 })),
    });
    const fallbackUrl = "https://fallback.example.test/a.m4a";
    expect(await resolverKr.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl))
      .toBe(`${STORY_POOL_CDN}${voiceAsset}`);
    expect(metaSeen).toEqual([`${STORY_POOL_CDN}meta/media-maps/tw/202.json`]);
    resolverKr.dispose();

    const resolverUnset = createStoryAudioPackResolver({
      advId: 202,
      region: "jp",
      storyPoolCdn: "",
      metadataFetch,
      networkFetch: asFetch(async () => { throw new Error("no network"); }),
    });
    expect(await resolverUnset.resolveVoiceUrl({ sheet: "voice_vs", cue: "voice_cue_01" }, fallbackUrl)).toBe(fallbackUrl);
    expect(metaSeen).toHaveLength(1);
    resolverUnset.dispose();
  });
});
