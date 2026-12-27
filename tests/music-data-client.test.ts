import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  createMusicDataLoader,
  createMusicFactsLoader,
  createMusicMetricsLoader,
  fetchMusicReplayResource,
  MUSIC_DATA_CACHE_TTL_MS,
  MUSIC_DATA_FORMAT,
  MUSIC_FACTS_FORMAT,
  MUSIC_MASTER_FORMAT,
  MUSIC_METRICS_FORMAT,
  MusicDataError,
  parseMusicMaster,
} from "../src/lib/chart-data/client";
import type { AssetCacheEntry } from "../src/lib/cache/asset-cache";
import { assetConfig } from "../src/config/assets";

const SOURCE_A = "https://a.invalid/music-data/music-data.json";
const SOURCE_B = "https://b.invalid/music-data/music-data.json";
const snapshot = (version: string) => ({ format: MUSIC_DATA_FORMAT, songs: [],
  provenance: { region: "tw", master: { version }, deck: { commit: `model-${version}` } },
  replay: { format: "nnnotes.replay-manifest/1", manifestUrl: `replay/${version}/manifest.json`, sha256: version.repeat(64), charts: 0 } });
const response = (version = "a") => new Response(JSON.stringify(snapshot(version)), { headers: { "content-type": "application/json" } });
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function environment() {
  let now = 1000, bypass = false;
  const disk = new Map<string, AssetCacheEntry>();
  const fetch = mock(async (_url: string, _init: RequestInit) => response());
  const get = mock(async (key: string) => disk.get(key) ?? null);
  const set = mock(async (entry: AssetCacheEntry) => { disk.set(entry.key, entry); });
  const remove = mock(async (key: string) => { disk.delete(key); });
  const dependencies = { fetch, get, set, delete: remove, now: () => now, bypass: () => bypass };
  return { disk, fetch, get, set, remove, page: () => createMusicDataLoader(dependencies),
    time: (value: number) => { now = value; }, bypass: (value: boolean) => { bypass = value; } };
}

