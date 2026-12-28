import { assetConfig } from "@/config/assets";
import { cacheConfig } from "@/config/cache";
import type { AssetCacheStats } from "@/lib/cache/asset-cache";
import { ByteLruCache } from "@/lib/cache/byte-lru";
import { sha256Hex, verifyCasBodyForRequest, type CasAssetInfo, parseCasAssetRel } from "@/lib/cache/cas-bytes";
import { getNativeFetch, isAssetCacheBypassed } from "@/lib/cache/cached-fetch";
import { pastEdgeCache } from "@/lib/cache/edge-retry";
import {
  STORE_PLAYER_FILE_INFO,
  STORE_PLAYER_FILES,
  isIndexedDbCacheAvailable,
  openCacheDb,
  requestToPromise,
  waitForTransaction,
} from "@/lib/cache/indexed-db";

/**
 * The player sites' content-addressed files (`assets/<sha256>.<ext>[.gz]` of the story site, chart site and shared
 * story pool), kept in memory (bounded global LRU) and IndexedDB (`moenotes-cache`).
 *
 * Storage keys are content-addressed (`cas:assets/<name>`) for canonical site `assets/` files, so the exact same CAS
 * file is stored once and shared between the story player, the Live2D viewer and chart preview regardless of which
 * site origin served it. Legacy URL-keyed records remain readable without migration.
 *
 * Byte safety:
 *  - A record served to the exact same URL it was fetched from is checked by size against its stored info and the
 *    manifest's `stored`/`size` hints when known.
 *  - A record served cross-source (another site's URL for the same CAS filename, or pack-layer cache-only lookup) is
 *    strictly verified against the filename's SHA-256 and manifest `size`/`stored` by `cas-bytes.ts`. Gzip variants with
 *    mismatched `stored` wire lengths are decoded once, SHA-256 verified, and served uncompressed (accepted directly
 *    by `ournotes-player`'s AssetStore). Any mismatch returns null -> caller falls back to its authoritative source.
 *
 * Manifests and mutable metadata never enter this store; they pass through to HTTP cache / network with edge retry.
 */

export type PlayerFileKind = "live2d" | "background" | "voice" | "sound" | "story" | "chart";
export const PLAYER_FILE_KINDS: readonly PlayerFileKind[] = ["live2d", "background", "voice", "sound", "story", "chart"];

export interface PlayerFileInfo {
  /** Storage key: `cas:assets/<file>` for shared CAS blobs or the URL without query/hash for legacy/other entries. */
  key: string;
  kind: PlayerFileKind;
  size: number;
  contentType: string;
  cachedAt: number;
  lastAccessedAt: number;
  /** Exact URL (without query/hash) this blob was originally fetched from; used for cross-source checks. */
  sourceUrl?: string;
}

type StoredPlayerFileInfo = Omit<PlayerFileInfo, "kind"> & { kind?: PlayerFileKind; source?: string };

interface PlayerFileRecord {
  key: string;
  blob: Blob;
}

type EvictionCandidate = Pick<PlayerFileInfo, "key" | "size" | "lastAccessedAt">;

