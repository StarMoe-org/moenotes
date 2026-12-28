import { assetConfig, isPoolResource } from "@/config/assets";

/**
 * Lightweight reader for story-pool metadata (`meta/pool-ready-<region>.json` and `meta/media-maps/...`).
 *
 * Story playback itself never assembles anything from this module — `StoryPlayer` / `loadStoryStore` from
 * ournotes-player 0.3 read the pool natively (media maps, MNPK packs, motion packs and streamed external videos).
 * Only the plain-text script reader (voice URLs and background images) and pool listing helpers read media maps here.
 */

export const POOL_READY_FORMAT = "moenotes.story-index-lite/1";
export const STORY_MEDIA_MAP_FORMAT = "moenotes.story-media-map/1";

const POOL_ASSET_PATH = /^assets\/[0-9a-f]{64}\.[a-z0-9]+(?:\.gz)?$/;
const STORY_LANGUAGES = new Set(["ja", "en", "zh-Hant", "zh-Hans", "ko"]);
const POOL_CACHE_MAX = 128;
const POOL_READY_TTL_MS = 30_000;

export interface PoolFileDescriptor {
  asset?: string;
  size?: number;
  stored?: number;
  parts?: Array<[string, string, number?, number?]>;
}

export interface StoryMediaMap {
  format: typeof STORY_MEDIA_MAP_FORMAT;
  advId: number;
  playbackMode: 0 | 1;
  audioIndex?: Record<string, string>;
  commonMediaFiles: Record<string, PoolFileDescriptor>;
  languageFilesByLang?: Partial<Record<string, Record<string, PoolFileDescriptor>>>;
  packs?: {
    version: 1;
    items: Array<{
      kind: string;
      path: string;
      size: number;
      sha256: string;
      provides?: string[];
      modelId?: string;
    }>;
  };
}

type JsonRecord = Record<string, unknown>;

export class StoryPoolSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoryPoolSecurityError";
  }
}

export class StoryPoolHttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`${url}: HTTP ${status}`);
    this.name = "StoryPoolHttpError";
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Public storyPoolCdn root normalized to end in exactly one `/` ("" when unset or invalid). */
export function normalizedStoryPoolCdn(override?: string): string {
  const raw = (override ?? assetConfig.storyPoolCdn ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw.endsWith("/") ? raw : `${raw}/`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.search || url.hash) {
      return "";
    }
    return url.href;
  } catch {
    return "";
  }
}

/** Whether a story pool is configured for this build. */
export function isStoryPoolEnabled(storyPoolCdn?: string): boolean {
  return Boolean(normalizedStoryPoolCdn(storyPoolCdn));
}

/** Fail-closed pool URL containment check (must stay inside the exact storyPoolCdn directory). */
export function assertStoryPoolUrl(url: string, storyPoolCdn: string): URL {
  const root = normalizedStoryPoolCdn(storyPoolCdn);
  if (!root || !isPoolResource(url)) {
    throw new StoryPoolSecurityError(`Refused non-pool resource URL: ${url}`);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new StoryPoolSecurityError(`Unparseable pool URL: ${url}`);
  }
  if (parsed.username || parsed.password || !parsed.href.startsWith(root)) {
    throw new StoryPoolSecurityError(`Resource URL escapes story pool root: ${url}`);
  }
  try {
    const decodedPath = decodeURIComponent(parsed.pathname);
    if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
      throw new StoryPoolSecurityError(`Resource URL contains traversal segments: ${url}`);
    }
  } catch (error) {
    if (error instanceof StoryPoolSecurityError) throw error;
    throw new StoryPoolSecurityError(`Resource URL has invalid path encoding: ${url}`);
  }
  return parsed;
}

export function poolUrl(relativePath: string, storyPoolCdn: string): string {
  const root = normalizedStoryPoolCdn(storyPoolCdn);
  if (!root) throw new StoryPoolSecurityError("storyPoolCdn is not configured");
  const url = new URL(relativePath, root).href;
  assertStoryPoolUrl(url, root);
  return url;
}

function isNonnegativeSafeInt(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isValidLogicalKey(key: string): boolean {
  if (!key || key.startsWith("/") || key.includes("\\") || key.includes("?") || key.includes("#") || key.includes("%")) {
    return false;
  }
  return key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function isValidDescriptor(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.size !== undefined && !isNonnegativeSafeInt(value.size)) return false;
  if (value.stored !== undefined && !isNonnegativeSafeInt(value.stored)) return false;
  if (typeof value.asset === "string") {
    return value.parts === undefined && POOL_ASSET_PATH.test(value.asset);
  }
  if (!Array.isArray(value.parts) || value.parts.length === 0) return false;
  return value.parts.every((part) => Array.isArray(part)
    && part.length >= 2 && part.length <= 4
    && typeof part[0] === "string" && part[0].length > 0
    && typeof part[1] === "string" && POOL_ASSET_PATH.test(part[1])
    && (part.length < 3 || part[2] === null || isNonnegativeSafeInt(part[2]))
    && (part.length < 4 || part[3] === null || isNonnegativeSafeInt(part[3])));
}

function isValidFilesMap(value: unknown): value is Record<string, PoolFileDescriptor> {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, descriptor]) => isValidLogicalKey(key) && isValidDescriptor(descriptor));
}