describe("music-data short-lived snapshot cache", () => {
  test("concurrent readers download and parse once, then reuse the same object", async () => {
    const env = environment(), gate = deferred<Response>(), load = env.page();
    env.fetch.mockImplementation(() => gate.promise);
    const first = load(SOURCE_A), second = load(SOURCE_A);
    await Promise.resolve();
    expect(env.fetch).toHaveBeenCalledTimes(1);
    gate.resolve(response());
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    expect(await load(SOURCE_A)).toBe(a);
    expect(env.get).toHaveBeenCalledTimes(1);
    expect(env.fetch).toHaveBeenCalledTimes(1);
    expect(env.set).toHaveBeenCalledTimes(1);
    const stored = [...env.disk.values()][0]!;
    expect(JSON.parse(await stored.blob.text())).toEqual(snapshot("a"));
    expect(stored.expiresAt - stored.cachedAt).toBe(MUSIC_DATA_CACHE_TTL_MS);
    expect(stored.staleUntil).toBe(stored.expiresAt);
  });

  test("a page reload reuses the persisted body without extending its lifetime", async () => {
    const env = environment();
    await env.page()(SOURCE_A);
    const expiresAt = [...env.disk.values()][0]!.expiresAt;
    env.time(expiresAt - 1);
    const reload = env.page(), old = await reload(SOURCE_A);
    expect(old).toEqual(snapshot("a"));
    expect(await reload(SOURCE_A)).toBe(old);
    expect(env.fetch).toHaveBeenCalledTimes(1);
    expect([...env.disk.values()][0]!.expiresAt).toBe(expiresAt);
    env.time(expiresAt);
    env.fetch.mockImplementation(async () => response("b"));
    expect(await reload(SOURCE_A)).toEqual(snapshot("b"));
    expect(env.fetch).toHaveBeenCalledTimes(2);
    // Provenance and replay references always come from the same complete JSON body.
    expect(old).toEqual(snapshot("a"));
  });

  test("different source URLs never share memory, storage keys or replay identities", async () => {
    const env = environment(), load = env.page();
    env.fetch.mockImplementation(async url => response(url === SOURCE_A ? "a" : "b"));
    const a = await load(SOURCE_A), b = await load(SOURCE_B);
    expect(a).toEqual(snapshot("a"));
    expect(b).toEqual(snapshot("b"));
    expect(await load(`${SOURCE_A}#ignored`)).toBe(a);
    expect(env.disk.size).toBe(2);
    const reload = env.page();
    expect(await reload(SOURCE_B)).toEqual(snapshot("b"));
    expect(await reload(SOURCE_A)).toEqual(snapshot("a"));
    expect(env.fetch).toHaveBeenCalledTimes(2);
  });

  test("a stored longer TTL cannot turn this mutable file into a seven-day cache", async () => {
    const env = environment();
    await env.page()(SOURCE_A);
    const [key, entry] = [...env.disk.entries()][0]!;
    env.disk.set(key, { ...entry, expiresAt: entry.cachedAt + 7 * 86400000, staleUntil: entry.cachedAt + 30 * 86400000 });
    env.time(entry.cachedAt + MUSIC_DATA_CACHE_TTL_MS);
    env.fetch.mockImplementation(async () => response("b"));
    expect(await env.page()(SOURCE_A)).toEqual(snapshot("b"));
    expect(env.remove).toHaveBeenCalledWith(key);
    expect(env.fetch).toHaveBeenCalledTimes(2);
  });

  test("malformed, incompatible and wrongly attributed cached bodies retry the network", async () => {
    for (const poison of [
      { blob: new Blob(["{broken"]) },
      { blob: new Blob([JSON.stringify({ ...snapshot("a"), format: "nnnotes.music-data/99" })]) },
      { blob: new Blob([JSON.stringify({ ...snapshot("a"), songs: null })]) },
      { url: SOURCE_B },
    ]) {
      const env = environment();
      await env.page()(SOURCE_A);
      const [key, entry] = [...env.disk.entries()][0]!;
      env.disk.set(key, { ...entry, ...poison });
      env.fetch.mockImplementation(async () => response("b"));
      expect(await env.page()(SOURCE_A)).toEqual(snapshot("b"));
      expect(env.remove).toHaveBeenCalledWith(key);
      expect(env.fetch).toHaveBeenCalledTimes(2);
      expect(JSON.parse(await env.disk.get(key)!.blob.text())).toEqual(snapshot("b"));
    }
  });

  test("pre-aborted calls reject before touching either cache or network", async () => {
    const env = environment(), controller = new AbortController();
    controller.abort();
    await expect(env.page()(SOURCE_A, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(env.get).not.toHaveBeenCalled();
    expect(env.fetch).not.toHaveBeenCalled();
    expect(env.set).not.toHaveBeenCalled();
  });

  test("aborting one reader does not cancel a shared download or the surviving reader", async () => {
    const env = environment(), gate = deferred<Response>(), load = env.page(), controller = new AbortController();
    env.fetch.mockImplementation(() => gate.promise);
    const cancelled = load(SOURCE_A, controller.signal).catch(error => error);
    const survivor = load(SOURCE_A);
    await Promise.resolve();
    controller.abort();
    expect(await cancelled).toMatchObject({ name: "AbortError" });
    expect(env.fetch.mock.calls[0]![1].signal).toBeUndefined();
    gate.resolve(response());
    const data = await survivor;
    expect(data).toEqual(snapshot("a"));
    expect(await load(SOURCE_A)).toBe(data);
    expect(env.fetch).toHaveBeenCalledTimes(1);
  });

  test("a failed shared request does not poison the next retry", async () => {
    const env = environment(), gate = deferred<Response>(), load = env.page();
    env.fetch.mockImplementationOnce(() => gate.promise);
    env.fetch.mockImplementationOnce(() => gate.promise);
    const first = load(SOURCE_A).catch(error => error), second = load(SOURCE_A).catch(error => error);
    await Promise.resolve();
    gate.reject(new Error("offline"));
    expect(await first).toMatchObject({ message: "offline" });
    expect(await second).toMatchObject({ message: "offline" });
    expect(env.set).not.toHaveBeenCalled();
    env.fetch.mockImplementation(async () => response());
    expect(await load(SOURCE_A)).toEqual(snapshot("a"));
    expect(env.fetch).toHaveBeenCalledTimes(3);
  });

  test("a failed read is tried once more past the CDN cache", async () => {
    const env = environment(), load = env.page();
    env.fetch.mockImplementationOnce(async () => { throw new TypeError("Failed to fetch"); });
    expect(await load(SOURCE_A)).toEqual(snapshot("a"));
    expect(env.fetch).toHaveBeenCalledTimes(2);
    const retried = env.fetch.mock.calls[1]![0] as string;
    expect(retried.startsWith(`${SOURCE_A}?`)).toBe(true);
    expect(retried).toContain("_read=");
    // The kept snapshot still names the source, not the address the second attempt used.
    expect([...env.disk.values()][0]!.url).toBe(SOURCE_A);
  });

  test("the retry address is not shared between readers", async () => {
    // A UUID, not the clock: two readers retrying in the same millisecond must not share one edge entry.
    const env = environment(), load = env.page();
    env.fetch.mockImplementation(async () => new Response("unavailable", { status: 503 }));
    await expect(load(SOURCE_A)).rejects.toThrow("HTTP 503");
    await expect(load(SOURCE_A)).rejects.toThrow("HTTP 503");
    const retried = env.fetch.mock.calls.map(([url]) => String(url)).filter(url => url.includes("_read="));
    expect(retried).toHaveLength(2);
    expect(retried[0]).not.toBe(retried[1]);
  });

  test("invalid network responses are never remembered or written", async () => {
    const cases = [
      [() => new Response("unavailable", { status: 503 }), 2],
      [() => new Response("{broken"), 2],
      [() => new Response(JSON.stringify({ ...snapshot("a"), format: "nnnotes.music-data/99" })), 1],
    ] as const;
    for (const [make, attempts] of cases) {
      const env = environment(), load = env.page();
      env.fetch.mockImplementation(async () => make());
      await expect(load(SOURCE_A)).rejects.toThrow();
      expect(env.fetch).toHaveBeenCalledTimes(attempts);
      expect(env.disk.size).toBe(0);
      expect(env.set).not.toHaveBeenCalled();
      env.fetch.mockImplementation(async () => response());
      expect(await load(SOURCE_A)).toEqual(snapshot("a"));
      expect(env.fetch).toHaveBeenCalledTimes(attempts + 1);
    }
  });

  test("an allocation failure is not read again", async () => {
    // Reading a body this large can fail for want of memory; a second download would only repeat it.
    const env = environment(), load = env.page();
    env.fetch.mockImplementation(async () => ({ ok: true, status: 200,
      arrayBuffer: async () => { throw new RangeError("Array buffer allocation failed"); } }) as unknown as Response);
    await expect(load(SOURCE_A)).rejects.toThrow("allocation");
    expect(env.fetch).toHaveBeenCalledTimes(1);
  });

  test("expired snapshots are not served when the fresh network request fails", async () => {
    const env = environment(), load = env.page();
    await load(SOURCE_A);
    env.time(1000 + MUSIC_DATA_CACHE_TTL_MS);
    env.fetch.mockImplementation(async () => new Response("unavailable", { status: 503 }));
    await expect(load(SOURCE_A)).rejects.toThrow("HTTP 503");
    env.fetch.mockImplementation(async () => response());
    expect(await load(SOURCE_A)).toEqual(snapshot("a"));
    expect(env.fetch).toHaveBeenCalledTimes(4);
  });

  test("cache bypass reads the network every time without reading or populating caches", async () => {
    const env = environment(), load = env.page();
    await load(SOURCE_A);
    env.bypass(true);
    env.fetch.mockImplementation(async () => response("b"));
    expect(await load(SOURCE_A)).toEqual(snapshot("b"));
    expect(await load(SOURCE_A)).toEqual(snapshot("b"));
    expect(env.get).toHaveBeenCalledTimes(1);
    expect(env.set).toHaveBeenCalledTimes(1);
    expect(env.fetch).toHaveBeenCalledTimes(3);
    expect(JSON.parse(await [...env.disk.values()][0]!.blob.text())).toEqual(snapshot("a"));
  });

  test("unavailable or private storage falls back to memory and network", async () => {
    const env = environment(), load = env.page();
    env.get.mockImplementation(async () => { throw new Error("private mode"); });
    env.set.mockImplementation(async () => { throw new Error("quota"); });
    const data = await load(SOURCE_A);
    expect(await load(SOURCE_A)).toBe(data);
    expect(env.fetch).toHaveBeenCalledTimes(1);
    expect(await env.page()(SOURCE_A)).toEqual(snapshot("a"));
    expect(env.fetch).toHaveBeenCalledTimes(2);
  });

  test("the parsed response resolves while its background storage write is pending", async () => {
    const env = environment(), write = deferred<void>();
    env.set.mockImplementation(async entry => { await write.promise; env.disk.set(entry.key, entry); });
    expect(await env.page()(SOURCE_A)).toEqual(snapshot("a"));
    expect(env.disk.size).toBe(0);
    expect(env.set).toHaveBeenCalledTimes(1);
    write.resolve();
    await Promise.resolve();
    expect(env.disk.size).toBe(1);
  });
});

describe("replay runtime resources", () => {
  const url = "https://storage.bdon.moe/moenotes/music-data/replay/manifest.json";

  test("a failed read is tried once more past the CDN cache", async () => {
    const saved = globalThis.fetch, urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      if (urls.length === 1) throw new TypeError("Failed to fetch");
      return new Response(new Uint8Array([1, 2, 3]));
    }) as typeof fetch;
    try {
      expect([...new Uint8Array(await fetchMusicReplayResource(url))]).toEqual([1, 2, 3]);
      expect(urls).toHaveLength(2);
      expect(urls[1]).toContain("_read=");
    } finally { globalThis.fetch = saved; }
  });

  test("a missing resource is not read again", async () => {
    const saved = globalThis.fetch, urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return new Response("missing", { status: 404 });
    }) as typeof fetch;
    try {
      await expect(fetchMusicReplayResource(url)).rejects.toThrow("HTTP 404");
      expect(urls).toHaveLength(1);
    } finally { globalThis.fetch = saved; }
  });
});

