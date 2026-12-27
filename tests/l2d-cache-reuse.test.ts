import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { assetConfig } from "../src/config/assets";
import { ByteLruCache } from "../src/lib/cache/byte-lru";
import { verifyCasBodyForRequest } from "../src/lib/cache/cas-bytes";
import {
  clearPlayerFiles,
  createPlayerFileFetch,
  learnPlayerManifestAssets,
  readCachedPlayerFile,
  resetPlayerFileMemoryCaches,
  sharedPlayerFileCacheScope,
} from "../src/lib/cache/player-files";
import { createMnpkPackFetch, loadMnpkPackVerified, resetMnpkPackCaches, MNPK_FORMAT } from "../src/lib/packs/mnpk";
import { createStoryPackFetch, resetStoryPackCaches } from "../src/lib/story/assembly/pack";
import { StoryLoadProgress, type StoryLoadProgressUpdate, PACK_SERVED_HEADER } from "../src/lib/story/load-progress";
import type { StoryMediaMap } from "../src/lib/story/assembly/types";
import type { AssetStore } from "ournotes-player/live2d";

const POOL_ROOT = "https://pool-l2d.test/story-pool/";
const SITE_A = "https://chart-l2d.test/chart-site/";
const SITE_B = "https://pool-l2d.test/story-pool/";
const MODEL_ID = "adv_live2d_test_001_casual_01";

const savedConfig = {
  poolCdn: assetConfig.poolCdn,
  storyPoolCdn: assetConfig.storyPoolCdn,
  chartSite: assetConfig.chartSite,
};
const scopeGlobal = globalThis as { window?: unknown };
const originalWindow = scopeGlobal.window;

function useBrowserWindow(): void {
  scopeGlobal.window = {
    indexedDB: globalThis.indexedDB,
    location: { href: "https://moenotes.example.test/tools/story-player" },
  };
}

beforeEach(async () => {
  useBrowserWindow();
  Object.assign(assetConfig, {
    poolCdn: "https://pool-l2d.test/",
    storyPoolCdn: POOL_ROOT,
    chartSite: SITE_A,
  });
  resetPlayerFileMemoryCaches();
  resetStoryPackCaches();
  resetMnpkPackCaches();
  await clearPlayerFiles();
  resetPlayerFileMemoryCaches();
});

afterEach(async () => {
  resetPlayerFileMemoryCaches();
  resetStoryPackCaches();
  resetMnpkPackCaches();
  if (originalWindow === undefined) delete scopeGlobal.window;
  else scopeGlobal.window = originalWindow;
  Object.assign(assetConfig, savedConfig);
});

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

async function makeCasAsset(raw: Uint8Array, ext: string, compress = false): Promise<{ rel: string; raw: Uint8Array; wire: Uint8Array; stored?: number; size: number }> {
  const sha = await sha256Hex(raw);
  if (compress) {
    const wire = new Uint8Array(gzipSync(raw, { level: 9 }));
    if (wire.byteLength < raw.byteLength) {
      return { rel: `assets/${sha}.${ext}.gz`, raw, wire, stored: wire.byteLength, size: raw.byteLength };
    }
  }
  return { rel: `assets/${sha}.${ext}`, raw, wire: raw, size: raw.byteLength };
}

interface BuiltPack {
  bytes: Uint8Array;
  sha256: string;
  path: string;
  size: number;
  entries: Record<string, [number, number]>;
}

async function buildMnpk(entries: Record<string, Uint8Array>, kind = "model", baseUrl = POOL_ROOT): Promise<BuiltPack> {
  const keys = Object.keys(entries).sort();
  const spans: Record<string, [number, number]> = {};
  let cursor = 0;
  for (const key of keys) {
    spans[key] = [cursor, entries[key]!.byteLength];
    cursor = (cursor + entries[key]!.byteLength + 3) & ~3;
  }
  const json = new TextEncoder().encode(JSON.stringify({ format: MNPK_FORMAT, kind, entries: spans }));
  let headerLen = (json.byteLength + 3) & ~3;
  if (headerLen < 64) headerLen = 64;
  const dataBase = 16 + headerLen;
  const size = Math.max(1024, dataBase + cursor);
  const bytes = new Uint8Array(size);
  for (let i = 0; i < 8; i += 1) bytes[i] = "MNPK0001".charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(8, headerLen, true);
  dv.setUint32(12, keys.length, true);
  bytes.fill(0x20, 16, dataBase);
  bytes.set(json, 16);
  for (const key of keys) bytes.set(entries[key]!, dataBase + spans[key]![0]);
  const sha256 = await sha256Hex(bytes);
  return { bytes, sha256, path: `packs/${sha256}.pack`, size, entries: spans };
}

