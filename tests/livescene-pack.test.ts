import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  LIVESCENE_PACK_FORMAT,
  expandLivesceneDocument,
  isCompactLivescene,
} from "../src/lib/music/livescene-pack";
import { loadChartAssets } from "../src/lib/music/chart-preview-client";

const PYTHON_EXE = "C:/Users/admin/AppData/Local/Programs/Python/Python313/python.exe";
const ASSETS_WORKTREE = process.env.MOENOTES_ASSETS_WORKTREE
  || "C:/Users/admin/.gemini/antigravity/worktrees/moenotes-assets/moenotes-assets-fork-20261225-1722-cc6d3ae5";

function pythonPack(scene: unknown): Record<string, unknown> {
  const result = spawnSync(PYTHON_EXE, ["-B", "-c",
    "import json,sys; from updater.livescene_pack import pack_livescene_document; sys.stdout.write(json.dumps(pack_livescene_document(json.load(sys.stdin)), ensure_ascii=False))"],
  {
    cwd: ASSETS_WORKTREE,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: ASSETS_WORKTREE },
    input: JSON.stringify(scene),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`python pack_livescene_document failed: ${result.stderr}`);
  return JSON.parse(result.stdout) as Record<string, unknown>;
}

function makeScene() {
  const fontBold = { name: "VibeMOPro-Bold SDF", glyphs: Array.from({ length: 600 }, (_, i) => i * 3), atlas: "X".repeat(3000), label: "太字" };
  const fontMedium = { name: "VibeMOPro-Medium SDF", glyphs: Array.from({ length: 400 }, (_, i) => i * 2), atlas: "Y".repeat(2500), label: "中字" };
  const fontNum = { name: "VibeMOPro-Numbers SDF", glyphs: [1, 2, 3], atlas: "Z".repeat(500), label: "数字" };
  const coneMesh = { name: "LightConeMesh", vertices: Array.from({ length: 400 }, (_, i) => [i * 0.01, 1.5, (i * -0.02 || 0)]), m_Skin: [0, 1], submeshes: [[0, 1, 2]] };
  const smallCone = { name: "SmallConeMesh", vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], submeshes: [[0, 1, 2]] };

  const nodes: Array<Record<string, unknown>> = [];
  for (let i = 0; i < 36; i++) {
    nodes.push({
      path: `container_root/stage_light_${i}`,
      name: `stage_light_${i}`,
      active: true,
      localPosition: { x: i % 6, y: Math.floor(i / 6), z: 0 },
      components: [
        { class: "TextMeshProUGUI", m_text: `スコア ${i}`, m_fontAsset: i % 3 === 0 ? fontBold : (i % 3 === 1 ? fontMedium : fontNum) },
        { class: "MeshFilter", m_Mesh: i % 2 === 0 ? coneMesh : smallCone },
        { class: "MeshRenderer", m_Enabled: 1 },
      ],
      shape: { m_Mesh: coneMesh, extra: i },
      emptyFont: { m_fontAsset: null },
    });
  }
  return {
    key: "EmbScene/Live",
    slice: { musicId: 100123, title: "楽曲タイトル" },
    scene: { nodes },
    sprites: { jacket: { texture: { texture: "jacket.png" } } },
  };
}

let server: ReturnType<typeof Bun.serve> | null = null;
afterAll(() => {
  if (server) server.stop(true);
});