// ---------------------------------------------------------------- M5 compact dual-read loaders

const sha256Of = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((v) => v.toString(16).padStart(2, "0")).join("");

function compactFixtures() {
  const facts = {
    format: MUSIC_FACTS_FORMAT, power: 300000, plainKind: 0,
    bonus: [[[250, 190, 160, 100, 100]]],
    provenance: { deck: { name: "ournotes-deck" }, exporter: { name: "nnnotes", version: "0.2.7" } },
    songs: [[100001, 120000, [1], 1, 0, [1, 2, 3], "j1", [[
      10000100, 3, 29, 29, 700, [600, 30, 40, 28, 2], [180, 175, 180], [[0, 180]],
      5000, 95000, 96000, 97000, [10000], [[8000, 16000]],
      [2, 3, 40, null, null, 1, 0],
      [[450000, 10], 460000, [0.1, 0.2], [[1000, 1000, 200, 200, 50, 40, [0, 0]]], null],
      [380000, [0.1, 0.2]],
    ]]]],
  };
  const master = {
    format: MUSIC_MASTER_FORMAT,
    songs: [{ id: 100001, title: { en: "Song 1" }, ruby: null, phonetic: null, lyricist: null, composer: null, arranger: null, bandName: null, scoreRanks: [] }],
    bands: [{ id: 1, name: { en: "Band 1" }, mainColor: "#123456" }],
    characters: [],
    gekisouCatalog: { skills: [], supportSkills: [], members: [], snaps: [] },
  };
  const metrics = { format: MUSIC_METRICS_FORMAT, songs: [[100001, [1, 2, 3], [[10000100, 3, 120000, 180, 175, 180, 700, 7.3, 0.5, 4.1, 24.0, 40, 0.5, 12.3]]]] };
  const legacy = { format: MUSIC_DATA_FORMAT, songs: [{ id: 1, charts: [] }], provenance: { region: "tw", master: { version: "legacy-mv" }, deck: { commit: "legacy-dc" } } };
  return { facts, master, metrics, legacy };
}

