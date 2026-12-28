import { assetConfig } from "@/config/assets";
import { createPlayerFileFetch, sharedPlayerFileCacheScope } from "@/lib/cache/player-files";
import { loadCubismCore } from "@/lib/live2d/client";
import {
  getIndexedStoryManifestPath,
  getStoriesIndexUrl,
  getStorySites,
  isStoryPickerStoryReleasedForServer,
  STORY_LANGUAGES,
  type StoryPickerStory,
  type StorySiteEntry,
  type StorySiteRegion,
} from "@/lib/story/player-data";

/** Network side of the story player: static CDN story indexes and the page-side runtimes. */

/**
 * The story player's fetch function: a story's files (its models' too) come from the browser's player file cache once
 * downloaded, so replaying an episode or switching its language downloads nothing again.
 */
export const storyPlayerFetch = createPlayerFileFetch("story", { cacheScope: sharedPlayerFileCacheScope });

const STORY_LANGUAGE_SET: ReadonlySet<string> = new Set(STORY_LANGUAGES);

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Browser-native fetch looked up per call so spies and AbortSignal overrides behave normally. */
const directFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export interface FetchStorySiteOptions {
  stories?: readonly StoryPickerStory[];
  now?: number;
  metadataFetch?: typeof fetch;
}

function supportsRegion(entry: JsonRecord, server: StorySiteRegion): boolean {
  if (entry.regions === undefined) return true;
  return Array.isArray(entry.regions) && entry.regions.every((region) => typeof region === "string") && entry.regions.includes(server);
}

/** Sanitize one upstream `stories.json` row into a direct static CDN index entry. */
export function buildDirectStaticStoryEntry(
  raw: unknown,
  site: { root: string; server: StorySiteRegion },
): StorySiteEntry | null {
  if (!isRecord(raw) || typeof raw.advId !== "number" || !Number.isSafeInteger(raw.advId) || raw.advId <= 0) return null;
  const advId = raw.advId;
  const manifest = getIndexedStoryManifestPath(raw.manifest, advId);
  if (!manifest || !supportsRegion(raw, site.server)) return null;

  const languages = Array.isArray(raw.languages)
    ? [...new Set(raw.languages.filter((lang): lang is string => typeof lang === "string" && STORY_LANGUAGE_SET.has(lang)))]
    : [];
  if (languages.length === 0) return null;

  const titles: Record<string, string> = {};
  if (isRecord(raw.titles)) {
    for (const lang of STORY_LANGUAGES) {
      const title = raw.titles[lang];
      if (typeof title === "string" && title.trim()) titles[lang] = title;
    }
  }
  const language = typeof raw.language === "string" && languages.includes(raw.language)
    ? raw.language
    : languages[0]!;

  let size: StorySiteEntry["size"];
  if (isRecord(raw.size) && typeof raw.size.common === "number" && Number.isFinite(raw.size.common) && raw.size.common >= 0) {
    const languageSizes: Record<string, number> = {};
    if (isRecord(raw.size.languages)) {
      for (const [key, value] of Object.entries(raw.size.languages)) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) languageSizes[key] = value;
      }
    }
    size = { common: raw.size.common, languages: languageSizes };
  }

  return {
    id: String(advId),
    advId,
    server: site.server,
    root: site.root.replace(/\/+$/, ""),
    manifest,
    titles,
    languages,
    language,
    playbackMode: raw.playbackMode === 1 ? 1 : 0,
    audio: raw.audio !== false,
    ...(size ? { size } : {}),
  };
}

/** Browser-direct read of `<storySite>/stories.json` (never a same-origin backend proxy). */
export async function fetchStaticStorySiteIndex(
  site: { root: string; server: StorySiteRegion },
  signal: AbortSignal,
  options?: FetchStorySiteOptions,
): Promise<StorySiteEntry[]> {
  const url = getStoriesIndexUrl(site.root);
  const response = await (options?.metadataFetch ?? directFetch)(url, {
    signal,
    credentials: "omit",
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const index: unknown = await response.json();
  if (!isRecord(index) || (index.format !== undefined && index.format !== "ournotes.stories/1") || !Array.isArray(index.stories)) {
    return [];
  }

  const now = options?.now ?? Date.now();
  const out: StorySiteEntry[] = [];
  const seen = new Set<number>();
  for (const raw of index.stories) {
    const entry = buildDirectStaticStoryEntry(raw, site);
    if (!entry || seen.has(entry.advId)) continue;
    if (options?.stories) {
      const local = options.stories.find((story) => story.advId === entry.advId);
      if (!local || !isStoryPickerStoryReleasedForServer(local, site.server, now)) continue;
    }
    seen.add(entry.advId);
    out.push(entry);
  }
  return out;
}

const LEGACY_INDEX_TTL_MS = 30_000;
const legacyIndexCache = new WeakMap<typeof fetch, { signature: string; expiresAt: number; promise: Promise<StorySiteEntry[]> }>();

function raceWithCallerSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void promise.catch(() => undefined);
    return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { cleanup(); resolve(value); },
      (error: unknown) => { cleanup(); reject(error); },
    );
  });
}

function summarizeSiteResults(results: PromiseSettledResult<StorySiteEntry[]>[]): StorySiteEntry[] {
  const fulfilled = results.filter((result): result is PromiseFulfilledResult<StorySiteEntry[]> => result.status === "fulfilled");
  if (fulfilled.length === 0) {
    throw results.find((result): result is PromiseRejectedResult => result.status === "rejected")?.reason
      ?? new Error("Story index could not be read");
  }
  for (const result of results) if (result.status === "rejected") console.warn("[story-player] a story region could not be read:", result.reason);
  return fulfilled.flatMap((result) => result.value);
}