const STORY_FILE_KINDS: ReadonlyArray<readonly [RegExp, PlayerFileKind]> = [
  [/^live2d\//, "live2d"],
  [/^audio\/(?:adv_voice_|VoiceSystem_|spot_)/, "voice"],
  [/^audio\//, "sound"],
  [/^textures\/adv_(?:bkg|still)_/, "background"],
  [/^host\/spot\//, "background"],
];
const LEGACY_KINDS: Readonly<Record<string, PlayerFileKind>> = { story: "story", live2d: "live2d", chart: "chart" };

const CONTENT_ADDRESSED_NAME = /^[0-9a-f]{64}(?:\.[a-z0-9]+)+$/;
const PACK_PATH = /\/packs\/([0-9a-f]{64})\.pack$/;
const CAS_STORAGE_PREFIX = "cas:assets/";
const MAX_TRACKED_ASSETS = 24_000;
const PLAYER_MEM_MAX_BYTES = 96 * 1024 * 1024;
const PLAYER_MEM_MAX_ENTRIES = 4_096;
const PRUNE_DELAY_MS = 5_000;
const TOUCH_DELAY_MS = 2_000;

/** The kinds the manifests fetched so far give their files, by URL or CAS storage key. */
const manifestKinds = new Map<string, PlayerFileKind>();
/** Expected uncompressed size by CAS filename (`<sha256>.<ext>[.gz]`). SHA-256 fixes uncompressed content length. */
const expectedSizeByCasFile = new Map<string, number>();
/** Expected gzip wire length (`stored`) by exact URL (without hash): wire gzip length is producer-specific. */
const expectedStoredByUrl = new Map<string, number>();

interface MemoryPlayerEntry {
  blob: Blob;
  info: PlayerFileInfo;
}

interface PlayerFileCacheScope {
  memory: ByteLruCache<MemoryPlayerEntry>;
  inFlight: Map<string, Promise<PlayerFetchFlightResult>>;
}

const defaultScope: PlayerFileCacheScope = {
  memory: new ByteLruCache(PLAYER_MEM_MAX_BYTES, PLAYER_MEM_MAX_ENTRIES),
  inFlight: new Map(),
};
const scopedStores = new WeakMap<object, PlayerFileCacheScope>();
const allScopes = new Set<PlayerFileCacheScope>([defaultScope]);

function getScope(cacheScope?: object, network?: typeof fetch): PlayerFileCacheScope {
  const key = cacheScope ?? network;
  if (!key) return defaultScope;
  const existing = scopedStores.get(key);
  if (existing) return existing;
  const created: PlayerFileCacheScope = {
    memory: new ByteLruCache(PLAYER_MEM_MAX_BYTES, PLAYER_MEM_MAX_ENTRIES),
    inFlight: new Map(),
  };
  scopedStores.set(key, created);
  allScopes.add(created);
  return created;
}

const pendingTouches = new Map<string, PlayerFileKind | null>();
let touchTimer: ReturnType<typeof setTimeout> | null = null;
let pruneTimer: ReturnType<typeof setTimeout> | null = null;
let pruning: Promise<void> | null = null;
const pendingWrites = new Set<Promise<void>>();

/** Shared memory/in-flight scope used by all production player fetchers (story, Live2D viewer, charts). */
export const sharedPlayerFileCacheScope: object = Object.freeze({});

export interface PlayerFileFetchOptions {
  /** The network side; the page's native fetch by default. Tests pass their own (gets an isolated memory scope). */
  network?: typeof globalThis.fetch;
  /** Explicit shared scope object so wrappers with different network hooks still share one memory cache. */
  cacheScope?: object;
}

function trackWrite(task: Promise<void>): void {
  pendingWrites.add(task);
  void task.finally(() => pendingWrites.delete(task)).catch(() => undefined);
}

/** Clears volatile in-memory player file caches (and pending coalesced reads), leaving IndexedDB intact. */
export function resetPlayerFileMemoryCaches(): void {
  for (const scope of allScopes) {
    scope.memory.clear();
    scope.inFlight.clear();
  }
  manifestKinds.clear();
  expectedSizeByCasFile.clear();
  expectedStoredByUrl.clear();
}

/** @internal test/inspection helper: current memory-cache byte totals across scopes. */
export function getPlayerFileMemoryStats(): { entries: number; bytes: number } {
  let entries = 0;
  let bytes = 0;
  for (const scope of allScopes) {
    entries += scope.memory.size;
    bytes += scope.memory.bytes;
  }
  return { entries, bytes };
}

/**
 * A fetch function for a player: GET requests of content-addressed `assets/` files and verified `packs/` archives are answered from the shared
 * memory LRU or IndexedDB cache and otherwise fetched once (coalesced) and kept. Everything else passes through.
 */
export function createPlayerFileFetch(fallback: PlayerFileKind, options: PlayerFileFetchOptions = {}): typeof globalThis.fetch {
  const scope = getScope(options.cacheScope, options.network);
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const network = options.network ?? getNativeFetch();
    const urlKey = getPlayerFileKey(requestUrl(input));
    const key = getCacheableRequestKey(input, init, urlKey);
    if (!key || !urlKey) {
      const response = await fetchWithRetry(network, input, init);
      return learnFromManifestResponse(requestUrl(input), response, () => network(pastEdgeCache(requestUrl(input)), retryInit(input, init)));
    }

    const signal = callerSignal(input, init);
    if (signal?.aborted) throw abortReason(signal);

    const rel = relFromPlayerAssetUrl(urlKey);
    const learned = manifestKinds.get(urlKey) ?? manifestKinds.get(key);

    // 1. Volatile global/per-scope memory cache (survives component unmount and story switches).
    const memEntry = scope.memory.get(key);
    if (memEntry) {
      const served = await serveEntryForUrl(memEntry.info, memEntry.blob, urlKey, rel);
      if (served) {
        if (learned && learned !== memEntry.info.kind) memEntry.info.kind = learned;
        queueTouch(key, learned ?? null);
        return fileResponse(served.body, served.contentType, "hit");
      }
    }

    // 2. Persistent IndexedDB under the shared content key, or the exact URL key for legacy/unshared records.
    const idbHit = await readPlayerEntryFromIdb(key);
    if (idbHit) {
      const served = await serveEntryForUrl(idbHit.info, idbHit.blob, urlKey, rel);
      if (served) {
        scope.memory.set(key, { blob: idbHit.blob, info: idbHit.info }, idbHit.blob.size);
        queueTouch(key, learned && learned !== idbHit.info.kind ? learned : null);
        return fileResponse(served.body, served.contentType, "hit");
      }
    }
    if (key !== urlKey) {
      const legacyHit = await readPlayerEntryFromIdb(urlKey);
      if (legacyHit) {
        const served = await serveEntryForUrl(legacyHit.info, legacyHit.blob, urlKey, rel);
        if (served) {
          scope.memory.set(urlKey, { blob: legacyHit.blob, info: legacyHit.info }, legacyHit.blob.size);
          queueTouch(urlKey, learned && learned !== legacyHit.info.kind ? learned : null);
          return fileResponse(served.body, served.contentType, "hit");
        }
      }
    }

    // 3. Coalesced network load shared across concurrent readers of this URL.
    const loadPromise = getOrLoadPlayerFile(scope, network, input, init, urlKey, key, learned ?? fallback);
    const shared = signal ? await raceWithCallerSignal(loadPromise, signal) : await loadPromise;
    return sharedToResponse(shared);
  }) as typeof globalThis.fetch;
}

type PlayerFetchFlightResult =
  | { ok: true; blob: Blob; contentType: string }
  | { ok: false; status: number; statusText: string; headers: Record<string, string>; bytes: Uint8Array };

function getOrLoadPlayerFile(
  scope: PlayerFileCacheScope,
  network: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  urlKey: string,
  storageKey: string,
  kind: PlayerFileKind,
): Promise<PlayerFetchFlightResult> {
  const existing = scope.inFlight.get(urlKey);
  if (existing) return existing;

  // The shared network task runs on its own signal so one caller's abort / Strict Mode unmount never poisons others.
  const sharedController = new AbortController();
  const task = (async (): Promise<PlayerFetchFlightResult> => {
    const { response, blob } = await readWithRetry(network, input, init, sharedController.signal);
    if (!blob) {
      const bytes = new Uint8Array(await response.arrayBuffer().catch(() => new ArrayBuffer(0)));
      const headers: Record<string, string> = {};
      response.headers.forEach((value, name) => {
        if (name.toLowerCase() !== "content-encoding") headers[name] = value;
      });
      return { ok: false, status: response.status, statusText: response.statusText, headers, bytes };
    }
    const contentType = normalizeContentType(response.headers.get("content-type") ?? blob.type);
    if (contentType === "text/html") return { ok: true, blob, contentType };

    const packHash = PACK_PATH.exec(urlKey)?.[1];
    if (packHash && (blob.size > 64 * 1024 * 1024 || await sha256Hex(new Uint8Array(await blob.arrayBuffer())) !== packHash)) {
      return { ok: true, blob, contentType };
    }

    const info: PlayerFileInfo = {
      key: storageKey,
      kind,
      size: blob.size,
      contentType,
      cachedAt: Date.now(),
      lastAccessedAt: Date.now(),
      sourceUrl: urlKey,
    };
    // Populate memory synchronously before returning so immediate re-reads hit without waiting on IDB writes.
    scope.memory.set(storageKey, { blob, info }, blob.size);
    trackWrite(writePlayerFile(info, blob));
    return { ok: true, blob, contentType };
  })().finally(() => {
    if (scope.inFlight.get(urlKey) === task) scope.inFlight.delete(urlKey);
  });

  // Never allow an unhandled rejection when every caller aborted before the shared flight rejected.
  void task.catch(() => undefined);
  scope.inFlight.set(urlKey, task);
  return task;
}

function sharedToResponse(result: PlayerFetchFlightResult): Response {
  if (result.ok) return fileResponse(result.blob, result.contentType, "miss");
  const copy = new Uint8Array(result.bytes.byteLength);
  copy.set(result.bytes);
  return new Response(copy, { status: result.status, statusText: result.statusText, headers: result.headers });
}

/**
 * Cache-only lookup by CAS asset relative path (`assets/<sha>.<ext>[.gz]`) and requesting site URL. Never hits the
 * network. Used by MNPK pack fetchers to serve already-cached blobs before downloading a whole cold pack.
 */
export async function readCachedPlayerFile(rel: string, url: string): Promise<{ blob: Blob; contentType: string } | null> {
  try {
    const info = parseCasAssetRel(rel);
    if (!info || isAssetCacheBypassed()) return null;
    const urlKey = getPlayerFileKey(url);
    if (!urlKey) return null;
    const key = `${CAS_STORAGE_PREFIX}${info.filename}`;

    for (const scope of allScopes) {
      const memEntry = scope.memory.get(key);
      if (memEntry) {
        const served = await serveEntryForUrl(memEntry.info, memEntry.blob, urlKey, rel);
        if (served) return { blob: await asBlob(served.body, served.contentType), contentType: served.contentType };
      }
      const urlMem = scope.memory.get(urlKey);
      if (urlMem) {
        const served = await serveEntryForUrl(urlMem.info, urlMem.blob, urlKey, rel);
        if (served) return { blob: await asBlob(served.body, served.contentType), contentType: served.contentType };
      }
    }

    const idbEntry = await readPlayerEntryFromIdb(key);
    if (idbEntry) {
      const served = await serveEntryForUrl(idbEntry.info, idbEntry.blob, urlKey, rel);
      if (served) {
        defaultScope.memory.set(key, { blob: idbEntry.blob, info: idbEntry.info }, idbEntry.blob.size);
        return { blob: await asBlob(served.body, served.contentType), contentType: served.contentType };
      }
    }
    if (key !== urlKey) {
      const legacy = await readPlayerEntryFromIdb(urlKey);
      if (legacy) {
        const served = await serveEntryForUrl(legacy.info, legacy.blob, urlKey, rel);
        if (served) return { blob: await asBlob(served.body, served.contentType), contentType: served.contentType };
      }
    }
  } catch {
    // Cache-only lookups must never throw.
  }
  return null;
}

/** Expected manifest sizes for a CAS URL: uncompressed `size` (global per sha) and wire `stored` (exact URL). */
export function getPlayerAssetSpec(url: string): { size?: number; stored?: number } {
  const bare = bareUrl(url);
  if (!bare) return {};
  let filename: string | undefined;
  try {
    const pathname = new URL(bare).pathname;
    const name = pathname.slice(pathname.lastIndexOf("/") + 1);
    if (CONTENT_ADDRESSED_NAME.test(name)) filename = name;
  } catch {
    return {};
  }
  if (!filename) return {};
  const size = expectedSizeByCasFile.get(filename);
  const stored = expectedStoredByUrl.get(bare);
  return { ...(size !== undefined ? { size } : {}), ...(stored !== undefined ? { stored } : {}) };
}

/** Records expected sizes and file kinds from an already-parsed player model/story manifest. */
export function learnPlayerManifestAssets(manifestUrl: string, manifest: unknown, base = pageBase()): void {
  try {
    const kinds = classifyManifestFiles(manifestUrl, manifest, base);
    for (const [key, kind] of kinds) putBoundedMap(manifestKinds, key, kind, MAX_TRACKED_ASSETS);
    if (!isRecord(manifest) || !isRecord(manifest.files)) return;

    const url = new URL(manifestUrl, base);
    const story = typeof manifest.format === "string" && manifest.format.startsWith("ournotes.story-manifest/");
    const root = new URL(story && typeof manifest.root === "string" ? manifest.root : "../", url);
    const isModelManifest = !story && /\/models\/[^/]+\.json$/.test(url.pathname);
    if (!story && !isModelManifest) return;

    const lists: Array<{ files: Record<string, unknown>; storyPaths: boolean }> = [{ files: manifest.files, storyPaths: story }];
    if (story && isRecord(manifest.languages)) {
      for (const group of Object.values(manifest.languages)) {
        if (isRecord(group) && isRecord(group.files)) lists.push({ files: group.files, storyPaths: true });
      }
    }
    for (const list of lists) {
      for (const [logicalPath, desc] of Object.entries(list.files)) {
        const kind = list.storyPaths ? storyFileKind(logicalPath) : "live2d";
        for (const item of descriptorBlobSpecs(desc)) {
          if (!parseCasAssetRel(item.rel)) continue;
          const absUrl = new URL(item.rel, root).href;
          const storageKey = `${CAS_STORAGE_PREFIX}${item.rel.slice("assets/".length)}`;
          putBoundedMap(manifestKinds, storageKey, kind, MAX_TRACKED_ASSETS);
          putBoundedMap(manifestKinds, bareUrl(absUrl) ?? absUrl, kind, MAX_TRACKED_ASSETS);
          if (item.size !== undefined) {
            const file = item.rel.slice("assets/".length);
            putBoundedMap(expectedSizeByCasFile, file, item.size, MAX_TRACKED_ASSETS);
          }
          const absBare = bareUrl(absUrl);
          if (item.stored !== undefined && absBare) putBoundedMap(expectedStoredByUrl, absBare, item.stored, MAX_TRACKED_ASSETS);
        }
      }
    }
  } catch {
    // Manifest hints only improve caching/verification; malformed manifests still flow to the player untouched.
  }
}

/** The cache key of `url` (URL without query/hash) when it is a content-addressed file of a player site. */
export function getPlayerFileKey(url: string, base = pageBase()): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url, base);
  } catch {
    return null;
  }
  if (parsed.search) return null;
  const href = `${parsed.origin}${parsed.pathname}`;
  for (const root of siteRoots(base)) {
    if (!href.startsWith(root)) continue;
    const relative = href.slice(root.length);
    if (relative.startsWith("assets/") && CONTENT_ADDRESSED_NAME.test(relative.slice(7))) return href;
    if (relative.startsWith("packs/") && PACK_PATH.exec(href)?.index === root.length - 1) return href;
  }
  const live2DProxyAsset = parsed.pathname.match(/^\/api\/v1\/live2d\/(?:tw|jp|kr|en)\/(?:chart|story)\/models\/[a-z0-9_]+\/assets\/([^/]+)$/)?.[1];
  return live2DProxyAsset && CONTENT_ADDRESSED_NAME.test(live2DProxyAsset) ? href : null;
}

