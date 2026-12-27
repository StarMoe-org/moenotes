import { ByteLruCache } from "@/lib/cache/byte-lru";
import { verifyCasBodyForRequest } from "@/lib/cache/cas-bytes";
import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { pastEdgeCache } from "@/lib/cache/edge-retry";

/**
 * Generic MNPK/1 static pack runtime: verified whole-pack downloads cached in a dedicated IndexedDB database
 * (never moenotes-cache / player-files) plus an in-memory LRU, with zero-copy Blob.slice responses.
 * Consumers supply URL containment, entry-key rules, and priorities; pack.ts and chart-pack-client.ts are thin wrappers.
 */

export const MNPK_MAGIC = "MNPK0001";
export const MNPK_FORMAT = "moenotes.static-pack/1";
export const PACK_SERVED_HEADER_NAME = "x-moenotes-pack";
export const PACK_DB_NAME = "moenotes-story-packs";
export const PACK_DB_VERSION = 1;

const PACK_STORE = "packs";
const PACK_INFO_STORE = "pack-info";
const MAX_HEADER_PADDED_LEN = 8 * 1024 * 1024;
const MAX_ENTRIES = 20_000;
export const MAX_PACK_SIZE = 64 * 1024 * 1024;
export const MIN_PACK_SIZE = 80;
const PACK_MEM_CACHE_MAX_BYTES = 128 * 1024 * 1024;
const CROSS_SLICE_CACHE_MAX_BYTES = 48 * 1024 * 1024;
const PACK_IDB_MAX_BYTES = 1024 * 1024 * 1024;
const PACK_IDB_QUOTA_SHARE = 0.4;
const PACK_IDB_PRUNE_TARGET = 0.9;
const FAILED_PACK_TTL_MS = 5 * 60_000;
const MAX_NETWORK_DOWNLOADS = 3;
const WARMUP_CONCURRENCY = 4;

export const POOL_ASSET_PATH = /^assets\/[0-9a-f]{64}\.[a-z0-9]+(?:\.gz)?$/;
export const POOL_MODEL_PATH = /^models\/[a-z0-9_]+\.json$/;
export const POOL_PACK_PATH = /^packs\/[0-9a-f]{64}\.pack$/;
const DEFAULT_VIDEO_EXTENSIONS = /\.(?:webm|mp4)$/i;
const SHA256_HEX = /^[0-9a-f]{64}$/;

type EntrySpan = [number, number];
type JsonRecord = Record<string, unknown>;
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface ParsedMnpkHeader {
  format: typeof MNPK_FORMAT;
  kind: string;
  headerPaddedLen: number;
  entryCount: number;
  dataBase: number;
  byteLength: number;
  entries: Record<string, EntrySpan>;
}

export interface LoadedMnpkPack {
  blob: Blob;
  entries: Map<string, EntrySpan>;
  header: ParsedMnpkHeader;
  dataBase: number;
  byteLength: number;
  size: number;
  sha256: string;
}

export interface LoadMnpkPackOptions {
  packUrl: string;
  expectedSize: number;
  expectedSha256: string;
  networkFetch?: FetchLike;
  signal?: AbortSignal | null;
  /** Incremental wire-byte progress (also fires with (expectedSize, expectedSize) on cache hits and completion). */
  onProgress?: (loadedBytes: number, expectedSize: number) => void;
}

export interface MnpkPackItem {
  kind: string;
  path: string;
  size: number;
  sha256: string;
  provides?: readonly string[];
  modelId?: string;
  band?: number;
}

export interface CreateMnpkPackFetchOptions {
  root: string;
  items: readonly MnpkPackItem[];
  kindPriority: Readonly<Record<string, number>>;
  fallback: FetchLike;
  networkFetch?: FetchLike;
  assertAllowedUrl: (url: string, root: string) => void;
  isEntryKey: (rel: string) => boolean;
  onPackLoaded?: (item: MnpkPackItem, pack: LoadedMnpkPack) => void;
  onPackProgress?: (packUrl: string, loadedBytes: number, expectedSize: number) => void;
  skipExtensions?: RegExp;
  isPackPath?: (rel: string) => boolean;
  /**
   * Cache-only loose CAS lookup (never fetches network). Consulted for `assets/` entries before loading a cold pack
   * (a pack absent from memory) so blobs already cached by another site/viewer are reused without pack downloads.
   */
  readLooseCache?: (rel: string, url: string) => Promise<{ blob: Blob; contentType: string } | null>;
  /** Manifest `size`/`stored` hints for strict cross-pack slice verification against the requesting manifest. */
  getAssetSpec?: (rel: string, url: string) => { size?: number; stored?: number } | undefined;
  /** Reuse entries already present in other in-memory verified packs before loading a cold pack (default true). */
  preferCrossCache?: boolean;
  /**
   * Serve `models/<id>.json` via `fallback` when its mapped model pack is cold (not in memory), avoiding a whole model
   * pack download for just the manifest. Falls back to the pack if the loose manifest request fails.
   */
  fetchManifestLoose?: boolean;
}

