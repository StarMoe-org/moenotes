import { assetConfig, isPoolResource } from "@/config/assets";
import {
  isStoryPickerStoryReleasedForServer,
  STORY_LANGUAGES,
  type StoryPickerStory,
  type StorySiteEntry,
  type StorySiteRegion,
} from "@/lib/story/player-data";
import {
  STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO,
  storyPlayerFetch,
} from "@/lib/story/player-client";
import {
  fetchPoolDescriptorJson,
  resolveDirectAssemblyStorySource,
  StoryAssemblyUnavailableError,
} from "@/lib/story/assembly/client";
import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { createPlayerFileFetch, sharedPlayerFileCacheScope } from "@/lib/cache/player-files";
import {
  canonicalByteUnitKey,
  planInitialStoryBytes,
  type StoryLoadProgress,
} from "./load-progress";
import { DEFAULT_ADV_FIELD_MAP, parseAdvFieldMap } from "@/lib/story/assembly/field-map";
import { createStoryPackFetch, isValidStoryMediaMapPacks } from "@/lib/story/assembly/pack";
import type {
  AdvFieldMap,
  PoolFileDescriptor,
  StoryMediaMap,
  StoryScriptTableName,
} from "@/lib/story/assembly/types";

/**
 * Direct-browser story pool loading (zero backend proxy calls).
 *
 * Metadata comes from `${storyPoolCdn}meta/`; blobs/models come from `${storyPoolCdn}assets/` and `models/`
 * (IndexedDB-backed via storyPlayerFetch); Stage 2 script tables come from the immutable static release root.
 * Content-addressed blobs and models are cached in IndexedDB by storyPlayerFetch; metadata is deduplicated in
 * memory (in-flight Promise coalescing plus bounded session/TTL caches) and by the browser HTTP cache.
 */

export const POOL_READY_FORMAT = "moenotes.story-index-lite/1";
export const STORY_MEDIA_MAP_FORMAT = "moenotes.story-media-map/1";

const POOL_ASSET_PATH = /^assets\/[0-9a-f]{64}\.[a-z0-9]+(?:\.gz)?$/;
const POOL_VIDEO_ASSET = /^assets\/[0-9a-f]{64}\.(?:webm|mp4)$/;
const POOL_MODEL_PATH = /^models\/[a-z0-9_]+\.json$/;
const POOL_MODEL_ID = /^[a-z0-9_]+$/;
const POOL_REGION_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const STORY_LANGUAGES_SET: ReadonlySet<string> = new Set(STORY_LANGUAGES);

const POOL_READY_TTL_MS = 30_000;
const POOL_CACHE_MAX = 128;

const defaultNetworkFetch: typeof fetch = globalThis.fetch.bind(globalThis);

type JsonRecord = Record<string, unknown>;

interface CacheSlot<T> {
  expiresAt: number;
  promise: Promise<T>;
}

interface DirectPoolMetadataCaches {
  poolReadyCache: Map<string, CacheSlot<unknown[]>>;
  mediaMapCache: Map<string, Promise<StoryMediaMap>>;
  advFieldMapCache: Map<string, Promise<AdvFieldMap>>;
}
const metadataCacheKey = Symbol.for("moenotes.story.direct-pool-metadata");
const cacheGlobal = globalThis as typeof globalThis & { [metadataCacheKey]?: DirectPoolMetadataCaches };
const metadataCaches = cacheGlobal[metadataCacheKey] ??= {
  poolReadyCache: new Map<string, CacheSlot<unknown[]>>(),
  mediaMapCache: new Map<string, Promise<StoryMediaMap>>(),
  advFieldMapCache: new Map<string, Promise<AdvFieldMap>>(),
};
const { poolReadyCache, mediaMapCache, advFieldMapCache } = metadataCaches;

/** Clear session metadata caches between tests or after explicit pool refreshes. */
export function resetDirectStoryPoolCaches(): void {
  poolReadyCache.clear();
  mediaMapCache.clear();
  advFieldMapCache.clear();
}