export function classifyManifestFiles(manifestUrl: string, manifest: unknown, base = pageBase()): Map<string, PlayerFileKind> {
  const kinds = new Map<string, PlayerFileKind>();
  if (!isRecord(manifest) || !isRecord(manifest.files)) return kinds;
  let url: URL;
  try {
    url = new URL(manifestUrl, base);
  } catch {
    return kinds;
  }
  const story = typeof manifest.format === "string" && manifest.format.startsWith("ournotes.story-manifest/");
  if (!story && !/\/models\/[^/]+\.json$/.test(url.pathname)) return kinds;

  let root: URL;
  try {
    root = new URL(story && typeof manifest.root === "string" ? manifest.root : "../", url);
  } catch {
    return kinds;
  }
  const lists: Record<string, unknown>[] = [manifest.files];
  if (story && isRecord(manifest.languages)) {
    for (const language of Object.values(manifest.languages)) {
      if (isRecord(language) && isRecord(language.files)) lists.push(language.files);
    }
  }
  for (const files of lists) {
    for (const [path, file] of Object.entries(files)) {
      const kind = story ? storyFileKind(path) : "live2d";
      for (const asset of listedAssets(file)) {
        let key: string | null;
        try {
          key = getPlayerFileKey(new URL(asset, root).href, base);
        } catch {
          key = null;
        }
        if (key) kinds.set(key, kind);
      }
    }
  }
  return kinds;
}

