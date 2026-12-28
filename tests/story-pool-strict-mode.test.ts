import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { fetchStorySite } from "../src/lib/story/player-client";
import {
  getStoryPoolReadyRows,
  getStoryMediaMap as getMediaMap,
  resetStoryPoolMetadataCaches,
} from "../src/lib/story/pool-metadata";
import type { StoryMediaMap } from "../src/lib/story/pool-metadata";
const fetchDirectPoolRegionIndex = async (region: "tw" | "jp", opts: { metadataFetch?: typeof fetch; signal?: AbortSignal; storyPoolCdn?: string } = {}) => {
  const rows = await getStoryPoolReadyRows(region, opts.storyPoolCdn ?? STORY_POOL_CDN, opts.metadataFetch ?? globalThis.fetch, opts.signal);
  return rows as Array<{ advId: number }>;
};

const POOL_CDN = "https://pool-cdn.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const savedPoolCdn = { poolCdn: assetConfig.poolCdn, storyPoolCdn: assetConfig.storyPoolCdn };

beforeEach(() => {
  Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN });
  resetStoryPoolMetadataCaches();
});

afterEach(() => {
  Object.assign(assetConfig, savedPoolCdn);
  resetStoryPoolMetadataCaches();
});

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

/** Simulates a real network fetch whose request aborts (and fails its promise) when init.signal fires. */
function abortAwareFetch(handler: (url: string) => Response, delayMs = 25, calls?: Array<{ url: string; signal: AbortSignal | null | undefined }>) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    const signal = init?.signal;
    calls?.push({ url, signal });
    return new Promise<Response>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve(handler(url));
      }, delayMs);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }) as typeof fetch;
}

function validMediaMap(advId: number): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1",
    advId,
    asset: "adv_script_test",
    playbackMode: 0,
    master: { _playbackMode: 0, _titleTextId: "t" },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: {},
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
    stages: {},
    baseTemplates: {
      sceneBase: { asset: `assets/${"1".repeat(64)}.json` },
      uiBase: { asset: `assets/${"2".repeat(64)}.json` },
      fontsByLang: {},
    },
    commonMediaFiles: {},
    requires: { cubismCore: true, motionSync: false, baseCommands: [] },
    titlesByLang: {},
    chatStatusTextsByLang: {},
    audio: true,
    audioFormat: "aac",
  };
}

describe("story pool metadata caches under Strict Mode / caller aborts", () => {
  test("fetchStorySite: mount 1 aborts mid-flight, mount 2 reuses the still-running shared fetch and succeeds", async () => {
    Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN });
    const calls: Array<{ url: string; signal: AbortSignal | null | undefined }> = [];
    const metadataFetch = abortAwareFetch((url) => {
      const region = url.includes("-jp.") ? "jp" : "tw";
      return Response.json({
        format: "moenotes.story-index-lite/1",
        stories: [{ advId: region === "tw" ? 101 : 201, languages: ["ja"], title: `Story ${region}`, manifest: `meta/media-maps/${region}/${region === "tw" ? 101 : 201}.json` }],
      });
    }, 30, calls);

    const mount1 = new AbortController();
    const first = fetchStorySite(mount1.signal, { metadataFetch });
    const firstSettled = first.catch((error: unknown) => error);
    await new Promise((resolve) => setTimeout(resolve, 2));
    mount1.abort();

    const mount2 = new AbortController();
    const entries = await fetchStorySite(mount2.signal, { metadataFetch });
    expect((await firstSettled as { name?: string }).name).toBe("AbortError");

    expect(entries.map((entry) => entry.advId).sort()).toEqual([101, 201]);
    expect(entries.every((entry) => entry.manifest === `meta/media-maps/${entry.server}/${entry.advId}.json`)).toBe(true);
    // mount 2 succeeds and reads pool-ready indexes from the pool root (no backend /api/ routes).
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.some((call) => call.url.endsWith("meta/pool-ready-tw.json") && !call.signal?.aborted)).toBe(true);
    expect(calls.every((call) => !call.url.includes("/api/"))).toBe(true);
  });

  test("fetchDirectPoolRegionIndex: sequential Strict Mode mount after an already-aborted mount hits warm cache", async () => {
    Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN });
    let networkCount = 0;
    // Simulates a test mock fetcher that ignores init.signal and resolves later.
    const metadataFetch = (async () => {
      networkCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return Response.json({
        format: "moenotes.story-index-lite/1",
        stories: [{ advId: 300 + networkCount, languages: ["ja"], title: "A" }],
      });
    }) as typeof fetch;

    const c1 = new AbortController();
    const p1 = fetchDirectPoolRegionIndex("tw", { metadataFetch, signal: c1.signal });
    const settled1 = p1.catch((error: unknown) => error);
    c1.abort();
    expect((await settled1 as { name?: string }).name).toBe("AbortError");

    const p2 = fetchDirectPoolRegionIndex("tw", { metadataFetch, signal: new AbortController().signal });
    const rows = await p2;
    expect(rows).toHaveLength(1);
    expect(networkCount).toBe(1);
  });

  test("getMediaMap decouples shared fetch from caller signal and never caches rejected flights", async () => {
    const advId = 10000;
    const url = `${STORY_POOL_CDN}meta/media-maps/tw/${advId}.json`;
    const calls: Array<{ url: string; signal: AbortSignal | null | undefined }> = [];
    const fetcher = abortAwareFetch(() => Response.json(validMediaMap(advId)), 25, calls);

    const c1 = new AbortController();
    const flight1 = getMediaMap("tw", advId, STORY_POOL_CDN, fetcher, c1.signal);
    const settled1 = flight1.catch((error: unknown) => error);
    c1.abort();
    expect((await settled1 as { name?: string }).name).toBe("AbortError");

    const map = await getMediaMap("tw", advId, STORY_POOL_CDN, fetcher, new AbortController().signal);
    expect(map.advId).toBe(advId);
    expect(calls.map((call) => call.url)).toEqual([url]);
    expect(calls[0]?.signal ?? null).toBeNull();

    // A genuine failure is evicted from cache so the next caller retries instead of caching a rejection.
    resetStoryPoolMetadataCaches();
    let attempt = 0;
    const flakyFetch = (async () => {
      attempt += 1;
      return attempt === 1 ? new Response("boom", { status: 500 }) : Response.json(validMediaMap(advId));
    }) as typeof fetch;
    await expect(getMediaMap("tw", advId, STORY_POOL_CDN, flakyFetch)).rejects.toMatchObject({ status: 500 });
    await expect(getMediaMap("tw", advId, STORY_POOL_CDN, flakyFetch)).resolves.toMatchObject({ advId });
    expect(attempt).toBe(2);
  });

  test("pre-aborted signal rejects without starting network or poisoning subsequent callers", async () => {
    const c = new AbortController();
    c.abort();
    let called = 0;
    const fetcher = (async () => {
      called += 1;
      return Response.json({ format: "moenotes.story-index-lite/1", stories: [] });
    }) as typeof fetch;
    const preAborted = await fetchDirectPoolRegionIndex("tw", { storyPoolCdn: STORY_POOL_CDN, metadataFetch: fetcher, signal: c.signal })
      .catch((error: unknown) => error);
    expect((preAborted as { name?: string }).name).toBe("AbortError");
    expect(called).toBe(0);

    const rows = await fetchDirectPoolRegionIndex("tw", {
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch: fetcher,
      signal: new AbortController().signal,
    });
    expect(rows).toEqual([]);
    expect(called).toBe(1);
  });
});