/** Structural validation of a media map for reader metadata (never used to assemble a player store). */
export function isValidStoryMediaMap(raw: unknown, expectedAdvId: number): raw is StoryMediaMap {
  if (!isRecord(raw) || raw.format !== STORY_MEDIA_MAP_FORMAT || raw.advId !== expectedAdvId) return false;
  if (!Number.isSafeInteger(expectedAdvId) || expectedAdvId <= 0) return false;
  if (raw.playbackMode !== 0 && raw.playbackMode !== 1) return false;
  if (!isValidFilesMap(raw.commonMediaFiles)) return false;
  if (raw.languageFilesByLang !== undefined) {
    if (!isRecord(raw.languageFilesByLang)) return false;
    for (const [lang, files] of Object.entries(raw.languageFilesByLang)) {
      if (!STORY_LANGUAGES.has(lang) || !isValidFilesMap(files)) return false;
    }
  }
  return true;
}

const MEDIA_MAP_CACHE_KEY = Symbol.for("moenotes.story.pool-metadata.media-map");
const POOL_READY_CACHE_KEY = Symbol.for("moenotes.story.pool-metadata.pool-ready");
const globalCaches = globalThis as typeof globalThis & {
  [MEDIA_MAP_CACHE_KEY]?: Map<string, Promise<StoryMediaMap>>;
  [POOL_READY_CACHE_KEY]?: Map<string, { expiresAt: number; promise: Promise<unknown[]> }>;
};
const mediaMapCache = globalCaches[MEDIA_MAP_CACHE_KEY] ??= new Map<string, Promise<StoryMediaMap>>();
const poolReadyCache = globalCaches[POOL_READY_CACHE_KEY] ??= new Map<string, { expiresAt: number; promise: Promise<unknown[]> }>();

export function resetStoryPoolMetadataCaches(): void {
  mediaMapCache.clear();
  poolReadyCache.clear();
}

function abortError(signal?: AbortSignal | null): unknown {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

/** Race a shared cache flight against one caller's signal without binding the flight to that signal (Strict Mode safe). */
export function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(abortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { cleanup(); resolve(value); },
      (error: unknown) => { cleanup(); reject(error); },
    );
  });
}

async function fetchJsonRecord(url: string, fetcher: typeof fetch): Promise<JsonRecord> {
  const response = await fetcher(url, {
    credentials: "omit",
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new StoryPoolHttpError(response.status, url);
  const doc: unknown = await response.json();
  if (!isRecord(doc)) throw new Error(`Pool JSON must be an object: ${url}`);
  return doc;
}

export function getStoryMediaMap(
  region: string,
  advId: number,
  storyPoolCdn: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<StoryMediaMap> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const url = poolUrl(`meta/media-maps/${region}/${advId}.json`, storyPoolCdn);
  const existing = mediaMapCache.get(url);
  if (existing) return raceWithSignal(existing, signal);
  const promise = fetchJsonRecord(url, fetcher).then((raw) => {
    if (!isValidStoryMediaMap(raw, advId)) {
      throw new StoryPoolSecurityError(`Refused invalid media map metadata: ${url}`);
    }
    return raw;
  }).catch((error: unknown) => {
    if (mediaMapCache.get(url) === promise) mediaMapCache.delete(url);
    throw error;
  });
  mediaMapCache.delete(url);
  mediaMapCache.set(url, promise);
  while (mediaMapCache.size > POOL_CACHE_MAX) {
    const oldest = mediaMapCache.keys().next().value;
    if (oldest === undefined) break;
    mediaMapCache.delete(oldest);
  }
  return raceWithSignal(promise, signal);
}

/** Raw rows of `meta/pool-ready-<region>.json`, cached briefly and shared across Strict Mode mounts. */
export function getStoryPoolReadyRows(
  region: string,
  storyPoolCdn: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown[]> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const url = poolUrl(`meta/pool-ready-${region}.json`, storyPoolCdn);
  const now = Date.now();
  const cached = poolReadyCache.get(url);
  if (cached && cached.expiresAt > now) return raceWithSignal(cached.promise, signal);
  const promise = fetchJsonRecord(url, fetcher).then((doc) => {
    if (doc.format !== POOL_READY_FORMAT || !Array.isArray(doc.stories)) {
      throw new Error(`Invalid pool-ready document for ${region}`);
    }
    return doc.stories as unknown[];
  }).catch((error: unknown) => {
    if (poolReadyCache.get(url)?.promise === promise) poolReadyCache.delete(url);
    throw error;
  });
  poolReadyCache.set(url, { expiresAt: now + POOL_READY_TTL_MS, promise });
  return raceWithSignal(promise, signal);
}