export function storyFileKind(path: string): PlayerFileKind {
  return STORY_FILE_KINDS.find(([pattern]) => pattern.test(path))?.[1] ?? "story";
}

export async function getPlayerFileUsage(): Promise<Record<PlayerFileKind, AssetCacheStats>> {
  await Promise.allSettled([...pendingWrites]);
  const usage = Object.fromEntries(PLAYER_FILE_KINDS.map((kind) => [kind, { entries: 0, bytes: 0 }])) as Record<PlayerFileKind, AssetCacheStats>;
  for (const info of await readAllPlayerFileInfo()) {
    const bucket = usage[info.kind];
    if (!bucket) continue;
    bucket.entries += 1;
    bucket.bytes += info.size;
  }
  return usage;
}

export async function getPlayerFileBudget(): Promise<number> {
  const { maxBytes, quotaShare } = cacheConfig.playerFiles;
  try {
    const quota = typeof navigator !== "undefined" && navigator.storage ? (await navigator.storage.estimate()).quota : undefined;
    if (quota && quota > 0) return Math.min(maxBytes, Math.floor(quota * quotaShare));
  } catch {
    // Without an estimate the configured budget applies.
  }
  return maxBytes;
}

export async function clearPlayerFiles(kinds?: readonly PlayerFileKind[]): Promise<void> {
  resetPlayerFileMemoryCaches();
  if (!isIndexedDbCacheAvailable()) return;
  try {
    if (kinds) {
      await Promise.allSettled([...pendingWrites]);
      await deletePlayerFiles((await readAllPlayerFileInfo()).filter((info) => kinds.includes(info.kind)).map((info) => info.key));
      return;
    }
    const db = await openCacheDb();
    const transaction = db.transaction([STORE_PLAYER_FILES, STORE_PLAYER_FILE_INFO], "readwrite");
    transaction.objectStore(STORE_PLAYER_FILES).clear();
    transaction.objectStore(STORE_PLAYER_FILE_INFO).clear();
    await waitForTransaction(transaction);
  } catch {
    // The usage the settings show afterwards tells whether it went through.
  }
}