export interface MnpkPackFetch {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  warmup(signal?: AbortSignal): Promise<void>;
  dispose(): void;
}

interface PackRecord {
  key: string;
  blob: Blob;
}

interface PackInfoRecord {
  key: string;
  size: number;
  cachedAt: number;
  lastAccessedAt: number;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeNonnegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isAbortError(error: unknown): boolean {
  return (error instanceof DOMException && error.name === "AbortError")
    || (isRecord(error) && error.name === "AbortError");
}

function abortError(signal?: AbortSignal | null): unknown {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function inputUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function hasRangeHeader(input: RequestInfo | URL, init?: RequestInit): boolean {
  const base = input instanceof Request ? input.headers : undefined;
  return new Headers(init?.headers ?? base).has("range");
}

/** Strictly parse an MNPK/1 header and verify every entry span fits inside totalByteLength. */
export function parseMnpkHeader(buf: ArrayBuffer | Uint8Array, totalByteLength?: number): ParsedMnpkHeader {
  const view = buf instanceof Uint8Array
    ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    : new Uint8Array(buf);
  const byteLength = totalByteLength ?? view.byteLength;
  if (!Number.isSafeInteger(byteLength) || byteLength < view.byteLength || view.byteLength < 16) {
    throw new Error("MNPK header: buffer too short");
  }
  for (let i = 0; i < 8; i += 1) {
    if (view[i] !== MNPK_MAGIC.charCodeAt(i)) throw new Error("MNPK header: bad magic");
  }
  const dv = new DataView(view.buffer, view.byteOffset, view.byteLength);
  const headerPaddedLen = dv.getUint32(8, true);
  const entryCount = dv.getUint32(12, true);
  if (headerPaddedLen < 64 || headerPaddedLen > MAX_HEADER_PADDED_LEN || headerPaddedLen % 4 !== 0) {
    throw new Error("MNPK header: invalid headerPaddedLen");
  }
  const dataBase = 16 + headerPaddedLen;
  if (dataBase > byteLength || dataBase > view.byteLength) {
    throw new Error("MNPK header: header exceeds pack size");
  }
  if (entryCount < 1 || entryCount > MAX_ENTRIES) {
    throw new Error("MNPK header: invalid entryCount");
  }

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(view.subarray(16, dataBase));
  } catch {
    throw new Error("MNPK header: invalid UTF-8");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    throw new Error("MNPK header: invalid JSON");
  }
  if (!isRecord(parsed) || parsed.format !== MNPK_FORMAT || typeof parsed.kind !== "string" || !isRecord(parsed.entries)) {
    throw new Error("MNPK header: invalid header schema");
  }
  const rawEntries = parsed.entries;
  const keys = Object.keys(rawEntries);
  if (keys.length !== entryCount) throw new Error("MNPK header: entryCount mismatch");

  const payloadLength = byteLength - dataBase;
  const entries: Record<string, EntrySpan> = {};
  for (const key of keys) {
    if (!POOL_ASSET_PATH.test(key) && !POOL_MODEL_PATH.test(key)) {
      throw new Error(`MNPK header: disallowed entry key ${key}`);
    }
    const span = rawEntries[key];
    if (!Array.isArray(span) || span.length !== 2 || !isSafeNonnegativeInt(span[0]) || !isSafeNonnegativeInt(span[1])) {
      throw new Error(`MNPK header: invalid span for ${key}`);
    }
    const [offset, length] = span;
    if (length <= 0 || offset > payloadLength || length > payloadLength - offset) {
      throw new Error(`MNPK header: entry out of bounds for ${key}`);
    }
    entries[key] = [offset, length];
  }

  return {
    format: MNPK_FORMAT,
    kind: parsed.kind,
    headerPaddedLen,
    entryCount,
    dataBase,
    byteLength,
    entries,
  };
}

export function mimeForAsset(rel: string): string {
  if (rel.endsWith(".m4a")) return "audio/mp4";
  if (rel.endsWith(".json") || rel.endsWith(".json.gz")) return "application/json";
  if (rel.endsWith(".glsl") || rel.endsWith(".glsl.gz")) return "text/plain";
  if (rel.endsWith(".png")) return "image/png";
  if (rel.endsWith(".webp")) return "image/webp";
  if (rel.endsWith(".jpg") || rel.endsWith(".jpeg")) return "image/jpeg";
  return "application/octet-stream";
}

/** Race a shared promise against one caller's signal without cancelling or rejecting the shared promise. */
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

/* ------------------------- Dedicated IndexedDB store ------------------------- */

let packDbPromise: Promise<IDBDatabase> | null = null;
let packPruneChain: Promise<void> = Promise.resolve();

function isPackIdbAvailable(): boolean {
  try {
    return typeof globalThis.indexedDB !== "undefined" && globalThis.indexedDB !== null;
  } catch {
    return false;
  }
}

function openPackDb(): Promise<IDBDatabase> {
  if (!isPackIdbAvailable()) return Promise.reject(new Error("IndexedDB unavailable"));
  if (packDbPromise) return packDbPromise;
  packDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = globalThis.indexedDB.open(PACK_DB_NAME, PACK_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PACK_STORE)) {
        db.createObjectStore(PACK_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(PACK_INFO_STORE)) {
        db.createObjectStore(PACK_INFO_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        if (packDbPromise) packDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("Failed to open pack DB"));
    request.onblocked = () => {
      // Leave open: another tab may close shortly.
    };
  }).catch((error: unknown) => {
    packDbPromise = null;
    throw error;
  });
  return packDbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
  });
}