export class DirectPoolSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DirectPoolSecurityError";
  }
}

export class DirectPoolHttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`${url}: HTTP ${status}`);
    this.name = "DirectPoolHttpError";
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Public storyPoolCdn root normalized to end in exactly one `/` ("" when unset/invalid). */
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

/** Direct static story pool loading is active whenever `storyPoolCdn` is configured. */
export function isDirectStoryPoolEnabled(storyPoolCdn?: string): boolean {
  return Boolean(normalizedStoryPoolCdn(storyPoolCdn));
}

/**
 * Fail-closed pool URL check: must pass isPoolResource AND stay under the exact storyPoolCdn directory.
 * Also rejects credentials and path segments that could escape after decoding.
 */
export function assertStoryPoolUrl(url: string, storyPoolCdn: string): URL {
  const root = normalizedStoryPoolCdn(storyPoolCdn);
  if (!root || !isPoolResource(url)) {
    throw new DirectPoolSecurityError(`Refused non-pool resource URL: ${url}`);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new DirectPoolSecurityError(`Unparseable pool URL: ${url}`);
  }
  if (parsed.username || parsed.password || !parsed.href.startsWith(root)) {
    throw new DirectPoolSecurityError(`Resource URL escapes story pool root: ${url}`);
  }
  try {
    const decodedPath = decodeURIComponent(parsed.pathname);
    if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
      throw new DirectPoolSecurityError(`Resource URL contains traversal segments: ${url}`);
    }
  } catch (error) {
    if (error instanceof DirectPoolSecurityError) throw error;
    throw new DirectPoolSecurityError(`Resource URL has invalid path encoding: ${url}`);
  }
  return parsed;
}

export function poolUrl(relativePath: string, storyPoolCdn: string): string {
  const root = normalizedStoryPoolCdn(storyPoolCdn);
  if (!root) throw new DirectPoolSecurityError("storyPoolCdn is not configured");
  const url = new URL(relativePath, root).href;
  assertStoryPoolUrl(url, root);
  return url;
}

function isValidLogicalKey(key: string): boolean {
  if (!key || key.startsWith("/") || key.includes("\\") || key.includes("?") || key.includes("#") || key.includes("%")) {
    return false;
  }
  return key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function isNonnegativeSafeInt(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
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

function isValidFilesMap(value: unknown): value is JsonRecord {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, descriptor]) => isValidLogicalKey(key) && isValidDescriptor(descriptor));
}

