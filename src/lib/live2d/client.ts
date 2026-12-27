import type { AssetStore } from "ournotes-player/live2d";
import { assetConfig } from "@/config/assets";
import type { GameServer } from "@/config/servers";
import { createPlayerFileFetch, sharedPlayerFileCacheScope } from "@/lib/cache/player-files";
import { createChartPackFetchForModel } from "@/lib/music/chart-pack-client";
import {
  getLive2DModelManifestUrl,
  getLive2DModelsIndexUrl,
  parseLive2DModel,
  type Live2DModel,
  type Live2DModelEntry,
} from "@/lib/live2d/models";

/** Network side of the Live2D viewer: direct static CDN index/manifests, model files and Live2D Cubism Core. */

/** A model's files come from the browser's shared player file cache once downloaded (memory + IndexedDB, cross-site CAS). */
const modelFileFetch = createPlayerFileFetch("live2d", { cacheScope: sharedPlayerFileCacheScope });

/** Bounded LRU of fully assembled model stores (pure CPU data, safe across ModelPlayer WebGL contexts). */
const MODEL_STORE_CACHE_MAX = 2;
const MODEL_STORE_TTL_MS = 5 * 60_000;
const modelStoreCache = new Map<string, { expiresAt: number; store: AssetStore }>();
const modelStoreFlights = new Map<string, Promise<AssetStore>>();
const MODEL_ID = /^[a-z0-9_]+$/;