function mediaMapWithPacks(items: StoryMediaMap["packs"] extends undefined ? never : NonNullable<StoryMediaMap["packs"]>["items"]): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1",
    advId: 12345,
    asset: "adv_test",
    playbackMode: 0,
    master: { _playbackMode: 0, _titleTextId: "t" },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: {},
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
    stages: {},
    baseTemplates: { sceneBase: { asset: "assets/x.json", size: 1 }, uiBase: { asset: "assets/y.json", size: 1 }, fontsByLang: {} },
    commonMediaFiles: {},
    requires: { cubismCore: true, motionSync: false, baseCommands: [] },
    titlesByLang: {},
    chatStatusTextsByLang: {},
    audio: true,
    audioFormat: null,
    packs: { version: 1, items },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("ByteLruCache", () => {
  test("evicts least recently used by byte budget, touches on get, and rejects oversized items", () => {
    const lru = new ByteLruCache<string>(100, 10);
    lru.set("a", "A", 40);
    lru.set("b", "B", 40);
    lru.set("c", "C", 20);
    expect(lru.bytes).toBe(100);
    expect(lru.get("a")).toBe("A");
    lru.set("d", "D", 40);
    expect(lru.has("b")).toBe(false);
    expect(lru.has("a")).toBe(true);
    expect(lru.has("c")).toBe(true);
    expect(lru.has("d")).toBe(true);
    expect(lru.bytes).toBe(100);

    expect(lru.set("huge", "H", 500)).toBe(false);
    expect(lru.has("huge")).toBe(false);
    expect(lru.size).toBe(3);

    const byCount = new ByteLruCache<number>(10_000, 2);
    byCount.set("1", 1, 1);
    byCount.set("2", 2, 1);
    byCount.set("3", 3, 1);
    expect(byCount.oldestFirst().map(([k]) => k)).toEqual(["2", "3"]);
  });
});