/** Strict fail-closed Stage 2 media map validator before browser assembly. */
export function isValidDirectMediaMap(raw: unknown, expectedAdvId: number): raw is StoryMediaMap {
  if (!isRecord(raw) || raw.format !== STORY_MEDIA_MAP_FORMAT || raw.advId !== expectedAdvId) return false;
  if (!Number.isSafeInteger(expectedAdvId) || expectedAdvId <= 0) return false;
  if (raw.playbackMode !== 0 && raw.playbackMode !== 1) return false;
  if (typeof raw.asset !== "string" || !raw.asset || raw.asset.includes("\\")) return false;
  if (raw.asset.split("/").some((segment) => !segment || segment === "." || segment === "..")) return false;
  if (!isRecord(raw.master) || raw.master._playbackMode !== raw.playbackMode || typeof raw.master._titleTextId !== "string") {
    return false;
  }
  if (!Array.isArray(raw.resources) || !isRecord(raw.models)) return false;
  for (const [modelId, modelPath] of Object.entries(raw.models)) {
    if (!POOL_MODEL_ID.test(modelId) || typeof modelPath !== "string" || !POOL_MODEL_PATH.test(modelPath)) return false;
  }
  if (!isValidFilesMap(raw.commonMediaFiles) || !isRecord(raw.stages)) return false;
  for (const descriptor of Object.values(raw.stages)) {
    if (!isValidDescriptor(descriptor)) return false;
  }
  const templates = raw.baseTemplates;
  if (!isRecord(templates) || !isValidDescriptor(templates.sceneBase) || !isValidDescriptor(templates.uiBase)) {
    return false;
  }
  if (!isRecord(templates.fontsByLang) || !Object.values(templates.fontsByLang).every(isValidDescriptor)) return false;
  if (raw.packs !== undefined && !isValidStoryMediaMapPacks(raw.packs)) return false;
  if (raw.episodeFile !== undefined && !isValidDescriptor(raw.episodeFile)) return false;
  if (raw.languageFilesByLang !== undefined) {
    if (!isRecord(raw.languageFilesByLang)) return false;
    for (const [lang, files] of Object.entries(raw.languageFilesByLang)) {
      if (!STORY_LANGUAGES_SET.has(lang) || !isValidFilesMap(files)) return false;
    }
  }
  if (raw.playbackMode === 1) {
    const overlay = raw.overlay;
    if (!isRecord(overlay) || typeof overlay.hostKind !== "string" || !overlay.hostKind) return false;
    if (overlay.hostDoc !== undefined && !isValidDescriptor(overlay.hostDoc)) return false;
    if (!isValidFilesMap(overlay.simpleUiByLang) || Object.keys(overlay.simpleUiByLang).length === 0) return false;
    if (!isValidFilesMap(overlay.simpleFontsByLang) || Object.keys(overlay.simpleFontsByLang).length === 0) return false;
  }
  return true;
}

/**
 * P-B external video projection for direct pool playback: moves .webm and .mp4 pool blobs out of preloaded
 * files into manifest.externalFiles pinned under storyPoolCdn so the player streams them with native HTTP Range.
 */
export function applyDirectExternalVideoProtocol(
  manifest: JsonRecord,
  storyPoolCdn: string,
  enabled: boolean = STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO,
): JsonRecord {
  const root = normalizedStoryPoolCdn(storyPoolCdn);
  const files = isRecord(manifest.files) ? { ...manifest.files } : manifest.files;
  const languages = isRecord(manifest.languages)
    ? Object.fromEntries(Object.entries(manifest.languages).map(([lang, group]) => [
      lang,
      isRecord(group) && isRecord(group.files) ? { ...group, files: { ...group.files } } : group,
    ]))
    : manifest.languages;
  const out: JsonRecord = {
    ...manifest,
    ...(isRecord(files) ? { files } : {}),
    ...(isRecord(languages) ? { languages } : {}),
  };
  delete out.externalFiles;
  if (!enabled || !root || !isRecord(files)) return out;

  const externalFiles: Record<string, string> = {};
  const moveMap = (map: JsonRecord) => {
    for (const [logicalPath, descriptor] of Object.entries(map)) {
      if (!/\.(?:webm|mp4)$/i.test(logicalPath) || !isRecord(descriptor)) continue;
      if (typeof descriptor.asset !== "string" || !POOL_VIDEO_ASSET.test(descriptor.asset)) continue;
      const absolute = poolUrl(descriptor.asset, root);
      if (!isPoolResource(absolute)) throw new DirectPoolSecurityError(`Video outside pool: ${absolute}`);
      externalFiles[logicalPath] = absolute;
      delete map[logicalPath];
    }
  };
  moveMap(files);
  if (isRecord(languages)) {
    for (const group of Object.values(languages)) {
      if (isRecord(group) && isRecord(group.files)) moveMap(group.files);
    }
  }
  if (Object.keys(externalFiles).length > 0) out.externalFiles = externalFiles;
  return out;
}