describe("livescene $meshRef/$fontRef expansion", () => {
  test("expandLivesceneDocument matches Python pack output with exact JSON.stringify equality", () => {
    const original = makeScene();
    const packedByPython = pythonPack(original);
    expect(LIVESCENE_PACK_FORMAT).toBe("moenotes.livescene-pack/1");
    expect(isCompactLivescene(packedByPython)).toBe(true);
    expect(isCompactLivescene(original)).toBe(false);
    expect(isCompactLivescene({ $compact: "other/1" })).toBe(false);

    expect(Object.keys(packedByPython.fontAssets as object)).toHaveLength(3);
    expect(Object.keys(packedByPython.meshes as object)).toHaveLength(2);

    const expanded = expandLivesceneDocument(JSON.parse(JSON.stringify(packedByPython)));
    expect(JSON.stringify(expanded)).toBe(JSON.stringify(original));
  });

  test("deep-clones every resolved occurrence (no shared mutable runtime references)", () => {
    const original = makeScene();
    const packed = pythonPack(original);
    const first = expandLivesceneDocument(packed) as unknown as ReturnType<typeof makeScene>;
    const n0 = first.scene.nodes[0]!.components as Array<Record<string, any>>;
    const n3 = first.scene.nodes[3]!.components as Array<Record<string, any>>;
    expect(n0[0]!.m_fontAsset).toEqual(n3[0]!.m_fontAsset);
    expect(n0[0]!.m_fontAsset).not.toBe(n3[0]!.m_fontAsset);
    expect(n0[0]!.m_fontAsset.glyphs).not.toBe(n3[0]!.m_fontAsset.glyphs);

    (n0[0]!.m_fontAsset.glyphs as number[])[0] = -999;
    expect((n3[0]!.m_fontAsset.glyphs as number[])[0]).not.toBe(-999);

    const second = expandLivesceneDocument(packed) as unknown as ReturnType<typeof makeScene>;
    expect(JSON.stringify(second)).toBe(JSON.stringify(original));
  });

  test("fails closed on dangling, malformed, or prototype-collision refs", () => {
    const packed = pythonPack(makeScene());
    const mutate = (fn: (draft: any) => void) => {
      const copy = structuredClone(packed);
      fn(copy);
      return copy;
    };

    expect(() => expandLivesceneDocument(mutate((d) => { d.scene.nodes[0].components[0].m_fontAsset = { $fontRef: "deadbeef" }; })))
      .toThrow(/missing fontRef/);
    expect(() => expandLivesceneDocument(mutate((d) => { d.scene.nodes[0].components[1].m_Mesh = { $meshRef: "deadbeef" }; })))
      .toThrow(/missing meshRef/);
    expect(() => expandLivesceneDocument(mutate((d) => { d.scene.nodes[0].components[0].m_fontAsset = { $fontRef: "toString" }; })))
      .toThrow(/missing fontRef/);
    expect(() => expandLivesceneDocument(mutate((d) => { d.scene.nodes[0].components[0].m_fontAsset = { $fontRef: 42 }; })))
      .toThrow(/malformed fontRef key/);
    expect(() => expandLivesceneDocument(mutate((d) => { d.scene.nodes[0].components[0].m_fontAsset = { $fontRef: Object.keys(d.fontAssets)[0], extra: 1 }; })))
      .toThrow(/malformed ref object/);
    expect(() => expandLivesceneDocument(mutate((d) => { d.scene.nodes[0].shape.m_Mesh = { $meshRef: "nope" }; })))
      .toThrow(/missing meshRef/);
  });

  test("loadChartAssets passes legacy stores straight through and expands compact scenes after wire checks", async () => {
    const original = makeScene();
    const compactScene = pythonPack(original);
    const enc = new TextEncoder();

    const assetResponse = (doc: unknown) => {
      const raw = enc.encode(JSON.stringify(doc));
      const gz = gzipSync(raw, { mtime: 0 });
      const sha = createHash("sha256").update(raw).digest("hex");
      const asset = `assets/${sha}.json.gz`;
      return { asset, size: raw.byteLength, stored: gz.byteLength, gz, raw };
    };

    const legacySceneAsset = assetResponse(original);
    const compactSceneAsset = assetResponse(compactScene);
    const liveDoc = { scene: "livescene/scene.json" };
    const liveAsset = assetResponse(liveDoc);

    const legacyManifest = {
      files: {
        "live.json": { asset: liveAsset.asset, size: liveAsset.size, stored: liveAsset.stored },
        "livescene/scene.json": { asset: legacySceneAsset.asset, size: legacySceneAsset.size, stored: legacySceneAsset.stored },
      },
      id: "100123_expert",
      kind: "chart",
    };
    const compactManifest = {
      files: {
        "live.json": { asset: liveAsset.asset, size: liveAsset.size, stored: liveAsset.stored },
        "livescene/scene.json": { asset: compactSceneAsset.asset, size: compactSceneAsset.size, stored: compactSceneAsset.stored },
      },
      id: "100123_expert_compact",
      kind: "chart",
    };

    const blobsByPath = new Map<string, Uint8Array>([
      [`/${liveAsset.asset}`, liveAsset.gz],
      [`/${legacySceneAsset.asset}`, legacySceneAsset.gz],
      [`/${compactSceneAsset.asset}`, compactSceneAsset.gz],
    ]);

    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === "/charts/legacy.json") return Response.json(legacyManifest);
        if (u.pathname === "/charts/compact.json") return Response.json(compactManifest);
        const blob = blobsByPath.get(u.pathname);
        if (!blob) return new Response("not found", { status: 404 });
        // Raw application/gzip with no Content-Encoding: AssetStore decodes .gz itself and checks stored/size.
        return new Response(blob, { status: 200, headers: { "content-type": "application/gzip" } });
      },
    });

    const base = `http://127.0.0.1:${server.port}`;
    try {
      const controller = new AbortController();
      let lastTotal = 0;
      const legacyStore = await loadChartAssets(`${base}/charts/legacy.json`, controller.signal, (_loaded, total) => { lastTotal = total; });
      expect(lastTotal).toBeGreaterThan(0);
      expect(legacyStore.info?.id).toBe("100123_expert");
      expect(JSON.stringify(legacyStore.json("livescene/scene.json"))).toBe(JSON.stringify(original));
      expect(legacyStore.text("livescene/scene.json").includes("$fontRef")).toBe(false);

      const compactStore = await loadChartAssets(`${base}/charts/compact.json`, controller.signal, () => {});
      expect(compactStore.info?.id).toBe("100123_expert_compact");
      const expanded = compactStore.json("livescene/scene.json");
      expect(expanded).toEqual(original);
      expect(JSON.stringify(expanded)).toBe(JSON.stringify(original));
      expect(compactStore.text("livescene/scene.json").includes("$meshRef")).toBe(false);
      expect(compactStore.text("livescene/scene.json").includes("$compact")).toBe(false);
      expect(compactStore.json("live.json")).toEqual(liveDoc);
      // fromManifest verified packed uncompressed size; expanded text is now larger than packed scene bytes.
      expect(new TextEncoder().encode(compactStore.text("livescene/scene.json")).byteLength).toBeGreaterThan(compactSceneAsset.size);
    } finally {
      server.stop(true);
      server = null;
    }
  });
});