describe("Cross-story and cross-viewer CAS blob cache", () => {
  test("a blob cached by the Live2D viewer from chart-site is served to story-pool without a second download (memory and reload via IDB)", async () => {
    const raw = randomBytes(48_000);
    const asset = await makeCasAsset(raw, "png", false);
    const urlA = `${SITE_A}${asset.rel}`;
    const urlB = `${SITE_B}${asset.rel}`;
    const hits: string[] = [];

    const networkA = (async (input: RequestInfo | URL) => {
      hits.push(urlOf(input));
      return new Response(raw.slice(), { status: 200, headers: { "content-type": "image/png" } });
    }) as typeof fetch;
    const networkB = (async () => {
      throw new Error("site B must not be fetched on cross-source cache hit");
    }) as typeof fetch;

    learnPlayerManifestAssets(`${SITE_A}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "atlas.png": { asset: asset.rel, size: asset.size } },
    });
    learnPlayerManifestAssets(`${SITE_B}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "atlas.png": { asset: asset.rel, size: asset.size } },
    });

    const viewerFetch = createPlayerFileFetch("live2d", { network: networkA, cacheScope: sharedPlayerFileCacheScope });
    const storyFetch = createPlayerFileFetch("story", { network: networkB, cacheScope: sharedPlayerFileCacheScope });

    const first = await viewerFetch(urlA);
    expect(first.headers.get("x-moenotes-cache")).toBe("miss");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(raw);

    // Story episode uses the same model file under story-pool origin: memory hit with zero network.
    const second = await storyFetch(urlB);
    expect(second.headers.get("x-moenotes-cache")).toBe("hit");
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(raw);

    // Simulate a full page refresh: drop volatile caches, keep IndexedDB.
    resetPlayerFileMemoryCaches();
    const afterReload = await storyFetch(urlB);
    expect(afterReload.headers.get("x-moenotes-cache")).toBe("hit");
    expect(new Uint8Array(await afterReload.arrayBuffer())).toEqual(raw);
    expect(hits).toEqual([urlA]);
  });

  test("gzip cross-source reuse with mismatched wire `stored` decodes + SHA-verifies and serves uncompressed bytes accepted by AssetStore", async () => {
    // Compressible binary payload (e.g. moc3-like repeated structure), compressed at two levels -> different stored sizes.
    const raw = new TextEncoder().encode(`MOC3_PAYLOAD_${"0123456789abcdef".repeat(4096)}`);
    const sha = await sha256Hex(raw);
    const wireA = new Uint8Array(gzipSync(raw, { level: 1 }));
    const wireB = new Uint8Array(gzipSync(raw, { level: 9 }));
    expect(wireA.byteLength).not.toBe(wireB.byteLength);
    expect(wireA.byteLength).not.toBe(raw.byteLength);
    expect(wireB.byteLength).not.toBe(raw.byteLength);

    const rel = `assets/${sha}.moc3.gz`;
    const manifestUrlA = `${SITE_A}models/${MODEL_ID}.json`;
    const manifestUrlB = `${SITE_B}models/${MODEL_ID}.json`;
    const manifestA = { format: 3, id: MODEL_ID, files: { "model.moc3": { asset: rel, size: raw.byteLength, stored: wireA.byteLength } } };
    const manifestB = { format: 3, id: MODEL_ID, files: { "model.moc3": { asset: rel, size: raw.byteLength, stored: wireB.byteLength } } };

    const calls: string[] = [];
    const network = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      calls.push(url);
      if (url === `${SITE_A}${rel}`) return new Response(wireA.slice(), { headers: { "content-type": "application/octet-stream" } });
      if (url === `${SITE_B}${rel}`) return new Response(wireB.slice(), { headers: { "content-type": "application/octet-stream" } });
      throw new Error(`unexpected network URL ${url}`);
    }) as typeof fetch;

    const cacheFetch = createPlayerFileFetch("live2d", { network, cacheScope: sharedPlayerFileCacheScope });
    learnPlayerManifestAssets(manifestUrlA, manifestA);

    const { AssetStore } = await import("ournotes-player/live2d");
    const storeA: AssetStore = await AssetStore.fromManifest(`${SITE_A}models/${MODEL_ID}.json`, {
      base: SITE_A,
      fetch: async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith(`models/${MODEL_ID}.json`)) return Response.json(manifestA);
        return cacheFetch(u, init);
      },
    });
    expect(new Uint8Array(storeA.arrayBuffer("model.moc3"))).toEqual(raw);

    // Now story-pool asks for the same logical model.moc3 whose manifest `stored` is wireB's length (different gzip stream).
    learnPlayerManifestAssets(manifestUrlB, manifestB);
    const storeB: AssetStore = await AssetStore.fromManifest(manifestUrlB, {
      base: SITE_B,
      fetch: async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u === manifestUrlB) return Response.json(manifestB);
        return cacheFetch(u, init);
      },
    });
    expect(new Uint8Array(storeB.arrayBuffer("model.moc3"))).toEqual(raw);
    expect(calls).toEqual([`${SITE_A}${rel}`]); // zero download from story-pool!
  });

  test("cross-source cache rejects content with wrong SHA-256 or wrong size and safely falls back to the authoritative URL", async () => {
    const raw = randomBytes(20_000);
    const sha = await sha256Hex(raw);
    const rel = `assets/${sha}.png`;
    const wrongRaw = randomBytes(23_000); // wrong content AND wrong size
    const urlA = `${SITE_A}${rel}`;
    const urlB = `${SITE_B}${rel}`;

    // Poison cache via site A's URL (same-URL write trusts server; cross-source serving must re-verify).
    const networkA = (async () => new Response(wrongRaw.slice(), { headers: { "content-type": "image/png" } })) as typeof fetch;
    await createPlayerFileFetch("live2d", { network: networkA, cacheScope: sharedPlayerFileCacheScope })(urlA);

    // B's manifest expects true size; B's network returns the true bytes.
    learnPlayerManifestAssets(`${SITE_B}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "atlas.png": { asset: rel, size: raw.byteLength } },
    });
    let bCalls = 0;
    const networkB = (async (input: RequestInfo | URL) => {
      bCalls += 1;
      expect(urlOf(input)).toBe(urlB);
      return new Response(raw.slice(), { headers: { "content-type": "image/png" } });
    }) as typeof fetch;

    const resB = await createPlayerFileFetch("story", { network: networkB, cacheScope: sharedPlayerFileCacheScope })(urlB);
    expect(resB.headers.get("x-moenotes-cache")).toBe("miss");
    expect(new Uint8Array(await resB.arrayBuffer())).toEqual(raw);
    expect(bCalls).toBe(1);

    // Direct verifier: wrong size is rejected even when caller supplies wrong expectedSize.
    const mismatch = await verifyCasBodyForRequest({
      body: new Uint8Array([1, 2, 3]),
      rel: `assets/${"f".repeat(64)}.png`,
      expectedSize: 3,
    });
    expect(mismatch).toBeNull();

    // Corrupt non-gzip payload named `.gz` never verifies and never throws.
    const badGz = await verifyCasBodyForRequest({
      body: new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x99]),
      rel: `assets/${sha}.moc3.gz`,
      expectedSize: 100,
      expectedStored: 5,
    });
    expect(badGz).toBeNull();
  });

  test("concurrent loose fetches coalesce into one download and one caller's abort does not break another", async () => {
    const raw = randomBytes(25_000);
    const asset = await makeCasAsset(raw, "png");
    const url = `${SITE_A}${asset.rel}`;
    let calls = 0;
    const network = (async () => {
      calls += 1;
      await sleep(25);
      return new Response(raw.slice(), { headers: { "content-type": "image/png" } });
    }) as typeof fetch;

    const f1 = createPlayerFileFetch("story", { network });
    const f2 = createPlayerFileFetch("story", { network });
    const c1 = new AbortController();
    const p1 = f1(url, { signal: c1.signal });
    const p2 = f2(url, { signal: new AbortController().signal });
    c1.abort();

    await expect(p1).rejects.toMatchObject({ name: "AbortError" });
    const r2 = await p2;
    expect(new Uint8Array(await r2.arrayBuffer())).toEqual(raw);

    const r3 = await f2(url);
    expect(r3.headers.get("x-moenotes-cache")).toBe("hit");
    expect(new Uint8Array(await r3.arrayBuffer())).toEqual(raw);
    expect(calls).toBe(1);
  });

  test("cache-only lookup readCachedPlayerFile returns verified hits and never fetches network", async () => {
    const raw = randomBytes(9000);
    const asset = await makeCasAsset(raw, "json", false);
    const networkA = (async () => new Response(raw.slice(), { headers: { "content-type": "application/json" } })) as typeof fetch;
    learnPlayerManifestAssets(`${SITE_A}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "a.json": { asset: asset.rel, size: asset.size } },
    });
    await createPlayerFileFetch("live2d", { network: networkA, cacheScope: sharedPlayerFileCacheScope })(`${SITE_A}${asset.rel}`);

    learnPlayerManifestAssets(`${SITE_B}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "a.json": { asset: asset.rel, size: asset.size } },
    });
    const found = await readCachedPlayerFile(asset.rel, `${SITE_B}${asset.rel}`);
    expect(found).not.toBeNull();
    expect(new Uint8Array(await found!.blob.arrayBuffer())).toEqual(raw);

    const missing = await readCachedPlayerFile(`assets/${"e".repeat(64)}.png`, `${SITE_B}assets/${"e".repeat(64)}.png`);
    expect(missing).toBeNull();
  });
});

describe("Cross-pack reuse and pack fallback safety", () => {
  test("an entry already loaded from a viewer pack is sliced from memory for a story session without downloading the story pack or loose file", async () => {
    const rawA = randomBytes(70_000);
    const assetA = await makeCasAsset(rawA, "png");
    const relA = assetA.rel;
    const shaB = (await makeCasAsset(randomBytes(1000), "png")).rel;
    const modelManifestRel = `models/${MODEL_ID}.json`;

    // Viewer pack on chart-site: contains model manifest? No (viewer packs omit manifest) — only model CAS assets.
    const viewerPack = await buildMnpk({ [relA]: rawA }, "model", `${SITE_A}`);
    const storyPack = await buildMnpk({ [relA]: rawA, [shaB]: randomBytes(10) }, "model", POOL_ROOT);
    const networkCalls: string[] = [];
    const looseCalls: string[] = [];

    const packNet = (async (input: RequestInfo | URL) => {
      const url = urlOf(input).split("?")[0]!;
      networkCalls.push(url);
      if (url === `${SITE_A}${viewerPack.path}`) return new Response(viewerPack.bytes.slice());
      if (url === `${POOL_ROOT}${storyPack.path}`) return new Response(storyPack.bytes.slice());
      throw new Error(`unexpected pack fetch ${url}`);
    }) as typeof fetch;

    const viewerPackFetch = createMnpkPackFetch({
      root: SITE_A,
      items: [{ kind: "model", path: viewerPack.path, size: viewerPack.size, sha256: viewerPack.sha256, provides: [relA] }],
      kindPriority: { model: 1 },
      fallback: (async () => { throw new Error("viewer loose fallback not expected"); }) as typeof fetch,
      networkFetch: packNet,
      assertAllowedUrl: () => {},
      isEntryKey: (rel) => rel.startsWith("assets/"),
    });
    const viewerRes = await viewerPackFetch(`${SITE_A}${relA}`);
    expect(new Uint8Array(await viewerRes.arrayBuffer())).toEqual(rawA);
    expect(networkCalls).toEqual([`${SITE_A}${viewerPack.path}`]);

    learnPlayerManifestAssets(`${SITE_A}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "a.png": { asset: relA, size: rawA.byteLength } },
    });
    learnPlayerManifestAssets(`${SITE_B}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "a.png": { asset: relA, size: rawA.byteLength } },
    });

    const storyPackFetch = createStoryPackFetch({
      storyPoolCdn: POOL_ROOT,
      mediaMap: mediaMapWithPacks([
        { kind: "model", modelId: MODEL_ID, path: storyPack.path, size: storyPack.size, sha256: storyPack.sha256, provides: [relA] },
      ]),
      fetchManifestLoose: true,
      networkFetch: packNet,
      fallback: (async (input: RequestInfo | URL) => {
        looseCalls.push(urlOf(input));
        if (urlOf(input) === `${POOL_ROOT}${modelManifestRel}`) {
          return Response.json({ format: 3, id: MODEL_ID, files: { "a.png": { asset: relA, size: rawA.byteLength } } });
        }
        return new Response("pruned on server", { status: 404 });
      }) as typeof fetch,
    });

    // Model manifest served loosely without pulling cold story model pack.
    const manRes = await storyPackFetch(`${POOL_ROOT}${modelManifestRel}`);
    expect(manRes.status).toBe(200);
    expect(networkCalls).toEqual([`${SITE_A}${viewerPack.path}`]);

    // Model PNG sliced from viewer's in-memory pack: verified sha256 + size, zero story pack download, zero pruned loose 404.
    const res = await storyPackFetch(`${POOL_ROOT}${relA}`);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(rawA);
    expect(res.headers.get("x-moenotes-pack")).toBe(`${SITE_A}${viewerPack.path}`);
    expect(networkCalls).toEqual([`${SITE_A}${viewerPack.path}`]);
    expect(looseCalls).toEqual([`${POOL_ROOT}${modelManifestRel}`]);
    storyPackFetch.dispose();
    viewerPackFetch.dispose();
  });

  test("a cross-pack slice with mismatched SHA/size is refused and falls back to downloading the authoritative story pack", async () => {
    const rel = `assets/${"a".repeat(64)}.png`; // filename sha does not match bytes in pack V (simulates bad entry key)
    const goodBytes = randomBytes(30_000);
    const realSha = await sha256Hex(goodBytes);
    const realRel = `assets/${realSha}.png`;

    const badViewerBytes = randomBytes(30_000);
    const viewerPack = await buildMnpk({ [realRel]: badViewerBytes }, "model", SITE_A);
    const storyPack = await buildMnpk({ [realRel]: goodBytes }, "model", POOL_ROOT);
    const packCalls: string[] = [];

    const networkFetch = (async (input: RequestInfo | URL) => {
      const u = urlOf(input).split("?")[0]!;
      packCalls.push(u);
      if (u === `${SITE_A}${viewerPack.path}`) return new Response(viewerPack.bytes.slice());
      if (u === `${POOL_ROOT}${storyPack.path}`) return new Response(storyPack.bytes.slice());
      throw new Error(`unexpected ${u}`);
    }) as typeof fetch;

    await loadMnpkPackVerified({ packUrl: `${SITE_A}${viewerPack.path}`, expectedSize: viewerPack.size, expectedSha256: viewerPack.sha256, networkFetch });

    const storyPackFetch = createStoryPackFetch({
      storyPoolCdn: POOL_ROOT,
      mediaMap: mediaMapWithPacks([
        { kind: "model", modelId: MODEL_ID, path: storyPack.path, size: storyPack.size, sha256: storyPack.sha256, provides: [realRel] },
      ]),
      networkFetch,
      fallback: (async () => new Response("not found", { status: 404 })) as typeof fetch,
    });

    const res = await storyPackFetch(`${POOL_ROOT}${realRel}`);
    expect(res.headers.get("x-moenotes-pack")).toBe(`${POOL_ROOT}${storyPack.path}`);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(goodBytes);
    expect(packCalls).toEqual([`${SITE_A}${viewerPack.path}`, `${POOL_ROOT}${storyPack.path}`]);
    storyPackFetch.dispose();
    void rel;
  });

  test("a loose CAS blob already in player-files cache satisfies a pack-mapped asset without downloading the cold pack", async () => {
    const raw = randomBytes(12_000);
    const asset = await makeCasAsset(raw, "moc3", false);
    learnPlayerManifestAssets(`${SITE_A}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "m.moc3": { asset: asset.rel, size: asset.size } },
    });
    await createPlayerFileFetch("live2d", {
      network: (async () => new Response(raw.slice())) as typeof fetch,
      cacheScope: sharedPlayerFileCacheScope,
    })(`${SITE_A}${asset.rel}`);

    learnPlayerManifestAssets(`${POOL_ROOT}models/${MODEL_ID}.json`, {
      format: 3, id: MODEL_ID, files: { "m.moc3": { asset: asset.rel, size: asset.size } },
    });
    const fillerKey = (await makeCasAsset(randomBytes(5000), "bin")).rel;
    const storyPack = await buildMnpk({ [asset.rel]: raw, [fillerKey]: randomBytes(5000) }, "model", POOL_ROOT);
    let packDownloads = 0;
    const storyPackFetch = createStoryPackFetch({
      storyPoolCdn: POOL_ROOT,
      mediaMap: mediaMapWithPacks([
        { kind: "model", modelId: MODEL_ID, path: storyPack.path, size: storyPack.size, sha256: storyPack.sha256, provides: [asset.rel, fillerKey] },
      ]),
      networkFetch: (async () => { packDownloads += 1; return new Response(storyPack.bytes.slice()); }) as typeof fetch,
      fallback: (async () => { throw new Error("loose network fallback should not run"); }) as typeof fetch,
    });

    const res = await storyPackFetch(`${POOL_ROOT}${asset.rel}`);
    expect(res.headers.get("x-moenotes-cache")).toBe("hit");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(raw);
    expect(packDownloads).toBe(0);

    // An uncached entry in the same pack still downloads and serves the authoritative pack.
    const res2 = await storyPackFetch(`${POOL_ROOT}${fillerKey}`);
    expect(res2.status).toBe(200);
    expect(packDownloads).toBe(1);
    storyPackFetch.dispose();
  });
});