async function readPackFromIdb(packUrl: string): Promise<Blob | null> {
  if (!isPackIdbAvailable()) return null;
  try {
    const db = await openPackDb();
    const tx = db.transaction(PACK_STORE, "readonly");
    const record = await requestToPromise<PackRecord | undefined>(tx.objectStore(PACK_STORE).get(packUrl));
    if (!record || !(record.blob instanceof Blob)) return null;
    const now = Date.now();
    void (async () => {
      try {
        const writeTx = db.transaction(PACK_INFO_STORE, "readwrite");
        const infoStore = writeTx.objectStore(PACK_INFO_STORE);
        const info = await requestToPromise<PackInfoRecord | undefined>(infoStore.get(packUrl));
        if (info) {
          infoStore.put({ ...info, lastAccessedAt: now } satisfies PackInfoRecord);
          await waitForTransaction(writeTx);
        }
      } catch {
        // Touch is best-effort.
      }
    })();
    return record.blob;
  } catch {
    return null;
  }
}

async function writePackToIdb(packUrl: string, blob: Blob): Promise<void> {
  if (!isPackIdbAvailable()) return;
  try {
    const db = await openPackDb();
    const now = Date.now();
    const tx = db.transaction([PACK_STORE, PACK_INFO_STORE], "readwrite");
    tx.objectStore(PACK_STORE).put({ key: packUrl, blob } satisfies PackRecord);
    tx.objectStore(PACK_INFO_STORE).put({
      key: packUrl,
      size: blob.size,
      cachedAt: now,
      lastAccessedAt: now,
    } satisfies PackInfoRecord);
    await waitForTransaction(tx);
    packPruneChain = packPruneChain.then(() => prunePackIdb()).catch(() => undefined);
  } catch {
    // Cache write failures (quota/private mode) never fail playback.
  }
}

async function prunePackIdb(): Promise<void> {
  if (!isPackIdbAvailable()) return;
  let budget = PACK_IDB_MAX_BYTES;
  try {
    if (typeof navigator !== "undefined" && navigator.storage) {
      const quota = (await navigator.storage.estimate()).quota;
      if (quota && quota > 0) budget = Math.min(PACK_IDB_MAX_BYTES, Math.floor(quota * PACK_IDB_QUOTA_SHARE));
    }
  } catch {
    // Use default budget.
  }
  try {
    const db = await openPackDb();
    const readTx = db.transaction(PACK_INFO_STORE, "readonly");
    const infos = await requestToPromise<PackInfoRecord[]>(readTx.objectStore(PACK_INFO_STORE).getAll());
    let total = infos.reduce((sum, info) => sum + (Number.isFinite(info.size) ? info.size : 0), 0);
    if (total <= budget) return;
    const sorted = [...infos].sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    const evict: string[] = [];
    const floor = budget * PACK_IDB_PRUNE_TARGET;
    for (const info of sorted) {
      if (total <= floor) break;
      evict.push(info.key);
      total -= info.size;
    }
    if (evict.length === 0) return;
    const writeTx = db.transaction([PACK_STORE, PACK_INFO_STORE], "readwrite");
    const packStore = writeTx.objectStore(PACK_STORE);
    const infoStore = writeTx.objectStore(PACK_INFO_STORE);
    for (const key of evict) {
      packStore.delete(key);
      infoStore.delete(key);
    }
    await waitForTransaction(writeTx);
  } catch {
    // Eviction is best-effort.
  }
}

