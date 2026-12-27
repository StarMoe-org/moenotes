import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  CHART_PACK_INDEX_FORMAT,
  createChartPackFetchForChart,
  createChartPackFetchForModel,
  getChartPackIndex,
  isChartPacksEnabled,
  isValidChartPackIndex,
  normalizeChartSiteRoot,
  resetChartPackIndexCache,
  type ChartPackIndex,
  type ChartPackItem,
} from "../src/lib/music/chart-pack-client";
import {
  MNPK_FORMAT,
  clearMnpkPackCache,
  resetMnpkPackCaches,
} from "../src/lib/packs/mnpk";

const SITE_ROOT = "https://chart-pack.example.test/chart-site/";

function asFetch(fn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): typeof fetch {
  return fn as unknown as typeof fetch;
}

async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const buf = data instanceof Uint8Array ? data.slice().buffer : data;
  const digest = await crypto.subtle.digest("SHA-256", buf as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hashHex(label: string): string {
  return createHash("sha256").update(label).digest("hex");
}

interface BlobFixture {
  asset: string;
  wire: Uint8Array;
  raw: Uint8Array;
  size: number;
  stored?: number;
  contentType: string;
}

function makeBlob(label: string, ext: string, value?: unknown): BlobFixture {
  const raw = ext.startsWith("json")
    ? new TextEncoder().encode(JSON.stringify(value ?? { label, ext }))
    : new TextEncoder().encode(`binary:${label}:${"x".repeat(37)}`);
  const gz = ext.endsWith(".gz");
  const wire = gz ? new Uint8Array(gzipSync(raw, { mtime: 0 })) : raw;
  const sha = createHash("sha256").update(raw).digest("hex");
  return {
    asset: `assets/${sha}.${ext}`,
    wire,
    raw,
    size: raw.byteLength,
    ...(gz ? { stored: wire.byteLength } : {}),
    contentType: ext.endsWith("png") ? "image/png" : ext.endsWith("m4a") ? "audio/mp4" : "application/json",
  };
}

function descriptorFor(blob: BlobFixture): { asset: string; size: number; stored?: number } {
  return { asset: blob.asset, size: blob.size, ...(blob.stored !== undefined ? { stored: blob.stored } : {}) };
}

interface BuiltPack {
  bytes: Uint8Array;
  sha256: string;
  path: string;
  url: string;
  size: number;
  entries: string[];
}

async function buildPack(entries: Record<string, Uint8Array>, kind: string): Promise<BuiltPack> {
  const keys = Object.keys(entries).sort();
  const offsets: Record<string, [number, number]> = {};
  let cursor = 0;
  for (const key of keys) {
    offsets[key] = [cursor, entries[key]!.byteLength];
    cursor = (cursor + entries[key]!.byteLength + 3) & ~3;
  }
  const json = JSON.stringify({ format: MNPK_FORMAT, kind, entries: offsets });
  const jsonBytes = new TextEncoder().encode(json);
  const headerLen = Math.max(64, (jsonBytes.byteLength + 3) & ~3);
  const dataBase = 16 + headerLen;
  const total = dataBase + Math.max(64, cursor);
  const bytes = new Uint8Array(total);
  for (let i = 0; i < 8; i += 1) bytes[i] = "MNPK0001".charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(8, headerLen, true);
  dv.setUint32(12, keys.length, true);
  bytes.fill(0x20, 16, dataBase);
  bytes.set(jsonBytes, 16);
  for (const key of keys) {
    const [offset, length] = offsets[key]!;
    bytes.set(entries[key]!, dataBase + offset);
  }
  const sha256 = await sha256Hex(bytes);
  const path = `packs/${sha256}.pack`;
  return { bytes, sha256, path, url: `${SITE_ROOT}${path}`, size: total, entries: keys };
}

function packResponse(pack: BuiltPack): Response {
  return new Response(pack.bytes.slice(), {
    status: 200,
    headers: { "content-type": "application/octet-stream", "content-length": String(pack.size) },
  });
}

function itemFor(kind: ChartPackItem["kind"], pack: BuiltPack, extra?: Partial<ChartPackItem>): ChartPackItem {
  return { kind, path: pack.path, size: pack.size, sha256: pack.sha256, provides: pack.entries, ...extra };
}

function emptyIndex(): ChartPackIndex {
  return { format: CHART_PACK_INDEX_FORMAT, version: 1, items: [], charts: {}, modelShared: [], models: {} };
}

const savedFlag = process.env.PUBLIC_CHART_PACKS;

beforeEach(async () => {
  delete process.env.PUBLIC_CHART_PACKS;
  resetChartPackIndexCache();
  resetMnpkPackCaches();
  await clearMnpkPackCache();
});

afterEach(async () => {
  if (savedFlag === undefined) delete process.env.PUBLIC_CHART_PACKS;
  else process.env.PUBLIC_CHART_PACKS = savedFlag;
  resetChartPackIndexCache();
  resetMnpkPackCaches();
  await clearMnpkPackCache();
});

describe("isValidChartPackIndex", () => {
  test("accepts a valid chart + model index", () => {
    const sharedKey = `assets/${"a".repeat(64)}.json.gz`;
    const item: ChartPackItem = {
      kind: "chart-shared",
      path: `packs/${"1".repeat(64)}.pack`,
      sha256: "1".repeat(64),
      size: 1024,
      provides: [sharedKey],
    };
    const raw = {
      format: CHART_PACK_INDEX_FORMAT,
      version: 1,
      items: [item, { ...item, kind: "chart-band", band: 1, path: `packs/${"2".repeat(64)}.pack`, sha256: "2".repeat(64) }],
      charts: { "100001_easy": [{ ...item, kind: "chart-diff", path: `packs/${"3".repeat(64)}.pack`, sha256: "3".repeat(64) }] },
      modelShared: [{ ...item, kind: "model-shared", path: `packs/${"4".repeat(64)}.pack`, sha256: "4".repeat(64) }],
      models: { adv_live2d_01: [{ ...item, kind: "model", path: `packs/${"5".repeat(64)}.pack`, sha256: "5".repeat(64) }] },
    };
    expect(isValidChartPackIndex(raw)).toBe(true);
    expect(isValidChartPackIndex(emptyIndex())).toBe(true);
  });

  test("fails closed on traversal, sha mismatches, size bounds, kinds, videos, foreign URLs, and bad map keys", () => {
    const baseItem = {
      kind: "chart-shared",
      path: `packs/${"a".repeat(64)}.pack`,
      sha256: "a".repeat(64),
      size: 512,
      provides: [`assets/${"b".repeat(64)}.json.gz`],
    };
    const withItem = (item: unknown, patch: Record<string, unknown> = {}) => ({
      ...emptyIndex(),
      items: [item],
      ...patch,
    });

    expect(isValidChartPackIndex(withItem({ ...baseItem, path: "packs/../evil.pack" }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, path: `https://evil.example.test/packs/${"a".repeat(64)}.pack` }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, sha256: "z".repeat(64) }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, sha256: "c".repeat(64) }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, path: "packs/abc.pack" }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, size: 79 }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, size: 64 * 1024 * 1024 + 1 }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, size: 100.5 }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, kind: "story" }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, kind: "chart-diff" }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, band: -1 }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, provides: [] }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, provides: [`assets/${"d".repeat(64)}.webm`] }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, provides: [`assets/${"d".repeat(64)}.mp4`] }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, provides: ["../secret.json"] }))).toBe(false);
    expect(isValidChartPackIndex(withItem({ ...baseItem, provides: [`assets/${"d".repeat(64)}.json?x=1`] }))).toBe(false);

    const diff = { ...baseItem, kind: "chart-diff" };
    for (const key of ["../bad", "has/slash", "", "a".repeat(65), "white space"]) {
      expect(isValidChartPackIndex({ ...emptyIndex(), charts: { [key]: [diff] } })).toBe(false);
    }
    const model = { ...baseItem, kind: "model" };
    for (const id of ["Model_A", "../m", "bad-id", ""]) {
      expect(isValidChartPackIndex({ ...emptyIndex(), models: { [id]: [model] } })).toBe(false);
    }
    expect(isValidChartPackIndex({ ...emptyIndex(), modelShared: [{ ...model, kind: "model" }] })).toBe(false);
    expect(isValidChartPackIndex({ ...emptyIndex(), format: "other", version: 1 })).toBe(false);
    expect(isValidChartPackIndex({ ...emptyIndex(), version: 2 })).toBe(false);
    expect(isValidChartPackIndex(null)).toBe(false);
  });
});