export function prunePlayerFiles(budget?: number): Promise<void> {
  pruning ??= (async () => {
    try {
      const files = await readAllPlayerFileInfo();
      const keys = selectPlayerFilesToEvict(files, budget ?? await getPlayerFileBudget());
      if (keys.length > 0) await deletePlayerFiles(keys);
    } catch {
      // Eviction is best-effort; the next write tries again.
    } finally {
      pruning = null;
    }
  })();
  return pruning;
}

export function selectPlayerFilesToEvict(
  files: readonly EvictionCandidate[],
  budget: number,
  target: number = cacheConfig.playerFiles.pruneTarget,
): string[] {
  let total = files.reduce((sum, file) => sum + file.size, 0);
  if (total <= budget) return [];
  const floor = budget * target;
  const evicted: string[] = [];
  for (const file of [...files].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)) {
    if (total <= floor) break;
    evicted.push(file.key);
    total -= file.size;
  }
  return evicted;
}

/* ------------------------- Internal cache helpers ------------------------- */

async function serveEntryForUrl(
  info: PlayerFileInfo,
  blob: Blob,
  urlKey: string,
  rel: string | null,
): Promise<{ body: Blob | Uint8Array; contentType: string } | null> {
  const isCrossSource = Boolean(rel) && info.sourceUrl !== urlKey && info.key.startsWith(CAS_STORAGE_PREFIX);
  if (!isCrossSource) {
    // Exact URL immutable cache entry (already checked against its recorded info.size on read).
    return { body: blob, contentType: info.contentType };
  }
  if (!rel) return null;
  const casInfo = parseCasAssetRel(rel);
  if (!casInfo) return null;
  const expectedSize = expectedSizeByCasFile.get(casInfo.filename);
  const expectedStored = expectedStoredByUrl.get(urlKey);
  const verified = await verifyCasBodyForRequest({
    body: blob,
    rel,
    ...(expectedSize !== undefined ? { expectedSize } : {}),
    ...(expectedStored !== undefined ? { expectedStored } : {}),
  });
  if (!verified) return null;
  return {
    body: verified.body,
    contentType: verified.decoded ? verified.contentType : (info.contentType || verified.contentType),
  };
}