async function fetchJsonRecord(
  url: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<JsonRecord> {
  const response = await fetcher(url, {
    signal: signal ?? null,
    credentials: "omit",
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new DirectPoolHttpError(response.status, url);
  const doc: unknown = await response.json();
  if (!isRecord(doc)) throw new Error(`Pool JSON must be an object: ${url}`);
  return doc;
}

function putBounded<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  while (map.size >= POOL_CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, value);
}

function abortError(signal?: AbortSignal | null): unknown {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

/** Race a shared cache flight against one caller's signal without binding the flight itself to that signal. */
function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal | null): Promise<T> {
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

function getPoolReadyRows(
  region: string,
  storyPoolCdn: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown[]> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const url = poolUrl(`meta/pool-ready-${region}.json`, storyPoolCdn);
  const clock = Date.now();
  const cached = poolReadyCache.get(url);
  if (cached && cached.expiresAt > clock) return raceWithSignal(cached.promise, signal);

  // Shared flight intentionally has no caller signal: Strict Mode mount 1 aborting must not poison mount 2's cache hit.
  const promise = fetchJsonRecord(url, fetcher).then((doc) => {
    if (doc.format !== POOL_READY_FORMAT || !Array.isArray(doc.stories)) {
      throw new Error(`Invalid pool-ready document for ${region}`);
    }
    return doc.stories as unknown[];
  }).catch((error: unknown) => {
    if (poolReadyCache.get(url)?.promise === promise) poolReadyCache.delete(url);
    throw error;
  });
  poolReadyCache.set(url, { expiresAt: clock + POOL_READY_TTL_MS, promise });
  return raceWithSignal(promise, signal);
}

export function getMediaMap(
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
    if (!isValidDirectMediaMap(raw, advId)) {
      throw new DirectPoolSecurityError(`Refused invalid or non-pool media map: ${url}`);
    }
    return raw;
  }).catch((error: unknown) => {
    if (mediaMapCache.get(url) === promise) mediaMapCache.delete(url);
    throw error;
  });
  putBounded(mediaMapCache, url, promise);
  return raceWithSignal(promise, signal);
}

function getAdvFieldMap(
  storyPoolCdn: string,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<AdvFieldMap> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const url = poolUrl("meta/adv-field-map.json", storyPoolCdn);
  const existing = advFieldMapCache.get(url);
  if (existing) return raceWithSignal(existing, signal);
  const promise = fetchJsonRecord(url, fetcher).then((raw) => {
    try {
      return parseAdvFieldMap(raw);
    } catch {
      return DEFAULT_ADV_FIELD_MAP;
    }
  }).catch((error: unknown) => {
    // adv-field-map is optional for playback when the bundled mirror matches C#; 404 falls back once per session.
    if (error instanceof DirectPoolHttpError && error.status === 404) return DEFAULT_ADV_FIELD_MAP;
    if (advFieldMapCache.get(url) === promise) advFieldMapCache.delete(url);
    throw error;
  });
  advFieldMapCache.set(url, promise);
  return raceWithSignal(promise, signal);
}

function buildPoolIndexEntry(entry: JsonRecord, region: StorySiteRegion, storyPoolCdn: string): StorySiteEntry | null {
  const advId = entry.advId;
  if (typeof advId !== "number" || !Number.isSafeInteger(advId) || advId <= 0) return null;
  const filtered = Array.isArray(entry.languages)
    ? [...new Set(entry.languages.filter((lang): lang is typeof STORY_LANGUAGES[number] =>
      typeof lang === "string" && STORY_LANGUAGES_SET.has(lang)))]
    : [];
  const languages: string[] = filtered.length > 0 ? filtered : [...STORY_LANGUAGES];
  const language = typeof entry.language === "string" && languages.includes(entry.language)
    ? entry.language
    : languages[0]!;

  const titles: Record<string, string> = {};
  if (isRecord(entry.titles)) {
    for (const lang of STORY_LANGUAGES) {
      const title = entry.titles[lang];
      if (typeof title === "string" && title.trim()) titles[lang] = title;
    }
  }
  if (typeof entry.title === "string" && entry.title.trim() && !Object.values(titles).includes(entry.title)) {
    titles[language] = entry.title;
  }

  let size: StorySiteEntry["size"];
  if (isRecord(entry.size) && typeof entry.size.common === "number" && entry.size.common >= 0) {
    const langSizes: Record<string, number> = {};
    if (isRecord(entry.size.languages)) {
      for (const [key, value] of Object.entries(entry.size.languages)) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) langSizes[key] = value;
      }
    }
    size = { common: entry.size.common, languages: langSizes };
  }

  return {
    id: String(advId),
    advId,
    server: region,
    root: storyPoolCdn.replace(/\/+$/, ""),
    manifest: `meta/media-maps/${region}/${advId}.json`,
    titles,
    languages,
    language,
    playbackMode: entry.playbackMode === 1 ? 1 : 0,
    audio: entry.audio !== false,
    ...(size ? { size } : {}),
  };
}