/** In-memory static server for compact dual-read tests with URL call log and optional per-URL body overrides. */
async function compactEnv(site = "https://data.example.invalid/music/zh-cn") {
  const { facts, master, metrics, legacy } = compactFixtures();
  const bodies: Record<string, string> = { facts: JSON.stringify(facts), master: JSON.stringify(master), metrics: JSON.stringify(metrics), legacy: JSON.stringify(legacy) };
  const encode = (s: string) => new TextEncoder().encode(s);
  const realShared = `${new URL("../", `${site}/`).href.replace(/\/$/, "")}/shared`;
  const urls = {
    build: `${site}/build.json`,
    facts: `${realShared}/music-facts-test.json`,
    master: `${realShared}/music-master-test.json`,
    metrics: `${realShared}/music-metrics-test.json`,
    legacy: `${site}/music-data.json`,
  };
  const buildDoc: Record<string, unknown> = {
    format: "moenotes.music-data-build/1", file: "music-data.json",
    replay: { format: "nnnotes.replay-manifest/1", manifestUrl: "replay/abc/manifest.json", sha256: "b".repeat(64), charts: 1 },
    provenance: { region: "tw", client: { versionName: "1.3.1" }, masterVersion: "mv-1", deckCommit: "dc-1" },
    facts: { file: "../shared/music-facts-test.json" },
    master: { file: "../shared/music-master-test.json" },
    metrics: { file: "../shared/music-metrics-test.json" },
  };

  const files = new Map<string, string>([
    [urls.legacy, bodies.legacy!],
    [urls.facts, bodies.facts!],
    [urls.master, bodies.master!],
    [urls.metrics, bodies.metrics!],
  ]);
  // Set real byte/sha integrity in pointers by default.
  for (const [key, ptrName] of [["facts", "facts"], ["master", "master"], ["metrics", "metrics"]] as const) {
    const text = files.get(urls[key as keyof typeof urls])!;
    (buildDoc[ptrName] as Record<string, unknown>).sha256 = await sha256Of(text);
    (buildDoc[ptrName] as Record<string, unknown>).bytes = encode(text).byteLength;
  }
  files.set(urls.build, JSON.stringify(buildDoc));

  const calls: Array<{ url: string; init: RequestInit }> = [];
  const overrides: Record<string, (callIndexForUrl: number) => Response | Promise<Response>> = {};
  const counts = new Map<string, number>();
  const fetch = mock(async (rawUrl: string, init: RequestInit) => {
    calls.push({ url: rawUrl, init });
    const baseCount = (counts.get(rawUrl) ?? 0);
    counts.set(rawUrl, baseCount + 1);
    // Count retries with _read= against base URL too.
    const u = new URL(rawUrl);
    u.searchParams.delete("_read");
    const cleanUrl = u.href;
    const idx = (counts.get(`clean:${cleanUrl}`) ?? 0);
    counts.set(`clean:${cleanUrl}`, idx + 1);
    if (overrides[cleanUrl]) return overrides[cleanUrl](idx);
    const body = files.get(cleanUrl);
    if (body === undefined) return new Response("missing", { status: 404 });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  });
  const get = mock(async (_key: string) => null as AssetCacheEntry | null);
  const set = mock(async (_entry: AssetCacheEntry) => undefined);
  const del = mock(async (_key: string) => undefined);
  const deps = { fetch, get, set, delete: del, now: () => 10_000, bypass: () => false };
  return { urls, files, buildDoc, overrides, deps, fetch, get, set, calls };
}