async function asBlob(body: Blob | Uint8Array, contentType: string): Promise<Blob> {
  if (body instanceof Blob) return body;
  return new Blob([body.slice().buffer as ArrayBuffer], { type: contentType });
}

function getCacheableRequestKey(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  urlKey: string | null,
): string | null {
  if (isAssetCacheBypassed()) return null;
  const request = input instanceof Request ? input : null;
  if ((init?.method ?? request?.method ?? "GET").toUpperCase() !== "GET") return null;
  const mode = init?.cache ?? request?.cache;
  if (mode === "no-store" || mode === "reload") return null;
  if (new Headers(init?.headers ?? request?.headers).has("range")) return null;
  if (!urlKey) return null;
  const rel = relFromPlayerAssetUrl(urlKey);
  const casInfo = rel ? parseCasAssetRel(rel) : null;
  return casInfo ? `${CAS_STORAGE_PREFIX}${casInfo.filename}` : urlKey;
}

function relFromPlayerAssetUrl(url: string): string | null {
  try {
    const pathname = new URL(url).pathname;
    const match = /(?:^|\/)assets\/([^/]+)$/.exec(pathname);
    if (!match?.[1]) return null;
    const rel = `assets/${match[1]}`;
    return parseCasAssetRel(rel) ? rel : null;
  } catch {
    return null;
  }
}

function descriptorBlobSpecs(desc: unknown): Array<{ rel: string; size?: number; stored?: number }> {
  if (!isRecord(desc)) return [];
  const out: Array<{ rel: string; size?: number; stored?: number }> = [];
  if (typeof desc.asset === "string") {
    out.push({
      rel: desc.asset,
      ...(isSafeNonnegativeInt(desc.size) ? { size: desc.size } : {}),
      ...(isSafeNonnegativeInt(desc.stored) ? { stored: desc.stored } : {}),
    });
  } else if (Array.isArray(desc.parts)) {
    for (const part of desc.parts) {
      if (!Array.isArray(part) || typeof part[1] !== "string") continue;
      out.push({
        rel: part[1],
        ...(isSafeNonnegativeInt(part[2]) ? { size: part[2] } : {}),
        ...(isSafeNonnegativeInt(part[3]) ? { stored: part[3] } : {}),
      });
    }
  }
  return out;
}

function putBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  if (map.has(key)) map.delete(key);
  while (map.size >= max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, value);
}

async function readPlayerEntryFromIdb(key: string): Promise<{ blob: Blob; info: PlayerFileInfo } | null> {
  if (!isIndexedDbCacheAvailable()) return null;
  try {
    const db = await openCacheDb();
    const transaction = db.transaction([STORE_PLAYER_FILES, STORE_PLAYER_FILE_INFO], "readonly");
    const [record, stored] = await Promise.all([
      requestToPromise<PlayerFileRecord | undefined>(transaction.objectStore(STORE_PLAYER_FILES).get(key)),
      requestToPromise<StoredPlayerFileInfo | undefined>(transaction.objectStore(STORE_PLAYER_FILE_INFO).get(key)),
    ]);
    if (!record || !stored || !(record.blob instanceof Blob)) return null;
    const info = normalizeInfo(stored);
    if (record.blob.size !== info.size || info.size < 0) return null;
    return { blob: record.blob, info: { ...info, key } };
  } catch {
    return null;
  }
}