async function deletePackFromIdb(packUrl: string): Promise<void> {
  if (!isPackIdbAvailable()) return;
  try {
    const db = await openPackDb();
    const tx = db.transaction([PACK_STORE, PACK_INFO_STORE], "readwrite");
    tx.objectStore(PACK_STORE).delete(packUrl);
    tx.objectStore(PACK_INFO_STORE).delete(packUrl);
    await waitForTransaction(tx);
  } catch {
    // Ignore cache deletion errors.
  }
}

/* ------------------------- Memory LRU, semaphore, verified loader ------------------------- */

const packMemCache = new Map<string, LoadedMnpkPack>();
let packMemBytes = 0;
/** Verified cross-pack slices (wire bytes when compatible, else verified uncompressed bytes) keyed by source+target spec. */
const crossSliceCache = new ByteLruCache<{ blob: Blob; contentType: string }>(CROSS_SLICE_CACHE_MAX_BYTES, 4_096);
type PackProgressListener = (loadedBytes: number, expectedSize: number) => void;
interface InFlightPack {
  promise: Promise<LoadedMnpkPack>;
  listeners: Set<PackProgressListener>;
  lastLoaded: number;
}
const inFlightPacks = new Map<string, InFlightPack>();
const failedPacks = new Map<string, number>();

let activeNetworkDownloads = 0;
const networkDownloadWaiters: Array<() => void> = [];

async function acquireNetworkSlot(): Promise<void> {
  if (activeNetworkDownloads < MAX_NETWORK_DOWNLOADS) {
    activeNetworkDownloads += 1;
    return;
  }
  await new Promise<void>((resolve) => networkDownloadWaiters.push(resolve));
  activeNetworkDownloads += 1;
}

function releaseNetworkSlot(): void {
  activeNetworkDownloads = Math.max(0, activeNetworkDownloads - 1);
  const next = networkDownloadWaiters.shift();
  if (next) next();
}

function touchMemCache(packUrl: string, pack: LoadedMnpkPack): void {
  const existing = packMemCache.get(packUrl);
  if (existing) {
    packMemBytes -= existing.byteLength;
    packMemCache.delete(packUrl);
  }
  if (pack.byteLength > PACK_MEM_CACHE_MAX_BYTES) return;
  packMemCache.set(packUrl, pack);
  packMemBytes += pack.byteLength;
  while (packMemBytes > PACK_MEM_CACHE_MAX_BYTES && packMemCache.size > 0) {
    const oldestKey = packMemCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = packMemCache.get(oldestKey)!;
    packMemCache.delete(oldestKey);
    packMemBytes -= oldest.byteLength;
  }
}

function evictMemPack(packUrl: string): void {
  const existing = packMemCache.get(packUrl);
  if (!existing) return;
  packMemCache.delete(packUrl);
  packMemBytes -= existing.byteLength;
}

function loadedFromHeader(blob: Blob, header: ParsedMnpkHeader, size: number, sha256: string): LoadedMnpkPack {
  return {
    blob,
    entries: new Map(Object.entries(header.entries)),
    header,
    dataBase: header.dataBase,
    byteLength: header.byteLength,
    size,
    sha256,
  };
}

function notifyPackProgress(listeners: Set<PackProgressListener> | undefined, loaded: number, expectedSize: number): void {
  if (!listeners || listeners.size === 0) return;
  for (const listener of [...listeners]) {
    try {
      listener(loaded, expectedSize);
    } catch {
      // Progress listeners must never break pack loading.
    }
  }
}