afterEach(() => {
  delete process.env.PUBLIC_MUSIC_DATA_CONTRACT;
});

describe("music compact dual-read loaders (M5)", () => {
  test("validateMusicData allows MUSIC_FACTS_FORMAT via legacy loader", async () => {
    const deps = { fetch: async () => new Response(JSON.stringify({ format: MUSIC_FACTS_FORMAT, songs: [] })), get: async () => null, set: async () => {}, delete: async () => {}, now: () => 0, bypass: () => false };
    const load = createMusicDataLoader(deps);
    expect((await load("https://a.invalid/music-facts.json")).format).toBe(MUSIC_FACTS_FORMAT);
  });

  test("createMusicFactsLoader happy path assembles atomically with isolated cache namespaces and memoized identity", async () => {
    const env = await compactEnv();
    const loadView = createMusicFactsLoader(env.deps);
    const first = await loadView(undefined, "https://data.example.invalid/music/zh-cn");
    expect(first.format).toBe(MUSIC_FACTS_FORMAT);
    expect(first.provenance).toMatchObject({ region: "tw", master: { version: "mv-1" }, deck: { commit: "dc-1" } });
    expect(first.replay?.manifestUrl).toBe("https://data.example.invalid/music/zh-cn/replay/abc/manifest.json");
    expect(first.songs?.[0]?.title?.en).toBe("Song 1");
    expect(first.songs?.[0]?.charts?.[0]?.deck?.expectation?.weights?.[0]).toEqual([[0.1, 0], [0.2, 0]]);
    const again = await loadView(undefined, "https://data.example.invalid/music/zh-cn");
    expect(again).toBe(first);

    const getKeys = env.get.mock.calls.map(([k]) => k);
    expect(getKeys.some((k) => k.startsWith(`chart-data:${MUSIC_FACTS_FORMAT}:`))).toBe(true);
    expect(getKeys.some((k) => k.startsWith(`chart-data:${MUSIC_MASTER_FORMAT}:`))).toBe(true);
    expect(getKeys.some((k) => k.startsWith(`chart-data:${MUSIC_DATA_FORMAT}:`))).toBe(false);
    // Legacy music-data.json was never fetched.
    expect(env.calls.map((c) => c.url)).not.toContain(env.urls.legacy);
  });

  test("shared facts/master URLs are fetched once across concurrent readers of two language sites, and build.json dedups with metrics loader", async () => {
    const envA = await compactEnv("https://data.example.invalid/music/zh-cn");
    const envB = await compactEnv("https://data.example.invalid/music/en-us");
    // Both sites share the exact same shared compact URLs under ../shared/.
    expect(envB.urls.facts).toBe(envA.urls.facts);
    expect(envB.urls.master).toBe(envA.urls.master);
    envB.files.clear();
    envB.files.set(envA.urls.build, JSON.stringify({ ...envB.buildDoc, facts: { file: envA.urls.facts }, master: { file: envA.urls.master }, metrics: { file: envA.urls.metrics } }));
    envB.files.set(envB.urls.build, JSON.stringify({ ...envB.buildDoc, facts: { file: envA.urls.facts }, master: { file: envA.urls.master }, metrics: { file: envA.urls.metrics } }));
    envB.files.set(envA.urls.facts, JSON.stringify(compactFixtures().facts));
    envB.files.set(envA.urls.master, JSON.stringify(compactFixtures().master));
    envB.files.set(envA.urls.metrics, JSON.stringify(compactFixtures().metrics));

    const calls: string[] = [];
    const allFiles = new Map<string, string>([
      ...envA.files, ...envB.files,
    ]);
    const fetch = mock(async (url: string, _init: RequestInit) => {
      calls.push(url);
      const body = allFiles.get(url);
      return body !== undefined ? new Response(body) : new Response("missing", { status: 404 });
    });
    const deps = { ...envA.deps, fetch };
    const buildCache = { inFlight: new Map(), cached: new Map() };
    const viewLoader = createMusicFactsLoader({ ...deps, buildCache });
    const metricsLoader = createMusicMetricsLoader({ ...deps, buildCache });

    const [a, b, m] = await Promise.all([
      viewLoader(undefined, "https://data.example.invalid/music/zh-cn"),
      viewLoader(undefined, "https://data.example.invalid/music/en-us"),
      metricsLoader(undefined, "https://data.example.invalid/music/zh-cn"),
    ]);
    // Per-site build.json differs (relative replay base), so assembled views differ by manifestUrl, but shared downloads happen once.
    expect(a.format).toBe(MUSIC_FACTS_FORMAT);
    expect(b.format).toBe(MUSIC_FACTS_FORMAT);
    expect(await viewLoader(undefined, "https://data.example.invalid/music/zh-cn")).toBe(a); // memoized per (facts, master, build)
    expect(m.format).toBe(MUSIC_METRICS_FORMAT);
    expect(calls.filter((u) => u === envA.urls.facts)).toHaveLength(1);
    expect(calls.filter((u) => u === envA.urls.master)).toHaveLength(1);
    expect(calls.filter((u) => u === envA.urls.build)).toHaveLength(1); // shared buildCache + in-flight dedup
    expect(calls.filter((u) => u === envA.urls.metrics)).toHaveLength(1);
  });

  test("build.json 404, missing facts/master pointers or missing snapshot provenance fall back cleanly to legacy music-data.json", async () => {
    for (const mode of ["build-404", "no-facts", "no-master", "no-provenance", "no-master-version"] as const) {
      const env = await compactEnv();
      const site = "https://data.example.invalid/music/zh-cn";
      if (mode === "build-404") {
        env.files.delete(env.urls.build);
      } else {
        const b = structuredClone(env.buildDoc) as Record<string, any>;
        if (mode === "no-facts") delete b.facts;
        if (mode === "no-master") delete b.master;
        if (mode === "no-provenance") delete b.provenance;
        if (mode === "no-master-version") delete b.provenance.masterVersion;
        env.files.set(env.urls.build, JSON.stringify(b));
      }
      const loadView = createMusicFactsLoader(env.deps);
      const data = await loadView(undefined, site);
      expect(data.format).toBe(MUSIC_DATA_FORMAT);
      expect(env.calls.map((c) => c.url)).toContain(env.urls.legacy);
      expect(env.calls.map((c) => c.url)).not.toContain(env.urls.facts);
    }
  });

  test("compact facts 404 falls back to legacy; corrupt compact retries once past edge cache then throws MusicDataError without mixing legacy", async () => {
    // 404 on compact facts URL -> clean legacy fallback.
    const env404 = await compactEnv();
    env404.files.delete(env404.urls.facts);
    const legacyData = await createMusicFactsLoader(env404.deps)(undefined, "https://data.example.invalid/music/zh-cn");
    expect(legacyData.format).toBe(MUSIC_DATA_FORMAT);

    // Corrupt first response (200 but broken facts), clean second response via pastEdgeCache -> succeeds on retry.
    const envRetry = await compactEnv();
    const goodFacts = envRetry.files.get(envRetry.urls.facts)!;
    envRetry.overrides[envRetry.urls.facts] = (idx) => new Response(idx === 0 ? JSON.stringify({ format: MUSIC_FACTS_FORMAT, power: 300000, plainKind: -5, bonus: [], songs: [] }) : goodFacts);
    const recovered = await createMusicFactsLoader(envRetry.deps)(undefined, "https://data.example.invalid/music/zh-cn");
    expect(recovered.format).toBe(MUSIC_FACTS_FORMAT);
    const factsRequests = envRetry.calls.map((c) => c.url).filter((u) => u === envRetry.urls.facts || u.startsWith(`${envRetry.urls.facts}?`));
    expect(factsRequests).toHaveLength(2);
    expect(factsRequests[1]).toContain("_read=");

    // Corrupt on both attempts -> MusicDataError, legacy music-data.json NOT fetched (no half-new/half-old mixing).
    const envBad = await compactEnv();
    envBad.overrides[envBad.urls.facts] = () => new Response("{broken json", { status: 200 });
    const loadBad = createMusicFactsLoader(envBad.deps);
    await expect(loadBad(undefined, "https://data.example.invalid/music/zh-cn")).rejects.toThrow(MusicDataError);
    const badRequests = envBad.calls.map((c) => c.url).filter((u) => u === envBad.urls.facts || u.startsWith(`${envBad.urls.facts}?`));
    expect(badRequests).toHaveLength(2);
    expect(envBad.calls.map((c) => c.url)).not.toContain(envBad.urls.legacy);
  });

  test("pointer sha256/bytes mismatch is treated as corruption (retried past edge, then fails)", async () => {
    const env = await compactEnv();
    env.overrides[env.urls.facts] = () => new Response(JSON.stringify({ ...compactFixtures().facts, plainKind: 3 }), { status: 200 });
    await expect(createMusicFactsLoader(env.deps)(undefined, "https://data.example.invalid/music/zh-cn")).rejects.toThrow(MusicDataError);
    const factsRequests = env.calls.map((c) => c.url).filter((u) => u.includes("music-facts-test.json"));
    expect(factsRequests).toHaveLength(2);
  });

  test("PUBLIC_MUSIC_DATA_CONTRACT=legacy forces legacy music-data.json for both facts and metrics loaders", async () => {
    process.env.PUBLIC_MUSIC_DATA_CONTRACT = "legacy";
    const env = await compactEnv();
    const site = "https://data.example.invalid/music/zh-cn";
    const factsView = await createMusicFactsLoader(env.deps)(undefined, site);
    expect(factsView.format).toBe(MUSIC_DATA_FORMAT);
    const metricsView = await createMusicMetricsLoader(env.deps)(undefined, site);
    expect(metricsView.format).toBe(MUSIC_DATA_FORMAT);
    const requested = env.calls.map((c) => c.url);
    expect(requested.length).toBe(2);
    expect(requested.every((u) => u === env.urls.legacy)).toBe(true); // never touches build.json
  });

  test("createMusicMetricsLoader reads build.json metrics pointer with metrics namespace, and falls back cleanly without pointer", async () => {
    const env = await compactEnv();
    const site = "https://data.example.invalid/music/zh-cn";
    const loadMetrics = createMusicMetricsLoader(env.deps);
    const m = await loadMetrics(undefined, site);
    expect(m.format).toBe(MUSIC_METRICS_FORMAT);
    expect(env.get.mock.calls.some(([k]) => k.startsWith(`chart-data:${MUSIC_METRICS_FORMAT}:`))).toBe(true);

    const envNoPtr = await compactEnv();
    const b = { ...envNoPtr.buildDoc } as Record<string, unknown>;
    delete b.metrics;
    envNoPtr.files.set(envNoPtr.urls.build, JSON.stringify(b));
    const fallback = await createMusicMetricsLoader(envNoPtr.deps)(undefined, site);
    expect(fallback.format).toBe(MUSIC_DATA_FORMAT);

    // Corrupt metrics twice -> MusicDataError, no legacy fallback mixing.
    const envBad = await compactEnv();
    envBad.overrides[envBad.urls.metrics] = () => new Response(JSON.stringify({ format: "wrong/1", songs: [] }));
    await expect(createMusicMetricsLoader(envBad.deps)(undefined, site)).rejects.toThrow(MusicDataError);
    expect(envBad.calls.map((c) => c.url)).not.toContain(envBad.urls.legacy);
  });

  test("isReleaseResource and redirect:no-follow (error) are enforced under releaseRoot, and replay manifest outside release is rejected", async () => {
    const releaseRoot = "https://cdn.example.invalid/versions/v1";
    const previous = assetConfig.releaseRoot;
    Object.assign(assetConfig, { releaseRoot });
    try {
      const site = `${releaseRoot}/music/zh-cn`;
      const env = await compactEnv(site);
      const data = await createMusicFactsLoader(env.deps)(undefined, site);
      expect(data.format).toBe(MUSIC_FACTS_FORMAT);
      for (const call of env.calls) {
        expect(call.init.redirect).toBe("error");
        if (call.url === env.urls.build) expect(call.init.cache).toBe("no-cache");
      }

      // Pointer outside releaseRoot must be refused before fetching it.
      const envOutside = await compactEnv(site);
      const b = structuredClone(envOutside.buildDoc) as Record<string, any>;
      b.facts = { file: "https://evil.example.invalid/facts.json" };
      envOutside.files.set(envOutside.urls.build, JSON.stringify(b));
      await expect(createMusicFactsLoader(envOutside.deps)(undefined, site)).rejects.toThrow(/outside the configured release/);
      expect(envOutside.calls.map((c) => c.url).some((u) => u.includes("evil.example.invalid"))).toBe(false);

      // Replay manifest URL outside releaseRoot is refused too.
      const envReplay = await compactEnv(site);
      const rb = structuredClone(envReplay.buildDoc) as Record<string, any>;
      rb.replay = { ...rb.replay, manifestUrl: "https://evil.example.invalid/replay/manifest.json" };
      envReplay.files.set(envReplay.urls.build, JSON.stringify(rb));
      await expect(createMusicFactsLoader(envReplay.deps)(undefined, site)).rejects.toThrow(/outside the configured release/);
    } finally {
      Object.assign(assetConfig, { releaseRoot: previous });
    }
  });

  test("parseMusicMaster is exported and validates music-master sidecars", () => {
    expect(parseMusicMaster(compactFixtures().master).format).toBe(MUSIC_MASTER_FORMAT);
  });
});