async function learnFromManifestResponse(url: string, response: Response, again?: () => Promise<Response>): Promise<Response> {
  if (!response.ok || response.type === "opaque" || !isPlayerSiteManifestUrl(url)) return response;
  let text: string;
  try {
    text = await response.text();
  } catch {
    let retried: Response | null = null;
    if (again) {
      try { retried = await again(); }
      catch (error) { if (isAbort(error)) throw error; }
    }
    if (!retried) return response;
    if (!retried.ok) return retried;
    try { text = await retried.text(); } catch { return retried; }
  }
  try {
    learnPlayerManifestAssets(url, JSON.parse(text));
  } catch {
    // Not JSON: the player reports what it cannot read.
  }
  return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
}

function isPlayerSiteManifestUrl(url: string): boolean {
  try {
    const parsed = new URL(url, pageBase());
    const href = `${parsed.origin}${parsed.pathname}`;
    return parsed.pathname.endsWith(".json") && siteRoots(pageBase()).some((root) => href.startsWith(root));
  } catch {
    return false;
  }
}

async function writePlayerFile(info: PlayerFileInfo, blob: Blob): Promise<void> {
  if (!isIndexedDbCacheAvailable()) return;
  try {
    const db = await openCacheDb();
    const transaction = db.transaction([STORE_PLAYER_FILES, STORE_PLAYER_FILE_INFO], "readwrite");
    transaction.objectStore(STORE_PLAYER_FILES).put({ key: info.key, blob } satisfies PlayerFileRecord);
    transaction.objectStore(STORE_PLAYER_FILE_INFO).put(info);
    await waitForTransaction(transaction);
    schedulePrune();
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError") {
      const total = (await readAllPlayerFileInfo()).reduce((sum, file) => sum + file.size, 0);
      void prunePlayerFiles(Math.floor(total * 0.75));
    }
  }
}

async function deletePlayerFiles(keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await openCacheDb();
  const transaction = db.transaction([STORE_PLAYER_FILES, STORE_PLAYER_FILE_INFO], "readwrite");
  const files = transaction.objectStore(STORE_PLAYER_FILES);
  const infos = transaction.objectStore(STORE_PLAYER_FILE_INFO);
  for (const key of keys) {
    files.delete(key);
    infos.delete(key);
  }
  await waitForTransaction(transaction);
}

async function readAllPlayerFileInfo(): Promise<PlayerFileInfo[]> {
  if (!isIndexedDbCacheAvailable()) return [];
  try {
    const db = await openCacheDb();
    const stored = await requestToPromise<StoredPlayerFileInfo[]>(db.transaction(STORE_PLAYER_FILE_INFO, "readonly").objectStore(STORE_PLAYER_FILE_INFO).getAll());
    return stored.map(normalizeInfo);
  } catch {
    return [];
  }
}

function normalizeInfo(stored: StoredPlayerFileInfo): PlayerFileInfo {
  const { source, kind, ...info } = stored;
  return { ...info, kind: kind ?? LEGACY_KINDS[source ?? ""] ?? "story" };
}

function schedulePrune(): void {
  if (pruneTimer) clearTimeout(pruneTimer);
  pruneTimer = setTimeout(() => {
    pruneTimer = null;
    void prunePlayerFiles();
  }, PRUNE_DELAY_MS);
}

function queueTouch(key: string, kind: PlayerFileKind | null): void {
  pendingTouches.set(key, kind ?? pendingTouches.get(key) ?? null);
  touchTimer ??= setTimeout(() => {
    touchTimer = null;
    void flushTouches();
  }, TOUCH_DELAY_MS);
}

async function flushTouches(): Promise<void> {
  const touches = [...pendingTouches];
  pendingTouches.clear();
  if (touches.length === 0 || !isIndexedDbCacheAvailable()) return;
  const now = Date.now();
  try {
    const db = await openCacheDb();
    const transaction = db.transaction(STORE_PLAYER_FILE_INFO, "readwrite");
    const store = transaction.objectStore(STORE_PLAYER_FILE_INFO);
    for (const [key, kind] of touches) {
      const request = store.get(key);
      request.onsuccess = () => {
        const stored = request.result as StoredPlayerFileInfo | undefined;
        if (!stored) return;
        const info = normalizeInfo(stored);
        store.put({ ...info, kind: kind ?? info.kind, lastAccessedAt: now } satisfies PlayerFileInfo);
      };
    }
    await waitForTransaction(transaction);
  } catch {
    // Access times only order the eviction.
  }
}