describe("Storage exceptions and SSR degrade gracefully", () => {
  test("memory cache continues to serve when IndexedDB open throws synchronously", async () => {
    const throwingIdb = { open() { throw new DOMException("denied", "SecurityError"); } };
    scopeGlobal.window = { indexedDB: throwingIdb, location: { href: "https://moenotes.example.test/" } };
    const raw = randomBytes(3000);
    const asset = await makeCasAsset(raw, "png");
    let calls = 0;
    const f = createPlayerFileFetch("live2d", {
      network: (async () => { calls += 1; return new Response(raw.slice()); }) as typeof fetch,
    });
    const url = `${SITE_A}${asset.rel}`;
    expect(new Uint8Array(await (await f(url)).arrayBuffer())).toEqual(raw);
    const second = await f(url);
    expect(second.headers.get("x-moenotes-cache")).toBe("hit");
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(raw);
    expect(calls).toBe(1);
    const cacheOnly = await readCachedPlayerFile(asset.rel, url); // memory still works with broken IDB, no throw
    expect(cacheOnly).not.toBeNull();
    expect(new Uint8Array(await cacheOnly!.blob.arrayBuffer())).toEqual(raw);
  });

  test("SSR (no window / no indexedDB) still works from network and memory without errors", async () => {
    delete scopeGlobal.window;
    const raw = randomBytes(2048);
    const asset = await makeCasAsset(raw, "png");
    let calls = 0;
    const f = createPlayerFileFetch("story", {
      network: (async () => { calls += 1; return new Response(raw.slice()); }) as typeof fetch,
    });
    const url = `${SITE_B}${asset.rel}`;
    expect(await (await f(url)).arrayBuffer()).toEqual(raw.slice().buffer);
    expect(await (await f(url)).arrayBuffer()).toEqual(raw.slice().buffer);
    expect(calls).toBe(1);
  });
});