describe("getChartPackIndex", () => {
  test("Strict Mode safe: caller 1 aborts immediately, caller 2 still succeeds with 1 shared fetch", async () => {
    let calls = 0;
    const index = { ...emptyIndex(), items: [itemFor("chart-shared", await buildPack({ [`assets/${"e".repeat(64)}.json`]: new Uint8Array([1, 2]) }, "chart-shared"))] };
    const metadataFetch = asFetch(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return Response.json(index);
    });

    const ctrl = new AbortController();
    const p1 = getChartPackIndex(SITE_ROOT, { signal: ctrl.signal, metadataFetch });
    ctrl.abort();
    const p2 = getChartPackIndex(SITE_ROOT.slice(0, -1), { signal: undefined, metadataFetch });
    await expect(p1).rejects.toMatchObject({ name: "AbortError" });
    const resolved = await p2;
    expect(resolved).toEqual(index);
    expect(calls).toBe(1);

    // Subsequent callers hit the same memoized promise (no extra network request).
    expect(await getChartPackIndex(SITE_ROOT, { metadataFetch })).toEqual(index);
    expect(calls).toBe(1);

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(getChartPackIndex(`${SITE_ROOT}other/`, { signal: preAborted.signal, metadataFetch }))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  test("404, non-OK HTTP, network errors, malformed JSON, and invalid schema resolve to null (memoized)", async () => {
    for (const mode of ["404", "500", "network", "json", "schema"] as const) {
      resetChartPackIndexCache();
      let calls = 0;
      const metadataFetch = asFetch(async () => {
        calls += 1;
        if (mode === "404") return new Response("nf", { status: 404 });
        if (mode === "500") return new Response("err", { status: 500 });
        if (mode === "network") throw new Error("network down");
        if (mode === "json") return new Response("{not-json", { status: 200, headers: { "content-type": "application/json" } });
        return Response.json({ format: "wrong" });
      });
      const root = `https://case-${mode}.example.test/site/`;
      expect(await getChartPackIndex(root, { metadataFetch })).toBeNull();
      expect(await getChartPackIndex(root, { metadataFetch })).toBeNull();
      expect(calls).toBe(1);
    }
  });

  test("rejects non-HTTP or credential/query/fragment roots", () => {
    for (const bad of ["file:///tmp/site/", "ftp://host/x/", "https://user:pw@host/x/", "https://host/x/?a=1", "https://host/x/#f"]) {
      expect(() => normalizeChartSiteRoot(bad)).toThrow();
    }
  });
});

describe("createChartPackFetchForChart + AssetStore.fromManifest", () => {
  interface ChartScenario {
    sharedBlobs: BlobFixture[];
    bandBlobs: BlobFixture[];
    diff1Blobs: BlobFixture[];
    diff2Blobs: BlobFixture[];
    bgm: BlobFixture;
    jacket: BlobFixture;
    packs: { shared: BuiltPack; band: BuiltPack; diff1: BuiltPack; diff2: BuiltPack };
    index: ChartPackIndex;
    looseMap: Map<string, BlobFixture>;
    manifestUrl1: string;
    manifestUrl2: string;
    manifest1: Record<string, unknown>;
    manifest2: Record<string, unknown>;
    counts: { index: number; manifest: number; packGets: Map<string, number> };
    fallbackAssetUrls: string[];
    metadataFetch: typeof fetch;
    networkFetch: typeof fetch;
    fallbackFetch: typeof fetch;
  }

  async function makeChartScenario(): Promise<ChartScenario> {
    const sharedBlobs = Array.from({ length: 9 }, (_, i) => makeBlob(`shared_${i}_${Math.random()}`, "json.gz", { i, part: "scene" }));
    const bandBlobs = Array.from({ length: 2 }, (_, i) => makeBlob(`band_${i}_${Math.random()}`, "json", { i, band: 1 }));
    const diff1Blobs = [makeBlob("live1", "json", { scene: "livescene/scene.json" }), makeBlob("notes1", "json.gz", { notes: [1, 2, 3] })];
    const diff2Blobs = [makeBlob("notes2", "json.gz", { notes: [4, 5, 6] })];
    const bgm = makeBlob("bgm", "m4a");
    const jacket = makeBlob("jacket", "png");

    const packFrom = (blobs: BlobFixture[], kind: string) =>
      buildPack(Object.fromEntries(blobs.map((b) => [b.asset, b.wire])), kind);

    const packs = {
      shared: await packFrom(sharedBlobs, "chart-shared"),
      band: await packFrom(bandBlobs, "chart-band"),
      diff1: await packFrom(diff1Blobs, "chart-diff"),
      diff2: await packFrom(diff2Blobs, "chart-diff"),
    };

    const index: ChartPackIndex = {
      format: CHART_PACK_INDEX_FORMAT,
      version: 1,
      items: [itemFor("chart-shared", packs.shared), itemFor("chart-band", packs.band, { band: 1 })],
      charts: {
        "100001_easy": [itemFor("chart-diff", packs.diff1)],
        "100001_expert": [itemFor("chart-diff", packs.diff2)],
      },
      modelShared: [],
      models: {},
    };

    const files1: Record<string, unknown> = { "bgm.m4a": descriptorFor(bgm), "jacket.png": descriptorFor(jacket) };
    sharedBlobs.forEach((b, i) => { files1[`livenotes/part${i}.json`] = descriptorFor(b); });
    bandBlobs.forEach((b, i) => { files1[`band/band_${i}.json`] = descriptorFor(b); });
    files1["live.json"] = descriptorFor(diff1Blobs[0]!);
    files1["score/main.notes.json"] = descriptorFor(diff1Blobs[1]!);

    const files2: Record<string, unknown> = { "bgm.m4a": descriptorFor(bgm), "jacket.png": descriptorFor(jacket) };
    sharedBlobs.forEach((b, i) => { files2[`livenotes/part${i}.json`] = descriptorFor(b); });
    bandBlobs.forEach((b, i) => { files2[`band/band_${i}.json`] = descriptorFor(b); });
    files2["score/main.notes.json"] = descriptorFor(diff2Blobs[0]!);

    const manifest1 = { id: "100001_easy", kind: "chart", files: files1 };
    const manifest2 = { id: "100001_expert", kind: "chart", files: files2 };
    const manifestUrl1 = `${SITE_ROOT}charts/100001_easy.json`;
    const manifestUrl2 = `${SITE_ROOT}charts/100001_expert.json`;

    const looseMap = new Map<string, BlobFixture>();
    for (const b of [...sharedBlobs, ...bandBlobs, ...diff1Blobs, ...diff2Blobs, bgm, jacket]) {
      looseMap.set(b.asset, b);
    }

    const counts = { index: 0, manifest: 0, packGets: new Map<string, number>() };
    const fallbackAssetUrls: string[] = [];
    const packByUrl = new Map(Object.values(packs).map((p) => [p.url, p]));

    const metadataFetch = asFetch(async (input) => {
      const url = String(input).split("?")[0]!;
      if (url === `${SITE_ROOT}packs.json`) {
        counts.index += 1;
        return Response.json(index);
      }
      return new Response("not found", { status: 404 });
    });

    const networkFetch = asFetch(async (input) => {
      const url = String(input).split("?")[0]!;
      const pack = packByUrl.get(url);
      if (!pack) return new Response("not found", { status: 404 });
      counts.packGets.set(url, (counts.packGets.get(url) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 12));
      return packResponse(pack);
    });

    const fallbackFetch = asFetch(async (input) => {
      const url = String(input).split("?")[0]!;
      if (url === manifestUrl1) {
        counts.manifest += 1;
        return Response.json(manifest1);
      }
      if (url === manifestUrl2) {
        counts.manifest += 1;
        return Response.json(manifest2);
      }
      if (url.startsWith(`${SITE_ROOT}assets/`)) {
        const rel = url.slice(SITE_ROOT.length);
        fallbackAssetUrls.push(rel);
        const found = looseMap.get(rel);
        if (!found) return new Response("nf", { status: 404 });
        return new Response(found.wire.slice(), { status: 200, headers: { "content-type": found.contentType } });
      }
      throw new Error(`unexpected fallback URL ${url}`);
    });

    return {
      sharedBlobs, bandBlobs, diff1Blobs, diff2Blobs, bgm, jacket, packs, index, looseMap,
      manifestUrl1, manifestUrl2, manifest1, manifest2, counts, fallbackAssetUrls,
      metadataFetch, networkFetch, fallbackFetch,
    };
  }

  test("cold load fetches packs once (6-way concurrency coalesced), 2 loose BGM/jacket, 0 loose packed assets; switch reuses shared packs", async () => {
    const s = await makeChartScenario();
    const { AssetStore } = await import("ournotes-player");

    const session1 = await createChartPackFetchForChart(s.manifestUrl1, s.fallbackFetch, {
      metadataFetch: s.metadataFetch,
      networkFetch: s.networkFetch,
    });
    try {
      const store = await AssetStore.fromManifest(s.manifestUrl1, { fetch: session1.fetch });
      expect(store.info?.id).toBe("100001_easy");
      expect(store.json("live.json")).toEqual({ scene: "livescene/scene.json" });
      expect(store.json("score/main.notes.json")).toEqual({ notes: [1, 2, 3] });
      expect(store.bytes("bgm.m4a")).toEqual(s.bgm.wire);
      expect(store.bytes("jacket.png")).toEqual(s.jacket.wire);
    } finally {
      session1.dispose();
    }

    expect(s.counts.index).toBe(1);
    expect(s.counts.manifest).toBe(1);
    expect(s.counts.packGets.get(s.packs.shared.url)).toBe(1);
    expect(s.counts.packGets.get(s.packs.band.url)).toBe(1);
    expect(s.counts.packGets.get(s.packs.diff1.url)).toBe(1);
    expect([...s.counts.packGets.values()].reduce((a, b) => a + b, 0)).toBe(3);
    expect(s.fallbackAssetUrls.sort()).toEqual([s.bgm.asset, s.jacket.asset].sort());

    // Same-song difficulty switch: shared + band packs come from memory LRU, only diff2 pack is fetched.
    const session2 = await createChartPackFetchForChart(s.manifestUrl2, s.fallbackFetch, {
      metadataFetch: s.metadataFetch,
      networkFetch: s.networkFetch,
    });
    try {
      const store2 = await AssetStore.fromManifest(s.manifestUrl2, { fetch: session2.fetch });
      expect(store2.info?.id).toBe("100001_expert");
      expect(store2.json("score/main.notes.json")).toEqual({ notes: [4, 5, 6] });
    } finally {
      session2.dispose();
    }

    expect(s.counts.index).toBe(1);
    expect(s.counts.packGets.get(s.packs.shared.url)).toBe(1);
    expect(s.counts.packGets.get(s.packs.band.url)).toBe(1);
    expect(s.counts.packGets.get(s.packs.diff2.url)).toBe(1);
  });

  test("explicit 6 concurrent session.fetch calls to one pack coalesce to 1 pack download and exact slices", async () => {
    const s = await makeChartScenario();
    const session = await createChartPackFetchForChart(s.manifestUrl1, s.fallbackFetch, {
      metadataFetch: s.metadataFetch,
      networkFetch: s.networkFetch,
    });
    try {
      const responses = await Promise.all(s.sharedBlobs.slice(0, 6).map((b) => session.fetch(`${SITE_ROOT}${b.asset}`)));
      expect(s.counts.packGets.get(s.packs.shared.url)).toBe(1);
      for (let i = 0; i < responses.length; i += 1) {
        const res = responses[i]!;
        expect(res.status).toBe(200);
        expect(res.headers.get("content-length")).toBe(String(s.sharedBlobs[i]!.wire.byteLength));
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(s.sharedBlobs[i]!.wire);
      }
      expect(s.fallbackAssetUrls).toEqual([]);
    } finally {
      session.dispose();
    }
  });

  test("packs.json 404 falls back cleanly to loose for manifest and every asset", async () => {
    const s = await makeChartScenario();
    let looseAssets = 0;
    const fallback = asFetch(async (input) => {
      const url = String(input);
      if (url === s.manifestUrl1) return Response.json(s.manifest1);
      if (url.startsWith(`${SITE_ROOT}assets/`)) {
        looseAssets += 1;
        return new Response(s.looseMap.get(url.slice(SITE_ROOT.length))!.wire.slice());
      }
      return new Response("nf", { status: 404 });
    });
    const session = await createChartPackFetchForChart(s.manifestUrl1, fallback, {
      metadataFetch: asFetch(async () => new Response("missing", { status: 404 })),
      networkFetch: s.networkFetch,
    });
    expect(session.fetch).toBe(fallback);
    const { AssetStore } = await import("ournotes-player");
    const store = await AssetStore.fromManifest(s.manifestUrl1, { fetch: session.fetch });
    expect(store.json("live.json")).toEqual({ scene: "livescene/scene.json" });
    expect(looseAssets).toBeGreaterThanOrEqual(13);
    expect([...s.counts.packGets.values()].reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe("createChartPackFetchForModel + AssetStore.fromManifest", () => {
  test("Live2D model loads model-shared + model packs with zero loose asset requests and reuses shared pack across models", async () => {
    // glsl logical files are text in AssetStore; use a utf-8 shader text wire asset without .gz.
    const shaderText = new TextEncoder().encode("void main() { gl_FragColor = vec4(1.0); }");
    const shaderSha = createHash("sha256").update(shaderText).digest("hex");
    const shaderBlob: BlobFixture = {
      asset: `assets/${shaderSha}.glsl`, wire: shaderText, raw: shaderText, size: shaderText.byteLength, contentType: "text/plain",
    };

    const m1Blobs = [
      makeBlob("moc1", "moc3"),
      makeBlob("tex1", "png"),
      makeBlob("motion1", "json.gz", { motions: [] }),
    ];
    const m2Blobs = [makeBlob("moc2", "moc3"), makeBlob("tex2", "png")];
    const sharedPack = await buildPack({ [shaderBlob.asset]: shaderBlob.wire }, "model-shared");
    const m1Pack = await buildPack(Object.fromEntries(m1Blobs.map((b) => [b.asset, b.wire])), "model");
    const m2Pack = await buildPack(Object.fromEntries(m2Blobs.map((b) => [b.asset, b.wire])), "model");

    const index: ChartPackIndex = {
      format: CHART_PACK_INDEX_FORMAT,
      version: 1,
      items: [],
      charts: {},
      modelShared: [itemFor("model-shared", sharedPack)],
      models: {
        model_a: [itemFor("model", m1Pack)],
        model_b: [itemFor("model", m2Pack)],
      },
    };

    const looseMap = new Map([...m1Blobs, ...m2Blobs, shaderBlob].map((b) => [b.asset, b]));
    const packByUrl = new Map([[sharedPack.url, sharedPack], [m1Pack.url, m1Pack], [m2Pack.url, m2Pack]]);
    const packGets = new Map<string, number>();
    const looseAssets: string[] = [];

    const metadataFetch = asFetch(async (input) => {
      if (String(input) === `${SITE_ROOT}packs.json`) return Response.json(index);
      return new Response("nf", { status: 404 });
    });
    const networkFetch = asFetch(async (input) => {
      const url = String(input).split("?")[0]!;
      const pack = packByUrl.get(url);
      if (!pack) return new Response("nf", { status: 404 });
      packGets.set(url, (packGets.get(url) ?? 0) + 1);
      return packResponse(pack);
    });
    const fallbackFetch = asFetch(async (input) => {
      const url = String(input).split("?")[0]!;
      if (url === `${SITE_ROOT}models/model_a.json`) {
        return Response.json({
          id: "model_a",
          files: { "model.moc3": descriptorFor(m1Blobs[0]!), "tex.png": descriptorFor(m1Blobs[1]!), "mtn.json": descriptorFor(m1Blobs[2]!), "shader.glsl": descriptorFor(shaderBlob) },
        });
      }
      if (url === `${SITE_ROOT}models/model_b.json`) {
        return Response.json({
          id: "model_b",
          files: { "model.moc3": descriptorFor(m2Blobs[0]!), "tex.png": descriptorFor(m2Blobs[1]!), "shader.glsl": descriptorFor(shaderBlob) },
        });
      }
      if (url.startsWith(`${SITE_ROOT}assets/`)) {
        const rel = url.slice(SITE_ROOT.length);
        looseAssets.push(rel);
        return new Response(looseMap.get(rel)!.wire.slice());
      }
      return new Response("nf", { status: 404 });
    });

    const { AssetStore } = await import("ournotes-player/live2d");
    const s1 = await createChartPackFetchForModel(`${SITE_ROOT}models/model_a.json`, fallbackFetch, { metadataFetch, networkFetch });
    try {
      const store1 = await AssetStore.fromManifest(`${SITE_ROOT}models/model_a.json`, { fetch: s1.fetch, base: SITE_ROOT });
      expect(store1.bytes("model.moc3")).toEqual(m1Blobs[0]!.wire);
      expect(store1.json("mtn.json")).toEqual({ motions: [] });
      expect(store1.text("shader.glsl")).toContain("gl_FragColor");
    } finally {
      s1.dispose();
    }

    const s2 = await createChartPackFetchForModel(`${SITE_ROOT}models/model_b.json`, fallbackFetch, { metadataFetch, networkFetch });
    try {
      const store2 = await AssetStore.fromManifest(`${SITE_ROOT}models/model_b.json`, { fetch: s2.fetch, base: SITE_ROOT });
      expect(store2.bytes("tex.png")).toEqual(m2Blobs[1]!.wire);
      expect(store2.text("shader.glsl")).toContain("void main");
    } finally {
      s2.dispose();
    }

    expect(packGets.get(sharedPack.url)).toBe(1);
    expect(packGets.get(m1Pack.url)).toBe(1);
    expect(packGets.get(m2Pack.url)).toBe(1);
    expect(looseAssets).toEqual([]);
  });
});

describe("pack failure, circuit breaker, Range and containment safety", () => {
  async function setupSinglePackFetch(mode: "ok" | "404" | "sha" | "truncated") {
    const key1 = `assets/${hashHex(`fail1_${mode}_${Math.random()}`)}.json`;
    const key2 = `assets/${hashHex(`fail2_${mode}_${Math.random()}`)}.json`;
    const payload1 = new TextEncoder().encode(`packed-payload-1-${mode}`);
    const payload2 = new TextEncoder().encode(`packed-payload-2-${mode}`);
    const pack = await buildPack({ [key1]: payload1, [key2]: payload2 }, "chart-diff");
    const packItem = itemFor("chart-diff", pack);
    const index: ChartPackIndex = { ...emptyIndex(), charts: { "1_easy": [packItem] } };

    let packAttempts = 0;
    const looseUrls: string[] = [];
    let packHandler: (() => Promise<Response>) | null = null;

    const metadataFetch = asFetch(async () => Response.json(index));
    const networkFetch = asFetch(async () => {
      packAttempts += 1;
      if (packHandler) return packHandler();
      if (mode === "404") return new Response("nf", { status: 404 });
      if (mode === "sha") {
        const bad = pack.bytes.slice();
        bad[bad.length - 1] ^= 0xff;
        return new Response(bad, { status: 200, headers: { "content-type": "application/octet-stream" } });
      }
      if (mode === "truncated") {
        const short = pack.bytes.slice(0, pack.size - 16);
        return new Response(short, { status: 200, headers: { "content-type": "application/octet-stream" } });
      }
      return packResponse(pack);
    });
    const fallbackFetch = asFetch(async (input) => {
      looseUrls.push(String(input));
      return new Response(`loose:${String(input)}`);
    });

    const session = await createChartPackFetchForChart(`${SITE_ROOT}charts/1_easy.json`, fallbackFetch, {
      metadataFetch,
      networkFetch,
    });
    return { key1, key2, payload1, payload2, pack, session, getPackAttempts: () => packAttempts, looseUrls, setPackHandler: (fn: () => Promise<Response>) => { packHandler = fn; } };
  }

  test("pack 404, SHA-256 mismatch, and truncated pack all fall back to loose and trip 5-min cooldown", async () => {
    for (const mode of ["404", "sha", "truncated"] as const) {
      resetChartPackIndexCache();
      resetMnpkPackCaches();
      const t = await setupSinglePackFetch(mode);
      try {
        const r1 = await t.session.fetch(`${SITE_ROOT}${t.key1}`);
        expect(await r1.text()).toBe(`loose:${SITE_ROOT}${t.key1}`);
        const r2 = await t.session.fetch(`${SITE_ROOT}${t.key2}`);
        expect(await r2.text()).toBe(`loose:${SITE_ROOT}${t.key2}`);
        expect(t.getPackAttempts()).toBe(1);
        expect(t.looseUrls).toHaveLength(2);
      } finally {
        t.session.dispose();
      }
    }
  });

  test("caller AbortSignal abort rejects with AbortError and neither falls back nor trips the breaker", async () => {
    const t = await setupSinglePackFetch("ok");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let firstCall = true;
    t.setPackHandler(async () => {
      if (firstCall) {
        firstCall = false;
        await gate;
      }
      return packResponse(t.pack);
    });

    try {
      const ctrl = new AbortController();
      const pending = t.session.fetch(`${SITE_ROOT}${t.key1}`, { signal: ctrl.signal });
      void pending.catch(() => undefined);
      ctrl.abort();
      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
      expect(t.looseUrls).toHaveLength(0);

      // Let the shared download complete: the pack itself was not marked failed.
      release();
      await new Promise((r) => setTimeout(r, 40));
      const ok = await t.session.fetch(`${SITE_ROOT}${t.key1}`);
      expect(new Uint8Array(await ok.arrayBuffer())).toEqual(t.payload1);
      expect(t.looseUrls).toHaveLength(0);
    } finally {
      release();
      t.session.dispose();
    }
  });

  test("Range, non-GET, query URLs, and non-asset paths pass to fallback; foreign origins are refused", async () => {
    const t = await setupSinglePackFetch("ok");
    try {
      await t.session.fetch(`${SITE_ROOT}${t.key1}`, { headers: { Range: "bytes=0-3" } });
      await t.session.fetch(`${SITE_ROOT}${t.key1}`, { method: "POST" });
      await t.session.fetch(`${SITE_ROOT}${t.key1}?v=2`);
      await t.session.fetch(`${SITE_ROOT}charts/1_easy.json`);
      await t.session.fetch(`${SITE_ROOT}packs/${t.pack.sha256}.pack`);
      expect(t.getPackAttempts()).toBe(0);
      expect(t.looseUrls).toHaveLength(5);

      await expect(t.session.fetch(`https://foreign.example.test/chart-site/${t.key1}`)).rejects.toThrow();
      await expect(t.session.fetch(`${SITE_ROOT}assets/%2e%2e%2fpacks/evil.pack`)).rejects.toThrow();
      expect(t.looseUrls).toHaveLength(5);
    } finally {
      t.session.dispose();
    }
  });
});

describe("PUBLIC_CHART_PACKS kill switch", () => {
  test("0 / false (case-insensitive) disable packs immediately and pass fallbackFetch unchanged", async () => {
    let metaCalls = 0;
    const metadataFetch = asFetch(async () => { metaCalls += 1; return Response.json(emptyIndex()); });
    const fallback = asFetch(async () => new Response("loose"));

    for (const value of ["0", "false", "FALSE", "FaLsE"]) {
      process.env.PUBLIC_CHART_PACKS = value;
      expect(isChartPacksEnabled()).toBe(false);
      const session = await createChartPackFetchForChart(`${SITE_ROOT}charts/1_easy.json`, fallback, { metadataFetch });
      expect(session.fetch).toBe(fallback);
      session.dispose();
      const mSession = await createChartPackFetchForModel(`${SITE_ROOT}models/m_a.json`, fallback, { metadataFetch });
      expect(mSession.fetch).toBe(fallback);
      mSession.dispose();
    }
    expect(metaCalls).toBe(0);

    for (const value of ["1", "true", "yes", ""]) {
      process.env.PUBLIC_CHART_PACKS = value;
      expect(isChartPacksEnabled()).toBe(true);
    }
  });
});