type NetworkReadResult = { response: Response; blob: Blob | null };

async function readWithRetry(
  network: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  sharedSignal: AbortSignal,
): Promise<NetworkReadResult> {
  const taskInit = withSignal(init, sharedSignal);
  try {
    const read = await readNetwork(network, input, taskInit);
    if (!isEdgeFailure(read.response)) return read;
    if (!retryable(input, taskInit)) return read;
    void read.response.body?.cancel().catch(() => undefined);
  } catch (error) {
    // Preserve caller-abort detection via original input signal so aborted requests never retry.
    if (wasAborted(input, init, error) || !retryable(input, taskInit)) throw error;
  }
  return await readNetwork(network, pastEdgeCache(requestUrl(input)), withSignal(retryInit(input, taskInit), sharedSignal));
}

async function fetchWithRetry(network: typeof fetch, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    const response = await network(input, init);
    if (!isEdgeFailure(response)) return response;
    if (!retryable(input, init)) return response;
    void response.body?.cancel().catch(() => undefined);
  } catch (error) {
    if (wasAborted(input, init, error) || !retryable(input, init)) throw error;
  }
  return await network(pastEdgeCache(requestUrl(input)), retryInit(input, init));
}

async function readNetwork(network: typeof fetch, input: RequestInfo | URL, init?: RequestInit): Promise<NetworkReadResult> {
  const response = await network(input, init);
  if (response.status !== 200 || response.type === "opaque") return { response, blob: null };
  const bytes = await response.arrayBuffer();
  return { response, blob: new Blob([bytes], { type: response.headers.get("content-type") ?? "" }) };
}

function isEdgeFailure(response: Response): boolean {
  return response.status >= 500;
}

function wasAborted(input: RequestInfo | URL, init: RequestInit | undefined, error: unknown): boolean {
  return init?.signal?.aborted === true || (input instanceof Request && input.signal.aborted) || isAbort(error);
}

function retryable(input: RequestInfo | URL, init?: RequestInit): boolean {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  return (method === "GET" || method === "HEAD") && !init?.body;
}

function retryInit(input: RequestInfo | URL, init?: RequestInit): RequestInit | undefined {
  if (!(input instanceof Request)) return init;
  return {
    ...init,
    method: input.method,
    headers: init?.headers ?? input.headers,
    credentials: init?.credentials ?? input.credentials,
    mode: init?.mode ?? input.mode,
    cache: init?.cache ?? input.cache,
    redirect: init?.redirect ?? input.redirect,
    integrity: init?.integrity ?? input.integrity,
    signal: init?.signal ?? input.signal,
  };
}

function withSignal(init: RequestInit | undefined, signal: AbortSignal): RequestInit {
  return { ...(init ?? {}), signal };
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function callerSignal(input: RequestInfo | URL, init?: RequestInit): AbortSignal | null {
  return init?.signal ?? (input instanceof Request ? input.signal : null);
}

function raceWithCallerSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      // Let a shared read that fails synchronously from this same abort report its own cause first.
      timer = setTimeout(() => reject(abortReason(signal)), 0);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
    promise.then(
      (value) => { cleanup(); resolve(value); },
      (error: unknown) => { cleanup(); reject(error); },
    );
  });
}

function fileResponse(body: Blob | Uint8Array, contentType: string, cacheState: "hit" | "miss"): Response {
  const blob = body instanceof Blob ? body : new Blob([body.slice().buffer as ArrayBuffer], { type: contentType });
  const size = blob.size;
  return new Response(blob, {
    status: 200,
    headers: {
      "content-type": contentType || "application/octet-stream",
      "content-length": String(size),
      "x-moenotes-cache": cacheState,
    },
  });
}

function siteRoots(base: string | undefined): string[] {
  const roots: string[] = [];
  const sites = [
    assetConfig.storySite,
    assetConfig.storySiteJp,
    assetConfig.chartSite,
    ...(assetConfig.storyPoolCdn ? [assetConfig.storyPoolCdn] : []),
  ];
  for (const site of sites) {
    try {
      roots.push(new URL(site.endsWith("/") ? site : `${site}/`, base).href);
    } catch {
      // A site root that is not a URL has no files to keep.
    }
  }
  return roots;
}

function listedAssets(file: unknown): string[] {
  if (!isRecord(file)) return [];
  if (typeof file.asset === "string") return [file.asset];
  if (!Array.isArray(file.parts)) return [];
  return file.parts.flatMap((part: unknown) => (Array.isArray(part) && typeof part[1] === "string" ? [part[1]] : []));
}

function isSafeNonnegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bareUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function pageBase(): string | undefined {
  return typeof window === "undefined" ? undefined : window.location.href;
}

function normalizeContentType(contentType: string): string {
  return contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

export type { CasAssetInfo };