describe("StoryLoadProgress consistency with cross-cache hits", () => {
  test("partial cross-pack hits give partial credit and only complete the planned pack once all its planned assets are served", async () => {
    const packUrl = "https://pool.test/story-pool/packs/planned.pack";
    const otherPackUrl = "https://chart.test/chart-site/packs/other.pack";
    const u1 = "https://pool.test/story-pool/assets/1111.png";
    const u2 = "https://pool.test/story-pool/assets/2222.png";
    const events: StoryLoadProgressUpdate[] = [];
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });
    const plannedNetworkCalls: string[] = [];

    const inner = tracker.wrapPlayerFetch((async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      plannedNetworkCalls.push(url);
      return new Response(new Uint8Array(500), {
        headers: { "content-length": "500", [PACK_SERVED_HEADER]: otherPackUrl, "x-moenotes-cross-cache": "pack" },
      });
    }) as typeof fetch);

    tracker.applyPlan({
      packs: new Map([[packUrl, 1000]]),
      loose: new Map(),
      assetPackByUrl: new Map([[u1, packUrl], [u2, packUrl]]),
      packAssets: new Map([[packUrl, [u1, u2]]]),
    });
    tracker.markPlayerLoadStarted();

    await (await inner(u1)).arrayBuffer();
    const afterOne = events.at(-1)!;
    expect(afterOne.phase).toBe("loading");
    expect(afterOne.loaded).toBe(500);
    expect(afterOne.loaded).toBeLessThan(afterOne.total);
    expect(events.some((e) => e.phase === "initializing")).toBe(false);

    await (await inner(u2)).arrayBuffer();
    await sleep(15);
    expect(events.at(-1)).toEqual({ phase: "initializing", loaded: 1000, total: 1000 });
    expect(plannedNetworkCalls).toEqual([u1, u2]); // never fetched packUrl itself
    tracker.dispose();
  });

  test("inner network stream byte counting is never double-counted by the outer wrapper", async () => {
    const looseUrl = "https://pool.test/story-pool/assets/3333.m4a";
    const events: StoryLoadProgressUpdate[] = [];
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });

    // Simulate network that streams 300 bytes, wrapped by wrapNetworkFetch, then outer player fetch returning a raw stream
    // without x-moenotes-cache (the scenario that used to double-count).
    const network = (async () => new Response(new Uint8Array(300), {
      status: 200, headers: { "content-length": "300" },
    })) as typeof fetch;
    const wrappedInner = tracker.wrapNetworkFetch(network);
    const outerPlayerFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = await wrappedInner(input, init);
      return new Response(r.body, { status: r.status, headers: r.headers });
    }) as typeof fetch;

    tracker.applyPlan({ packs: new Map(), loose: new Map([[looseUrl, 300]]), assetPackByUrl: new Map() });
    tracker.markPlayerLoadStarted();
    const res = await tracker.wrapPlayerFetch(outerPlayerFetch)(looseUrl);
    await res.arrayBuffer();
    await sleep(15);

    const last = events.at(-1)!;
    expect(last).toEqual({ phase: "initializing", loaded: 300, total: 300 });
    for (const e of events) {
      expect(e.loaded).toBeLessThanOrEqual(e.total);
      if (e.phase === "loading") expect(e.loaded).toBeLessThan(e.total);
    }
    tracker.dispose();
  });
});