/** Non-pool `stories.json` loads: shared in-flight/TTL flight on an internal signal so Strict Mode aborts never cancel it. */
function fetchLegacyStorySites(
  signal: AbortSignal,
  options?: FetchStorySiteOptions,
): Promise<StorySiteEntry[]> {
  const sites = getStorySites();
  const fetcher = options?.metadataFetch ?? directFetch;
  const signature = sites.map((site) => `${site.server}:${site.root}`).join("|");
  const useCache = !options?.stories;
  const cached = useCache ? legacyIndexCache.get(fetcher) : undefined;
  const load = cached && cached.signature === signature && cached.expiresAt > Date.now()
    ? cached.promise
    : Promise.allSettled(sites.map((site) => {
      // Never bind the shared HTTP request to one caller's signal; callers race their own signal below.
      const internal = new AbortController();
      return fetchStaticStorySiteIndex(site, internal.signal, options);
    })).then(summarizeSiteResults);

  if (useCache && load !== cached?.promise) {
    const entry = { signature, expiresAt: Date.now() + LEGACY_INDEX_TTL_MS, promise: load };
    legacyIndexCache.set(fetcher, entry);
    load.catch(() => {
      if (legacyIndexCache.get(fetcher) === entry) legacyIndexCache.delete(fetcher);
    });
  }
  return raceWithCallerSignal(load, signal);
}

/**
 * The release-gated stories of every configured region, loaded directly by the browser from static CDN files:
 *  - `assetConfig.storyPoolCdn` set: `meta/pool-ready-<region>.json` of the static story pool;
 *  - otherwise: `stories.json` of `assetConfig.storySite` / `assetConfig.storySiteJp`.
 * No backend proxy is consulted. A region that cannot be read is skipped when another succeeds; the call only fails
 * when every configured region fails.
 */
export async function fetchStorySite(
  signal: AbortSignal,
  options?: FetchStorySiteOptions,
): Promise<StorySiteEntry[]> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
  if (!assetConfig.storyPoolCdn?.trim()) return fetchLegacyStorySites(signal, options);

  const regions: StorySiteRegion[] = ["tw", "jp"];
  const results = await Promise.allSettled(regions.map((region) => fetchPoolRegionEntries(region, signal, options)));
  if (signal.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
  return summarizeSiteResults(results);
}

/** Read one region's pool index through ournotes-player 0.3 `fetchStoryIndex`, then apply release gating. */
async function fetchPoolRegionEntries(
  region: StorySiteRegion,
  signal: AbortSignal,
  options?: FetchStorySiteOptions,
): Promise<StorySiteEntry[]> {
  const { fetchStoryIndex } = await import("ournotes-player/story");
  const index = await fetchStoryIndex(assetConfig.storyPoolCdn, {
    region,
    signal,
    fetch: options?.metadataFetch ?? directFetch,
  });
  const now = options?.now ?? Date.now();
  const out: StorySiteEntry[] = [];
  for (const row of index.stories) {
    if (options?.stories) {
      const local = options.stories.find((story) => story.advId === row.advId && story.servers.includes(region));
      if (!local || !isStoryPickerStoryReleasedForServer(local, region, now)) continue;
    }
    out.push({
      id: String(row.advId),
      advId: row.advId,
      server: region,
      root: index.root.replace(/\/+$/, ""),
      manifest: row.manifest,
      titles: { ...row.titles },
      languages: [...row.languages],
      language: row.language,
      playbackMode: row.playbackMode,
      audio: row.audio,
      ...(row.size ? { size: { common: row.size.common, languages: { ...row.size.languages } } } : {}),
    });
  }
  return out;
}

/** Whether the static CDN story index lists this episode (used by already release-gated story pages for the player link). */
export async function hasSiteStory(advId: number, signal: AbortSignal): Promise<boolean> {
  if (!Number.isSafeInteger(advId) || advId <= 0 || signal.aborted) return false;
  try {
    const entries = await fetchStorySite(signal);
    return entries.some((entry) => entry.advId === advId);
  } catch {
    return false;
  }
}

/** What the page could load besides Cubism Core: missing optional scripts only take their part out of the story. */
export interface StoryRuntimes {
  motionSync: boolean;
  spine: boolean;
}

let optional: Promise<StoryRuntimes> | null = null;

/**
 * Live2D Cubism Core (required: without it a story does not load), then the optional MotionSync Core and Spine runtime
 * when the deployment names them (`assetConfig`). All are classic scripts defining globals, each its maker's software.
 */
export async function loadStoryRuntimes(): Promise<StoryRuntimes> {
  await loadCubismCore(assetConfig.cubismCore);
  optional ??= Promise.all([
    loadGlobalScript("Live2DCubismMotionSyncCore", assetConfig.motionSyncCore),
    loadGlobalScript("spine", assetConfig.spineRuntime),
  ]).then(([motionSync, spine]) => ({ motionSync, spine }));
  return optional;
}

/** Loads `url` once as a classic script; resolves to whether it defined `global` (false without a url or on failure). */
function loadGlobalScript(global: string, url: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (global in window) {
      resolve(true);
      return;
    }
    if (!url) {
      resolve(false);
      return;
    }
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.addEventListener("load", () => resolve(global in window));
    script.addEventListener("error", () => {
      script.remove();
      console.warn(`[story-player] ${global} could not be loaded from ${url}`);
      resolve(false);
    });
    document.head.append(script);
  });
}