export interface DirectPoolIndexOptions {
  storyPoolCdn?: string;
  metadataFetch?: typeof fetch;
  signal?: AbortSignal;
  /** Optional local MasterData picker stories; rows not released per isStoryReleasedForServer are omitted. */
  stories?: readonly StoryPickerStory[];
  now?: number;
}

/** Direct browser pool index from `meta/pool-ready-<region>.json` (no same-origin proxy requests). */
export async function fetchDirectPoolRegionIndex(
  region: StorySiteRegion,
  options: DirectPoolIndexOptions = {},
): Promise<StorySiteEntry[]> {
  if (region !== "tw" && region !== "jp") return [];
  const storyPoolCdn = normalizedStoryPoolCdn(options.storyPoolCdn);
  if (!storyPoolCdn) throw new DirectPoolSecurityError("storyPoolCdn is required for direct pool index");
  const rows = await getPoolReadyRows(region, storyPoolCdn, options.metadataFetch ?? defaultNetworkFetch, options.signal);

  const now = options.now ?? Date.now();
  const localStories = options.stories?.filter((story) => story.servers.includes(region));
  const out: StorySiteEntry[] = [];
  const seen = new Set<number>();
  for (const raw of rows) {
    if (!isRecord(raw) || typeof raw.advId !== "number" || seen.has(raw.advId)) continue;
    if (localStories) {
      const local = localStories.find((candidate) => candidate.advId === raw.advId);
      if (!local || !isStoryPickerStoryReleasedForServer(local, region, now)) continue;
    }
    const entry = buildPoolIndexEntry(raw, region, storyPoolCdn);
    if (!entry) continue;
    seen.add(entry.advId);
    out.push(entry);
  }
  return out;
}

export interface DirectStorySession {
  src: string;
  fetch: typeof fetch;
  manifest: JsonRecord;
  mode: "stage2";
  dispose(): void;
}

export interface ResolveDirectStoryOptions {
  advId: number;
  region: StorySiteRegion | string;
  storyPoolCdn?: string;
  releaseRoot?: string;
  signal?: AbortSignal;
  /** Pool blob/model fetcher (defaults to IndexedDB-backed storyPlayerFetch). */
  baseFetch?: typeof fetch;
  /** Metadata JSON fetcher (media-map, adv-field-map). */
  metadataFetch?: typeof fetch;
  /** Static release script table fetcher (defaults to metadataFetch / baseFetch / native fetch). */
  tableFetch?: typeof fetch;
  /** Player asset/model fetcher used inside the assembly fetch wrapper. */
  playerFetch?: typeof fetch;
  advFieldMap?: AdvFieldMap;
  scriptTableUrls?: Partial<Record<StoryScriptTableName, string>>;
  externalVideo?: boolean;
  useWorker?: boolean;
  workerFactory?: () => Worker;
  /** Initial player language (used to pre-size the disjoint pack + loose byte plan). */
  language?: string;
  /** Unified byte tracker across pack downloads, loose fetches and player initialization. */
  progressTracker?: StoryLoadProgress;
  /** Legacy pack-stage byte progress callback (ignored when `progressTracker` is supplied). */
  onProgress?: (loaded: number, total: number) => void;
}