async function readResponseBytesWithProgress(
  res: Response,
  expectedSize: number,
  onProgress?: PackProgressListener,
): Promise<ArrayBuffer> {
  const body = res.body;
  if (!body || typeof body.getReader !== "function") {
    const buf = await res.arrayBuffer();
    onProgress?.(buf.byteLength, expectedSize);
    return buf;
  }
  const reader = body.getReader();
  const out = new Uint8Array(new ArrayBuffer(expectedSize));
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (offset + value.byteLength > expectedSize) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new Error(`MNPK pack exceeded expected size (${offset + value.byteLength} > ${expectedSize})`);
      }
      out.set(value, offset);
      offset += value.byteLength;
      onProgress?.(offset, expectedSize);
    }
  } catch (error) {
    try { await reader.cancel(error); } catch { /* ignore */ }
    throw error;
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  if (offset !== expectedSize) {
    throw new Error(`MNPK pack stream length mismatch: ${offset} != ${expectedSize}`);
  }
  return out.buffer;
}

async function loadPackCore(
  packUrl: string,
  expectedSize: number,
  expectedSha256: string,
  networkFetch: FetchLike,
  signal?: AbortSignal | null,
  onProgress?: PackProgressListener,
): Promise<LoadedMnpkPack> {
  if (signal?.aborted) throw abortError(signal);

  const memHit = packMemCache.get(packUrl);
  if (memHit && memHit.byteLength === expectedSize) {
    touchMemCache(packUrl, memHit);
    onProgress?.(expectedSize, expectedSize);
    return memHit;
  }

  // Check the dedicated IDB cache: read only the fixed prefix first, then the padded JSON header slice.
  const idbBlob = await readPackFromIdb(packUrl);
  if (idbBlob && idbBlob.size === expectedSize) {
    try {
      const prefix = new Uint8Array(await idbBlob.slice(0, 16).arrayBuffer());
      if (prefix.byteLength === 16) {
        const dv = new DataView(prefix.buffer);
        const headerLen = dv.getUint32(8, true);
        const dataBase = 16 + headerLen;
        if (headerLen >= 64 && headerLen <= MAX_HEADER_PADDED_LEN && headerLen % 4 === 0 && dataBase <= expectedSize) {
          const headerBuf = await idbBlob.slice(0, dataBase).arrayBuffer();
          const header = parseMnpkHeader(headerBuf, expectedSize);
          const loaded = loadedFromHeader(idbBlob, header, expectedSize, expectedSha256);
          touchMemCache(packUrl, loaded);
          onProgress?.(expectedSize, expectedSize);
          return loaded;
        }
      }
    } catch {
      // Corrupt or stale IDB entry: fall through to network download.
      void deletePackFromIdb(packUrl);
    }
  }

  if (signal?.aborted) throw abortError(signal);
  await acquireNetworkSlot();
  let buf: ArrayBuffer;
  try {
    const init: RequestInit = {
      method: "GET",
      credentials: "omit",
      redirect: "error",
      signal: signal ?? null,
    };
    const fetchOnce = (url: string) => networkFetch(url, init);
    let res: Response;
    try {
      res = await fetchOnce(packUrl);
      if (res.status >= 500) {
        void res.body?.cancel().catch(() => undefined);
        res = await fetchOnce(pastEdgeCache(packUrl));
      }
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) throw error;
      res = await fetchOnce(pastEdgeCache(packUrl));
    }

    if (res.status !== 200 || res.type === "opaque") {
      throw new Error(`MNPK pack HTTP ${res.status}: ${packUrl}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.toLowerCase().includes("text/html")) {
      throw new Error(`MNPK pack returned HTML: ${packUrl}`);
    }
    const contentLength = res.headers.get("content-length");
    if (contentLength !== null && contentLength !== "" && Number(contentLength) !== expectedSize) {
      throw new Error(`MNPK pack content-length mismatch: ${contentLength} != ${expectedSize}`);
    }
    buf = await readResponseBytesWithProgress(res, expectedSize, onProgress);
  } finally {
    releaseNetworkSlot();
  }

  if (signal?.aborted) throw abortError(signal);
  if (buf.byteLength !== expectedSize) {
    throw new Error(`MNPK pack size mismatch: ${buf.byteLength} != ${expectedSize}`);
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buf);
  const hashHex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hashHex !== expectedSha256.toLowerCase()) {
    throw new Error(`MNPK pack SHA-256 mismatch for ${packUrl}`);
  }

  const header = parseMnpkHeader(buf);
  const blob = new Blob([buf], { type: "application/octet-stream" });
  const loaded = loadedFromHeader(blob, header, expectedSize, expectedSha256);
  touchMemCache(packUrl, loaded);
  onProgress?.(expectedSize, expectedSize);
  await writePackToIdb(packUrl, blob);
  return loaded;
}

/** Load a whole MNPK/1 pack with in-flight coalescing, memory LRU, dedicated IDB cache, and SHA-256 verification. */
export function loadMnpkPackVerified(options: LoadMnpkPackOptions): Promise<LoadedMnpkPack> {
  const { packUrl, expectedSize, expectedSha256, signal, onProgress } = options;
  if (signal?.aborted) return Promise.reject(abortError(signal));
  if (!SHA256_HEX.test(expectedSha256) || !Number.isSafeInteger(expectedSize) || expectedSize < 16) {
    return Promise.reject(new Error(`Invalid expected pack size or SHA-256 for ${packUrl}`));
  }

  let flight = inFlightPacks.get(packUrl);
  if (!flight) {
    const listeners = new Set<PackProgressListener>();
    const flightRef: InFlightPack = { promise: Promise.resolve() as unknown as Promise<LoadedMnpkPack>, listeners, lastLoaded: 0 };
    const networkFetch = options.networkFetch ?? (getNativeFetch() as FetchLike);
    // Shared download is decoupled from any single caller's signal; each caller races its own signal below.
    const promise = loadPackCore(packUrl, expectedSize, expectedSha256, networkFetch, undefined, (loaded, total) => {
      flightRef.lastLoaded = Math.max(flightRef.lastLoaded, loaded);
      notifyPackProgress(listeners, loaded, total);
    }).finally(() => {
      if (inFlightPacks.get(packUrl) === flightRef) inFlightPacks.delete(packUrl);
      listeners.clear();
    });
    flightRef.promise = promise;
    inFlightPacks.set(packUrl, flightRef);
    flight = flightRef;
  }
  if (onProgress) {
    flight.listeners.add(onProgress);
    try {
      onProgress(flight.lastLoaded, expectedSize);
    } catch {
      // Ignore listener errors.
    }
  }
  return raceWithSignal(flight.promise, signal);
}

/** Reset module-level pack runtime caches (for tests or explicit pool refreshes). Does not delete IDB blobs. */
export function resetMnpkPackCaches(): void {
  packMemCache.clear();
  packMemBytes = 0;
  crossSliceCache.clear();
  inFlightPacks.clear();
  failedPacks.clear();
  const dbPromise = packDbPromise;
  packDbPromise = null;
  if (dbPromise) void dbPromise.then((db) => db.close()).catch(() => undefined);
}

/** Clear in-memory state and delete every cached pack from the shared pack IndexedDB database. */
export async function clearMnpkPackCache(): Promise<void> {
  resetMnpkPackCaches();
  if (!isPackIdbAvailable()) return;
  try {
    const db = await openPackDb();
    const tx = db.transaction([PACK_STORE, PACK_INFO_STORE], "readwrite");
    tx.objectStore(PACK_STORE).clear();
    tx.objectStore(PACK_INFO_STORE).clear();
    await waitForTransaction(tx);
  } catch {
    // Cache deletion is best-effort.
  }
}

interface CrossPackSlice {
  blob: Blob;
  contentType: string;
  sourcePackUrl: string;
}

/**
 * Finds `rel` inside an already-loaded, SHA-256-verified in-memory pack other than the cold mapped pack. Bytes are
 * verified against the requesting manifest's `size`/`stored` and the filename SHA-256 before being returned.
 */
async function findCrossPackSlice(
  rel: string,
  excludePackUrl: string,
  expectedSize?: number,
  expectedStored?: number,
): Promise<CrossPackSlice | null> {
  const candidates = [...packMemCache.entries()].reverse();
  for (const [sourcePackUrl, pack] of candidates) {
    if (sourcePackUrl === excludePackUrl) continue;
    const span = pack.entries.get(rel);
    if (!span) continue;
    const [offset, length] = span;
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0
      || offset + length > pack.byteLength - pack.dataBase) continue;

    const memoKey = `${sourcePackUrl}\n${rel}\n${expectedSize ?? "?"}\n${expectedStored ?? "?"}`;
    const cached = crossSliceCache.get(memoKey);
    if (cached) {
      touchMemCache(sourcePackUrl, pack);
      return { ...cached, sourcePackUrl };
    }

    const start = pack.dataBase + offset;
    const slice = pack.blob.slice(start, start + length, mimeForAsset(rel));
    const verified = await verifyCasBodyForRequest({
      body: slice,
      rel,
      ...(expectedSize !== undefined ? { expectedSize } : {}),
      ...(expectedStored !== undefined ? { expectedStored } : {}),
    });
    if (!verified) continue;
    const verifiedBlob = verified.body instanceof Blob
      ? verified.body
      : new Blob([verified.body.slice().buffer as ArrayBuffer], { type: verified.contentType });
    const contentType = verified.decoded ? verified.contentType : mimeForAsset(rel);
    crossSliceCache.set(memoKey, { blob: verifiedBlob, contentType }, verifiedBlob.size);
    touchMemCache(sourcePackUrl, pack);
    return { blob: verifiedBlob, contentType, sourcePackUrl };
  }
  return null;
}

function binarySliceResponse(body: Blob, contentType: string, headers: Record<string, string>): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": contentType,
      "content-length": String(body.size),
      ...headers,
    },
  });
}

/* ------------------------- Session pack fetch wrapper ------------------------- */

/**
 * Generic fetch-compatible wrapper intercepting mapped entry GET requests without Range and serving their wire
 * bytes from verified MNPK/1 packs via Blob.slice. Unmapped, failed, and non-pack requests fall back to `fallback`.
 * Abort signals reject the caller only and never trip the per-pack circuit breaker.
 */
export function createMnpkPackFetch(options: CreateMnpkPackFetchOptions): MnpkPackFetch {
  const rawRoot = options.root.trim();
  let root = "";
  try {
    const parsedRoot = new URL(rawRoot.endsWith("/") ? rawRoot : `${rawRoot}/`);
    if ((parsedRoot.protocol === "https:" || parsedRoot.protocol === "http:")
      && !parsedRoot.username && !parsedRoot.password && !parsedRoot.search && !parsedRoot.hash) {
      root = parsedRoot.href;
    }
  } catch {
    root = "";
  }

  const fallback = options.fallback;
  const networkFetch = options.networkFetch ?? (getNativeFetch() as FetchLike);
  const { kindPriority, isEntryKey } = options;
  const isPackPath = options.isPackPath ?? ((rel: string) => POOL_PACK_PATH.test(rel));
  const skipExtensions = options.skipExtensions ?? DEFAULT_VIDEO_EXTENSIONS;
  const assetToPack = new Map<string, MnpkPackItem>();
  const disposedRef = { current: false };

  const registerMapping = (key: string, item: MnpkPackItem): void => {
    if (!isEntryKey(key)) return;
    const current = assetToPack.get(key);
    if (!current || (kindPriority[item.kind] ?? 0) >= (kindPriority[current.kind] ?? 0)) {
      assetToPack.set(key, item);
    }
  };

  const handlePackLoaded = (item: MnpkPackItem, pack: LoadedMnpkPack): void => {
    for (const key of pack.entries.keys()) registerMapping(key, item);
    options.onPackLoaded?.(item, pack);
  };

  const items = options.items;
  for (const item of items) {
    for (const key of item.provides ?? []) registerMapping(key, item);
  }

  const packFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (disposedRef.current || !root) return fallback(input, init);
    const url = inputUrl(input);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return fallback(input, init);
    }

    options.assertAllowedUrl(parsed.href, root);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" || hasRangeHeader(input, init)) return fallback(input, init);
    if (parsed.search) return fallback(input, init);

    const rootPathname = new URL(root).pathname;
    if (!parsed.pathname.startsWith(rootPathname)) return fallback(input, init);
    let rel: string;
    try {
      rel = decodeURIComponent(parsed.pathname.slice(rootPathname.length));
    } catch {
      return fallback(input, init);
    }
    if (skipExtensions.test(rel)) return fallback(input, init);
    if (!isEntryKey(rel)) return fallback(input, init);

    const item = assetToPack.get(rel);
    if (!item || !isPackPath(item.path)) return fallback(input, init);
    const packUrl = new URL(item.path, root).href;
    options.assertAllowedUrl(packUrl, root);

    const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
    const failedAt = failedPacks.get(packUrl);
    if (failedAt !== undefined) {
      if (Date.now() - failedAt < FAILED_PACK_TTL_MS) return fallback(input, init);
      failedPacks.delete(packUrl);
    }

    try {
      if (signal?.aborted) throw abortError(signal);
      const mappedPackCold = !packMemCache.has(packUrl);

      // Cross-source cache reuse only for content-addressed `assets/` entries (never cross-map mutable manifests).
      if (mappedPackCold && options.preferCrossCache !== false && POOL_ASSET_PATH.test(rel)) {
        try {
          const spec = options.getAssetSpec?.(rel, parsed.href);
          const cross = await findCrossPackSlice(rel, packUrl, spec?.size, spec?.stored);
          if (cross) {
            if (signal?.aborted) throw abortError(signal);
            return binarySliceResponse(cross.blob, cross.contentType, {
              [PACK_SERVED_HEADER_NAME]: cross.sourcePackUrl,
              "x-moenotes-cross-cache": "pack",
            });
          }
          if (options.readLooseCache) {
            const looseHit = await options.readLooseCache(rel, parsed.href);
            if (looseHit) {
              if (signal?.aborted) throw abortError(signal);
              return binarySliceResponse(looseHit.blob, looseHit.contentType, {
                "x-moenotes-cache": "hit",
                "x-moenotes-cross-cache": "loose",
              });
            }
          }
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) throw error;
          // Cache lookup hiccups never trip the pack circuit breaker; continue to the authoritative pack.
        }
      }

      // A cold model pack requested only for its model manifest can avoid pulling tens of MB just for the JSON.
      if (mappedPackCold && options.fetchManifestLoose && POOL_MODEL_PATH.test(rel)) {
        try {
          const looseRes = await fallback(input, init);
          const type = (looseRes.headers.get("content-type") ?? "").toLowerCase();
          if (looseRes.ok && looseRes.status === 200 && !type.includes("text/html")) return looseRes;
          void looseRes.body?.cancel().catch(() => undefined);
        } catch (error) {
          if (isAbortError(error) || signal?.aborted) throw error;
          // Fall through to the authoritative model pack.
        }
      }

      const pack = await loadMnpkPackVerified({
        packUrl,
        expectedSize: item.size,
        expectedSha256: item.sha256,
        networkFetch,
        signal: signal ?? null,
        ...(options.onPackProgress ? { onProgress: (loaded, total) => options.onPackProgress?.(packUrl, loaded, total) } : {}),
      });
      handlePackLoaded(item, pack);
      if (signal?.aborted) throw abortError(signal);
      const span = pack.entries.get(rel);
      if (!span) return fallback(input, init);
      const [offset, length] = span;
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0
        || offset + length > pack.byteLength - pack.dataBase) {
        throw new Error(`Pack slice out of bounds for ${rel}`);
      }
      const start = pack.dataBase + offset;
      const mime = mimeForAsset(rel);
      const piece = pack.blob.slice(start, start + length, mime);
      return new Response(piece, {
        status: 200,
        headers: {
          "content-type": mime,
          "content-length": String(length),
          "x-moenotes-pack": packUrl,
        },
      });
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (signal?.aborted) throw abortError(signal);
      failedPacks.set(packUrl, Date.now());
      evictMemPack(packUrl);
      void deletePackFromIdb(packUrl).catch(() => undefined);
      return fallback(input, init);
    }
  }) as MnpkPackFetch;

  packFetch.warmup = async (signal?: AbortSignal): Promise<void> => {
    if (!root || disposedRef.current) return;
    const dedup = new Map<string, MnpkPackItem>();
    for (const item of items) {
      if (!isPackPath(item.path)) continue;
      const packUrl = new URL(item.path, root).href;
      if (!dedup.has(packUrl)) dedup.set(packUrl, item);
    }
    const queue = [...dedup.values()].sort(
      (a, b) => (kindPriority[a.kind] ?? 0) - (kindPriority[b.kind] ?? 0),
    );
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        if (signal?.aborted || disposedRef.current) return;
        const item = queue[cursor++]!;
        try {
          const packUrl = new URL(item.path, root).href;
          const pack = await loadMnpkPackVerified({
            packUrl,
            expectedSize: item.size,
            expectedSha256: item.sha256,
            networkFetch,
            signal: signal ?? null,
            ...(options.onPackProgress ? { onProgress: (loaded, total) => options.onPackProgress?.(packUrl, loaded, total) } : {}),
          });
          handlePackLoaded(item, pack);
        } catch {
          // Background warmup is best-effort and never trips the session circuit breaker.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(WARMUP_CONCURRENCY, queue.length) }, () => worker()));
  };

  packFetch.dispose = () => {
    disposedRef.current = true;
  };

  return packFetch;
}
