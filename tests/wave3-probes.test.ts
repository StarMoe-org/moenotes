import { afterEach, describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { staticBrowserQueries } from "../src/lib/assets/static-browser";
import { setBuildFetchTransportForTests } from "../src/lib/build/fetch";
import { createMusicFactsLoader } from "../src/lib/chart-data/client";
import { getBuildMasterData, isMissingMasterTable, resetMasterDataSnapshotForTests } from "../src/lib/masterdata/build-snapshot";
import { fetchStorySite } from "../src/lib/story/player-client";

const savedStoryConfig = {
  storyPoolCdn: assetConfig.storyPoolCdn,
  storySite: assetConfig.storySite,
  storySiteJp: assetConfig.storySiteJp,
};

afterEach(() => {
  Object.assign(assetConfig, savedStoryConfig);
  resetMasterDataSnapshotForTests();
  setBuildFetchTransportForTests(undefined);
});

describe("Wave 3: speculative probing and redundant request cleanup", () => {
  test("slidePuzzle config exposes one deterministic site only", () => {
    expect(Object.keys(assetConfig.slidePuzzle)).toEqual(["site"]);
  });

  test("browser/index.json is fetched at most once per session across concurrent queries and Strict Mode aborts", async () => {
    const root = "https://wave3-browser.example.test/release";
    let indexCalls = 0;
    const readJson = (async (url: string) => {
      if (url.endsWith("/browser/index.json")) {
        indexCalls += 1;
        await Bun.sleep(10);
        return {
          format: "moenotes.browser/1",
          sources: [{
            region: "tw", locale: "zh-Hant", language: "zh-tw", resource_version: "1", snapshot: "tw:zh-Hant:1",
            path: "browser/tw-catalog.json",
          }],
        };
      }
      return { entries: [] };
    }) as unknown as Parameters<typeof staticBrowserQueries>[1];

    const read = staticBrowserQueries(root, readJson);
    const c1 = new AbortController();
    const p1 = read(`${root}/regions`, c1.signal);
    const p2 = read(`${root}/regions`, new AbortController().signal);
    const p3 = read(`${root}/catalogs?region=tw&locale=zh-Hant`, new AbortController().signal);
    await Bun.sleep(2);
    c1.abort();
    await expect(p1).rejects.toMatchObject({ name: "AbortError" });
    await Promise.all([p2, p3]);
    // Later sequential queries (remounts, page changes) also hit the session cache: index.json was fetched once.
    await read(`${root}/regions`, new AbortController().signal);
    expect(indexCalls).toBe(1);
  });

  test("deck default-fetch production path caches build.json across sequential calls and never cancels shared downloads", () => {
    const result = Bun.spawnSync([process.execPath, "--no-env-file", "-e", `
      const requests = [];
      const sha256Hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(v => v.toString(16).padStart(2, "0")).join("");
      // Publish a valid build.json replay pointer by computing the manifest hash up front.
      const manifest = {
        format: "nnnotes.replay-manifest/1",
        deckData: { format: "nnnotes.deck-data/1", url: "deck-data.json", sha256: "${"a".repeat(64)}", bytes: 10 },
        engine: { model: { commit: "abc123" } },
        recommendEngine: {
          model: { commit: "abc123" },
          js: { url: "js.js", sha256: "${"b".repeat(64)}", bytes: 10 },
          wasm: { url: "wasm.wasm", sha256: "${"c".repeat(64)}", bytes: 10 },
        },
      };
      const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
      const manifestSha = await sha256Hex(manifestBytes);
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        requests.push({ href: url.href, signal: init?.signal ?? null });
        await new Promise(r => setTimeout(r, url.pathname.endsWith("/build.json") ? 5 : 25));
        if (url.pathname.endsWith("/build.json")) {
          return Response.json({ format: "moenotes.music-data-build/1", replay: { format: "nnnotes.replay-manifest/1", manifestUrl: "replay/" + manifestSha + "/manifest.json", sha256: manifestSha } });
        }
        if (url.pathname.endsWith("/manifest.json")) return new Response(manifestBytes.slice());
        return new Response("missing", { status: 404 });
      };
      const { resolveDeckRuntime } = await import("./src/lib/deck/runtime-source.ts");
      const c1 = new AbortController();
      const first = resolveDeckRuntime("tw", { engineOverride: null, signal: c1.signal });
      const firstSettled = first.catch(e => e);
      await new Promise(r => setTimeout(r, 12));
      c1.abort();
      const second = await resolveDeckRuntime("tw", { engineOverride: null });
      const third = await resolveDeckRuntime("tw", { engineOverride: null });
      const firstResult = await firstSettled;
      const buildCalls = requests.filter(r => r.href.endsWith("/build.json"));
      console.log(JSON.stringify({
        firstAborted: firstResult instanceof Error,
        secondStatus: second.status, thirdStatus: third.status,
        buildCalls: buildCalls.length,
        abortedNetworkSignals: requests.filter(r => r.signal && r.signal.aborted).length,
      }));
    `], {
      env: { ...process.env, PUBLIC_ASSET_RELEASE_ROOT: "", PUBLIC_MUSIC_DATA_CONTRACT: "" },
    });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const line = result.stdout.toString().trim().split(/\r?\n/).at(-1)!;
    expect(JSON.parse(line)).toEqual({
      firstAborted: true,
      secondStatus: "available",
      thirdStatus: "available",
      buildCalls: 1,
      abortedNetworkSignals: 0,
    });
  });

  test("non-pool fetchStorySite decouples stories.json from caller abort, caches flight and handles empty regions", async () => {
    Object.assign(assetConfig, {
      storyPoolCdn: "",
      storySite: "https://legacy-story.example.test/tw",
      storySiteJp: "https://legacy-story.example.test/jp",
    });
    const signals: Array<AbortSignal | null | undefined> = [];
    const metadataFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      signals.push(init?.signal);
      return new Promise<Response>((resolve, reject) => {
        const signal = init?.signal;
        const timer = setTimeout(() => {
          resolve(Response.json({
            stories: [{ advId: url.includes("/jp/") ? 201 : 101, languages: ["ja"], manifest: `stories/${url.includes("/jp/") ? 201 : 101}.json` }],
          }));
        }, 20);
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
        }, { once: true });
      });
    }) as unknown as typeof fetch;

    const mount1 = new AbortController();
    const first = fetchStorySite(mount1.signal, { metadataFetch });
    const firstSettled = first.catch((error: unknown) => error);
    await Bun.sleep(3);
    mount1.abort();
    const entries = await fetchStorySite(new AbortController().signal, { metadataFetch });
    expect((await firstSettled as { name?: string }).name).toBe("AbortError");
    expect(entries.map((entry) => entry.advId).sort()).toEqual([101, 201]);
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s != null && !s.aborted && s !== mount1.signal)).toBe(true);

    // Sequential third mount reuses warm TTL cache.
    await fetchStorySite(new AbortController().signal, { metadataFetch });
    expect(signals).toHaveLength(2);

    // One region failing with 500 while the other legitimately has 404/[] resolves to [], not an index failure.
    const partialFetch = (async (input: RequestInfo | URL) =>
      String(input).includes("/tw/") ? new Response("err", { status: 500 }) : new Response("missing", { status: 404 })) as unknown as typeof fetch;
    expect(await fetchStorySite(new AbortController().signal, { metadataFetch: partialFetch })).toEqual([]);
  });

  test("build-snapshot fetchJsonWithRetry never retries deterministic 404 four times", async () => {
    const prevDir = process.env.MOENOTES_MASTERDATA_DIR;
    const prevCacheDir = process.env.MOENOTES_FETCH_CACHE_DIR;
    delete process.env.MOENOTES_MASTERDATA_DIR;
    delete process.env.MOENOTES_FETCH_CACHE_DIR;
    let table404s = 0;
    let index404s = 0;
    try {
      setBuildFetchTransportForTests(async (input) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.pathname.endsWith("/current_version.json")) {
          return Response.json({ dataVersion: "v1", regions: { "hk-tw-mo": { version: "rv1" } } });
        }
        if (url.pathname.endsWith("/index.json")) {
          index404s += 1;
          return new Response("missing", { status: 404 });
        }
        if (url.pathname.endsWith("MasterNoSuchTable404.json")) {
          table404s += 1;
          return new Response("missing", { status: 404 });
        }
        return new Response("unexpected", { status: 500 });
      });
      resetMasterDataSnapshotForTests();
      const error = await getBuildMasterData("MasterNoSuchTable404.json", (raw) => raw, "tw").catch((e: unknown) => e);
      expect(isMissingMasterTable(error)).toBe(true);
      expect(table404s).toBe(1);
      expect(index404s).toBe(1);
    } finally {
      if (prevDir === undefined) delete process.env.MOENOTES_MASTERDATA_DIR;
      else process.env.MOENOTES_MASTERDATA_DIR = prevDir;
      if (prevCacheDir === undefined) delete process.env.MOENOTES_FETCH_CACHE_DIR;
      else process.env.MOENOTES_FETCH_CACHE_DIR = prevCacheDir;
    }
  });

  test("chart-data build.json reader coalesces concurrent readers even when cache bypass is active", async () => {
    let buildCalls = 0;
    const legacyDoc = { format: "nnnotes.music-data/2", songs: [] };
    const fetchMock = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/build.json")) {
        buildCalls += 1;
        await Bun.sleep(15);
        return new Response("missing", { status: 404 });
      }
      if (url.endsWith("/music-data.json")) return Response.json(legacyDoc);
      throw new Error(`unexpected url ${url}`);
    }) as typeof fetch;
    const deps = {
      fetch: fetchMock,
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      now: () => Date.now(),
      bypass: () => true,
    };
    const site = "https://wave3-music.example.test/music/zh-cn";
    const loadA = createMusicFactsLoader({ ...deps, buildCache: { inFlight: new Map(), cached: new Map() } });
    const [a, b] = await Promise.all([loadA(undefined, site), loadA(undefined, site)]);
    expect(a.songs).toEqual([]);
    expect(b.songs).toEqual([]);
    expect(buildCalls).toBe(1);
  });
});