async function resolveFrozenEpisodeDocument(
  storyPoolCdn: string,
  mediaMap: StoryMediaMap,
  poolRequest: typeof fetch,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | undefined> {
  // Self-contained Stage 2 path: only consume the frozen episode descriptor carried by the media map
  // (`backfill-episode-files` populates it). Never read Stage 1 `meta/manifests/` or fall back to a thin manifest.
  const descriptor = mediaMap.episodeFile;
  if (!descriptor) return undefined;
  try {
    const doc = await fetchPoolDescriptorJson(descriptor, storyPoolCdn, poolRequest, signal);
    if (!Array.isArray(doc.commands) || !isRecord(doc.text) || !isRecord(doc.master)) return undefined;
    return doc;
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

/**
 * Resolve a story directly via Stage 2 assembly (media map + adv-field-map + static release Story TextAsset tables)
 * with ZERO backend proxy requests. Fail-closed: missing releaseRoot, missing/invalid media maps, and pool containment
 * violations all throw without any fallback to meta/manifests/ or a backend proxy. When the media map carries the
 * frozen `episodeFile` descriptor, its `episode.json` is reused verbatim (consistent with subsetted fonts) and live
 * release script tables are not fetched; otherwise Stage 2 assembles the episode from releaseRoot tables.
 */
export async function resolveDirectStorySource(options: ResolveDirectStoryOptions): Promise<DirectStorySession> {
  const { advId, signal } = options;
  if (typeof advId !== "number" || !Number.isSafeInteger(advId) || advId <= 0) {
    throw new DirectPoolSecurityError(`Invalid story advId: ${String(advId)}`);
  }
  const region = options.region;
  if (typeof region !== "string" || !POOL_REGION_RE.test(region)) {
    throw new DirectPoolSecurityError(`Invalid pool region: ${String(region)}`);
  }
  const storyPoolCdn = normalizedStoryPoolCdn(options.storyPoolCdn);
  if (!storyPoolCdn) throw new DirectPoolSecurityError("storyPoolCdn is required for direct story loading");
  const releaseRoot = (options.releaseRoot ?? assetConfig.releaseRoot ?? "").trim().replace(/\/+$/, "");
  if (!releaseRoot) {
    throw new StoryAssemblyUnavailableError("Static releaseRoot is required for direct Stage 2 story assembly");
  }

  const metadataRequest = options.metadataFetch ?? options.baseFetch ?? defaultNetworkFetch;
  const tracker = options.progressTracker;
  const defaultPlayerRequest = tracker
    ? createPlayerFileFetch("story", {
        network: tracker.wrapNetworkFetch(getNativeFetch()),
        cacheScope: sharedPlayerFileCacheScope,
      })
    : storyPlayerFetch;
  const playerRequest = options.playerFetch ?? options.baseFetch ?? defaultPlayerRequest;
  const externalVideo = options.externalVideo ?? STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO;
  const mediaMap = await getMediaMap(region, advId, storyPoolCdn, metadataRequest, signal);
  const advFieldMap = options.advFieldMap
    ? options.advFieldMap
    : await getAdvFieldMap(storyPoolCdn, metadataRequest, signal);

  const hasPacks = Boolean(mediaMap.packs?.items.length);
  const packSizes = new Map<string, number>();
  for (const item of mediaMap.packs?.items ?? []) {
    if (typeof item.size === "number" && Number.isSafeInteger(item.size) && item.size > 0) {
      packSizes.set(item.path, item.size);
    }
  }
  const packTotalBytes = [...packSizes.values()].reduce((sum, size) => sum + size, 0);
  const packLoadedByPath = new Map<string, number>();
  const packPathByUrl = new Map<string, string>();
  for (const path of packSizes.keys()) {
    packPathByUrl.set(new URL(path, storyPoolCdn).href, path);
  }
  let lastReportedLoaded = 0;
  const reportLegacyPackProgress = () => {
    if (tracker || !options.onProgress || signal?.aborted) return;
    if (packTotalBytes > 0) {
      let sum = 0;
      for (const [path, size] of packSizes) sum += Math.min(size, packLoadedByPath.get(path) ?? 0);
      const monotonic = Math.max(lastReportedLoaded, Math.min(packTotalBytes, sum));
      lastReportedLoaded = monotonic;
      options.onProgress(monotonic, packTotalBytes);
    }
  };
  if (packTotalBytes > 0 && !tracker) reportLegacyPackProgress();

  const packFetch = hasPacks
    ? createStoryPackFetch({
        storyPoolCdn,
        mediaMap,
        fallback: playerRequest,
        fetchManifestLoose: true,
        ...(options.metadataFetch || options.baseFetch
          ? { networkFetch: options.metadataFetch ?? options.baseFetch! }
          : {}),
        ...(tracker || options.onProgress
          ? {
              onPackProgress: (packUrl: string, loadedBytes: number, expectedSize: number) => {
                if (tracker) {
                  tracker.updatePackProgress(packUrl, loadedBytes, expectedSize);
                  return;
                }
                const path = packPathByUrl.get(packUrl) ?? packUrl;
                const size = packSizes.get(path);
                packLoadedByPath.set(path, size ? Math.min(size, loadedBytes) : loadedBytes);
                reportLegacyPackProgress();
              },
            }
          : {}),
      })
    : null;
  // No eager full-pack warmup: StoryPlayer requests drive only the packs this story/language actually needs,
  // so background downloads never outlive the loading bar or fetch unneeded languages' blobs.

  const rawPoolFetch = packFetch ?? playerRequest;
  const poolFetch = tracker ? tracker.wrapPlayerFetch(rawPoolFetch) : rawPoolFetch;

  try {
    const frozenEpisode = await resolveFrozenEpisodeDocument(storyPoolCdn, mediaMap, poolFetch, signal);
    const session = await resolveDirectAssemblyStorySource({
      advId,
      server: region,
      mediaMap,
      assetBase: storyPoolCdn,
      releaseRoot,
      advFieldMap,
      ...(signal ? { signal } : {}),
      baseFetch: poolFetch,
      playerFetch: poolFetch,
      ...(frozenEpisode ? { episodeDocument: frozenEpisode } : {}),
      tableFetch: options.tableFetch ?? options.metadataFetch ?? options.baseFetch ?? defaultNetworkFetch,
      ...(options.scriptTableUrls ? { scriptTableUrls: options.scriptTableUrls } : {}),
      externalVideo,
      ...(options.useWorker !== undefined ? { useWorker: options.useWorker } : {}),
      ...(options.workerFactory ? { workerFactory: options.workerFactory } : {}),
    });

    if (tracker) {
      const rootPathname = new URL(storyPoolCdn).pathname;
      const virtualSrc = canonicalByteUnitKey(session.src);
      tracker.setVirtualChecker((url) => {
        const key = canonicalByteUnitKey(url);
        if (key === virtualSrc) return true;
        try {
          const u = new URL(key);
          if (!u.pathname.startsWith(rootPathname)) return false;
          return session.virtualAssets?.has(u.pathname.slice(rootPathname.length)) ?? false;
        } catch {
          return false;
        }
      });
      const plan = planInitialStoryBytes({
        manifest: session.manifest as unknown as JsonRecord,
        language: options.language ?? "ja",
        poolRoot: storyPoolCdn,
        packItems: mediaMap.packs?.items ?? [],
        isVirtualAsset: (rel) => session.virtualAssets?.has(rel) ?? false,
      });
      tracker.applyPlan(plan);
    }

    const disposeSession = session.dispose;
    return {
      src: session.src,
      fetch: session.fetch,
      manifest: session.manifest as unknown as JsonRecord,
      mode: "stage2",
      dispose: () => {
        try {
          disposeSession();
        } finally {
          packFetch?.dispose();
        }
      },
    };
  } catch (error) {
    packFetch?.dispose();
    throw error;
  }
}