/** Browser-native fetch looked up per call so test spies work without caching a Strict Mode-aborted promise. */
const directFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export interface FetchLive2DModelsOptions {
  /** Base costume model ids blocked by regional MasterData (computed on the server at build/SSR time). */
  blockedModelIds?: readonly string[] | undefined;
  metadataFetch?: typeof fetch | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanSite(site: string): string {
  return site.trim().replace(/\/+$/, "");
}

/** Apply a blocked base-id list to a model id and its variants (`_glasses`, `_low`, …). */
export function isLive2DModelAllowed(modelId: string, blockedModelIds: readonly string[] = []): boolean {
  return !blockedModelIds.some((blocked) => modelId === blocked || modelId.startsWith(`${blocked}_`));
}

async function fetchLive2DIndexEntries(
  site: string,
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<Live2DModelEntry[]> {
  const url = getLive2DModelsIndexUrl(cleanSite(site));
  const response = await fetcher(url, {
    signal,
    credentials: "omit",
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`Live2D model index: HTTP ${response.status}`);
  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.models)) return [];
  const entries: Live2DModelEntry[] = [];
  for (const candidate of payload.models) {
    if (!isRecord(candidate) || typeof candidate.id !== "string" || !MODEL_ID.test(candidate.id)) continue;
    if (candidate.manifest !== undefined && candidate.manifest !== `models/${candidate.id}.json`) continue;
    const group = typeof candidate.group === "string" && /^[a-zA-Z0-9_-]+$/.test(candidate.group) ? candidate.group : undefined;
    const character = typeof candidate.character === "number" && Number.isSafeInteger(candidate.character) && candidate.character > 0
      ? candidate.character
      : undefined;
    const bytes = typeof candidate.bytes === "number" && Number.isFinite(candidate.bytes) && candidate.bytes >= 0
      ? candidate.bytes
      : undefined;
    entries.push({
      id: candidate.id,
      manifest: `models/${candidate.id}.json`,
      ...(group ? { group } : {}),
      ...(character ? { character } : {}),
      ...(bytes !== undefined ? { bytes } : {}),
    });
  }
  return entries;
}

/**
 * Browser-direct model list from `${assetConfig.chartSite}/models.json` (and story-site index when no static
 * releaseRoot is configured). Equippable unreleased costumes are filtered purely on the client by `blockedModelIds`.
 * Nothing is cached across callers, so a Strict Mode abort of mount 1 can never reject mount 2's request.
 */
export async function fetchLive2DModels(
  signal: AbortSignal,
  server: GameServer,
  options: FetchLive2DModelsOptions = {},
): Promise<Live2DModel[]> {
  const fetcher = options.metadataFetch ?? directFetch;
  const blocked = options.blockedModelIds ?? [];
  const chartSite = cleanSite(assetConfig.chartSite);
  const chartEntries = await fetchLive2DIndexEntries(chartSite, fetcher, signal);
  if (signal.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");

  let models: Live2DModel[];
  if (assetConfig.releaseRoot) {
    models = chartEntries.map((entry) => parseLive2DModel(entry, chartSite));
  } else {
    const storySite = cleanSite(assetConfig.storySiteJp && server === "jp" ? assetConfig.storySiteJp : assetConfig.storySite);
    const storyEntries = storySite && storySite !== chartSite
      ? await fetchLive2DIndexEntries(storySite, fetcher, signal).catch(() => [] as Live2DModelEntry[])
      : [];
    if (signal.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    const onStorySite = new Set(storyEntries.map((entry) => entry.id));
    const seen = new Set<string>();
    models = [];
    for (const entry of chartEntries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      models.push(parseLive2DModel(entry, onStorySite.has(entry.id) ? storySite : chartSite));
    }
    for (const entry of storyEntries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      models.push(parseLive2DModel(entry, storySite));
    }
  }

  return models.filter((model) => isLive2DModelAllowed(model.id, blocked));
}

function allowedLive2DSiteRoots(): string[] {
  return [...new Set([assetConfig.chartSite, assetConfig.storySite, assetConfig.storySiteJp]
    .filter((site): site is string => Boolean(site))
    .map((site) => `${cleanSite(site)}/`))];
}

/**
 * CDN root for one model's content-addressed files: `models/<id>.json` sits one directory below the site root where
 * `assets/<sha256>` lives, and must stay inside one of the configured static Live2D sites.
 */
export function getLive2DModelAssetBase(manifestUrl: string, pageUrl?: string): string {
  const fallbackPage = pageUrl ?? (typeof window === "undefined" ? undefined : window.location.href);
  const manifest = fallbackPage ? new URL(manifestUrl, fallbackPage) : new URL(manifestUrl);
  if ((manifest.protocol !== "https:" && manifest.protocol !== "http:")
    || manifest.username || manifest.password || manifest.search || manifest.hash) {
    throw new Error("Live2D model manifest must be a plain HTTP(S) CDN URL without credentials, query, or fragment");
  }
  const root = new URL("../", manifest).href;
  if (!allowedLive2DSiteRoots().includes(root)) {
    throw new Error("Live2D model manifest is outside the configured CDN sites");
  }
  const relative = manifest.href.slice(root.length);
  if (!/^models\/[a-z0-9_]+\.json$/.test(relative)) {
    throw new Error("Live2D model manifest is not a direct CDN models/<id>.json URL");
  }
  return root;
}

/** Cached fetch used by `ModelPlayer` for on-demand motion packs (`ensureMotion`), resolving under the CDN root. */
export function getLive2DModelMotionFetch(): typeof fetch {
  return modelFileFetch;
}

/** Clears the in-memory assembled-model LRU and in-flight references (for tests or explicit cache clears). */
export function clearLive2DModelAssetCache(): void {
  modelStoreCache.clear();
  modelStoreFlights.clear();
}

function touchModelStoreCache(manifestUrl: string, entry: { expiresAt: number; store: AssetStore }): void {
  modelStoreCache.delete(manifestUrl);
  modelStoreCache.set(manifestUrl, entry);
  while (modelStoreCache.size > MODEL_STORE_CACHE_MAX) {
    const oldest = modelStoreCache.keys().next().value;
    if (oldest === undefined) break;
    modelStoreCache.delete(oldest);
  }
}

function raceWithCallerSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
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

/**
 * One model's files (its manifest and every asset it lists), with byte progress.
 * Recently loaded `AssetStore` instances and in-flight loads are shared in a small bounded LRU across stage remounts
 * and Strict Mode double-mounts: switching back to a model needs zero network and zero pack/IDB reads. A caller's
 * abort rejects only that caller; the shared load still completes and warms the cache.
 */
export async function loadLive2DModelAssets(manifestUrl: string, signal: AbortSignal, onProgress: (loaded: number, total: number) => void): Promise<AssetStore> {
  const key = new URL(manifestUrl, typeof window === "undefined" ? undefined : window.location.href).href;
  if (signal.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");

  const cached = modelStoreCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    touchModelStoreCache(key, cached);
    const total = 0;
    onProgress(total, total);
    return cached.store;
  }
  if (cached) modelStoreCache.delete(key);

  let flight = modelStoreFlights.get(key);
  if (!flight) {
    const internal = new AbortController();
    flight = (async () => {
      const { AssetStore } = await import("ournotes-player/live2d");
      const base = getLive2DModelAssetBase(key);
      const packSession = await createChartPackFetchForModel(key, modelFileFetch, { signal: internal.signal });
      try {
        return await AssetStore.fromManifest(key, { signal: internal.signal, onProgress, fetch: packSession.fetch, base });
      } finally {
        packSession.dispose();
      }
    })().then((store) => {
      touchModelStoreCache(key, { expiresAt: Date.now() + MODEL_STORE_TTL_MS, store });
      return store;
    }).catch((error: unknown) => {
      modelStoreCache.delete(key);
      throw error;
    }).finally(() => {
      if (modelStoreFlights.get(key) === flight) modelStoreFlights.delete(key);
    });
    modelStoreFlights.set(key, flight);
  }

  const store = await raceWithCallerSignal(flight, signal);
  // A cache hit from a completed concurrent flight should still advance a fresh stage's progress bar to completion.
  onProgress(1, 1);
  return store;
}

let core: Promise<void> | null = null;

/**
 * Live2D Cubism Core for Web (`live2dcubismcore.min.js`), which defines the global the player uses. It is Live2D's own
 * software under its own license, loaded once from `url` as a classic script; a failed load can be tried again.
 */
export function loadCubismCore(url: string): Promise<void> {
  core ??= new Promise<void>((resolve, reject) => {
    if ("Live2DCubismCore" in window) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.addEventListener("load", () => ("Live2DCubismCore" in window ? resolve() : reject(new Error(`${url} did not define Live2DCubismCore`))));
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error(`Live2D Cubism Core could not be loaded from ${url}`));
    });
    document.head.append(script);
  }).catch((error: unknown) => {
    core = null;
    throw error;
  });
  return core;
}
