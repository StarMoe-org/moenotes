import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { pastEdgeCache } from "@/lib/cache/edge-retry";
import { assertStoryPoolUrl, normalizedStoryPoolCdn } from "../pool-direct";
import type {
  StoryMediaMap,
  StoryMediaMapPacks,
  StoryPackItem,
  StoryPackKind,
} from "./types";

/**
 * MNPK/1 static pack runtime: verified whole-pack downloads cached in a dedicated IndexedDB database
 * (never moenotes-cache / player-files) plus an in-memory LRU, with zero-copy Blob.slice responses.
 * ournotes-player is untouched: pack interception happens entirely inside a fetch-compatible wrapper.
 */

export const MNPK_MAGIC = "MNPK0001";
export const MNPK_FORMAT = "moenotes.static-pack/1";
export const PACK_DB_NAME = "moenotes-story-packs";
export const PACK_DB_VERSION = 1;

const PACK_STORE = "packs";
const PACK_INFO_STORE = "pack-info";
const MAX_HEADER_PADDED_LEN = 8 * 1024 * 1024;
const MAX_ENTRIES = 20_000;
export const MAX_PACK_SIZE = 64 * 1024 * 1024;
const MIN_PACK_SIZE = 1024;
const MAX_PACK_ITEMS = 256;
const PACK_MEM_CACHE_MAX_BYTES = 128 * 1024 * 1024;
const PACK_IDB_MAX_BYTES = 1024 * 1024 * 1024;
const PACK_IDB_QUOTA_SHARE = 0.4;
const PACK_IDB_PRUNE_TARGET = 0.9;
const FAILED_PACK_TTL_MS = 5 * 60_000;
const MAX_NETWORK_DOWNLOADS = 3;
const WARMUP_CONCURRENCY = 4;

const POOL_ASSET_PATH = /^assets\/[0-9a-f]{64}\.[a-z0-9]+(?:\.gz)?$/;
const POOL_MODEL_PATH = /^models\/[a-z0-9_]+\.json$/;
const POOL_PACK_PATH = /^packs\/[0-9a-f]{64}\.pack$/;
const POOL_MODEL_ID = /^[a-z0-9_]+$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const PACK_KINDS = new Set<StoryPackKind>(["template", "model", "story", "shared"]);
const KIND_PRIORITY: Record<StoryPackKind, number> = { shared: 1, template: 2, story: 3, model: 4 };

type EntrySpan = [number, number];
type JsonRecord = Record<string, unknown>;
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface ParsedMnpkHeader {
  format: typeof MNPK_FORMAT;
  kind: string;
  headerPaddedLen: number;
  entryCount: number;
  dataBase: number;
  byteLength: number;
  entries: Record<string, EntrySpan>;
}

export interface LoadedStoryPack {
  blob: Blob;
  entries: Map<string, EntrySpan>;
  header: ParsedMnpkHeader;
  dataBase: number;
  byteLength: number;
  size: number;
  sha256: string;
}

export interface LoadStoryPackOptions {
  packUrl: string;
  expectedSize: number;
  expectedSha256: string;
  networkFetch?: FetchLike;
  signal?: AbortSignal | null;
}

export interface CreateStoryPackFetchOptions {
  storyPoolCdn: string;
  mediaMap: StoryMediaMap;
  fallback: FetchLike;
  networkFetch?: FetchLike;
}

export interface StoryPackFetch {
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

/** Fail-closed validator for the additive media-map `packs` field. */
export function isValidStoryMediaMapPacks(raw: unknown): raw is StoryMediaMapPacks {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.items) || raw.items.length > MAX_PACK_ITEMS) {
    return false;
  }
  for (const item of raw.items) {
    if (!isRecord(item) || typeof item.kind !== "string" || !PACK_KINDS.has(item.kind as StoryPackKind)) return false;
    if (typeof item.path !== "string" || !POOL_PACK_PATH.test(item.path)) return false;
    if (typeof item.sha256 !== "string" || !SHA256_HEX.test(item.sha256) || item.path.slice(6, 70) !== item.sha256) return false;
    if (typeof item.size !== "number" || !Number.isSafeInteger(item.size) || item.size < MIN_PACK_SIZE || item.size > MAX_PACK_SIZE) {
      return false;
    }
    if (item.kind === "model") {
      if (typeof item.modelId !== "string" || !POOL_MODEL_ID.test(item.modelId)) return false;
      if (item.provides !== undefined) {
        if (!Array.isArray(item.provides) || item.provides.length === 0 || item.provides.length > MAX_ENTRIES) return false;
        if (!item.provides.every((key) => typeof key === "string" && POOL_ASSET_PATH.test(key))) return false;
      }
    } else {
      if (!Array.isArray(item.provides) || item.provides.length === 0 || item.provides.length > MAX_ENTRIES) return false;
      if (!item.provides.every((key) => typeof key === "string" && POOL_ASSET_PATH.test(key))) return false;
    }
  }
  return true;
}

export const isValidPackManifest = isValidStoryMediaMapPacks;

function mimeForAsset(rel: string): string {
  if (rel.endsWith(".m4a")) return "audio/mp4";
  if (rel.endsWith(".json") || rel.endsWith(".json.gz")) return "application/json";
  if (rel.endsWith(".glsl") || rel.endsWith(".glsl.gz")) return "text/plain";
  if (rel.endsWith(".png")) return "image/png";
  if (rel.endsWith(".webp")) return "image/webp";
  if (rel.endsWith(".jpg") || rel.endsWith(".jpeg")) return "image/jpeg";
  return "application/octet-stream";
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
    request.onerror = () => reject(request.error ?? new Error("Failed to open story pack DB"));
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

const packMemCache = new Map<string, LoadedStoryPack>();
let packMemBytes = 0;
const inFlightPacks = new Map<string, Promise<LoadedStoryPack>>();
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

function touchMemCache(packUrl: string, pack: LoadedStoryPack): void {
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

function loadedFromHeader(blob: Blob, header: ParsedMnpkHeader, size: number, sha256: string): LoadedStoryPack {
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

async function loadPackCore(
  packUrl: string,
  expectedSize: number,
  expectedSha256: string,
  networkFetch: FetchLike,
  signal?: AbortSignal | null,
): Promise<LoadedStoryPack> {
  if (signal?.aborted) throw abortError(signal);

  const memHit = packMemCache.get(packUrl);
  if (memHit && memHit.byteLength === expectedSize) {
    touchMemCache(packUrl, memHit);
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
      throw new Error(`Story pack HTTP ${res.status}: ${packUrl}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.toLowerCase().includes("text/html")) {
      throw new Error(`Story pack returned HTML: ${packUrl}`);
    }
    const contentLength = res.headers.get("content-length");
    if (contentLength !== null && contentLength !== "" && Number(contentLength) !== expectedSize) {
      throw new Error(`Story pack content-length mismatch: ${contentLength} != ${expectedSize}`);
    }
    buf = await res.arrayBuffer();
  } finally {
    releaseNetworkSlot();
  }

  if (signal?.aborted) throw abortError(signal);
  if (buf.byteLength !== expectedSize) {
    throw new Error(`Story pack size mismatch: ${buf.byteLength} != ${expectedSize}`);
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buf);
  const hashHex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hashHex !== expectedSha256.toLowerCase()) {
    throw new Error(`Story pack SHA-256 mismatch for ${packUrl}`);
  }

  const header = parseMnpkHeader(buf);
  const blob = new Blob([buf], { type: "application/octet-stream" });
  const loaded = loadedFromHeader(blob, header, expectedSize, expectedSha256);
  touchMemCache(packUrl, loaded);
  await writePackToIdb(packUrl, blob);
  return loaded;
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(abortError(signal));
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { cleanup(); resolve(value); },
      (error) => { cleanup(); reject(error); },
    );
  });
}

/** Load a whole MNPK/1 pack with in-flight coalescing, memory LRU, dedicated IDB cache, and SHA-256 verification. */
export function loadStoryPackVerified(options: LoadStoryPackOptions): Promise<LoadedStoryPack> {
  const { packUrl, expectedSize, expectedSha256, signal } = options;
  if (signal?.aborted) return Promise.reject(abortError(signal));
  if (!SHA256_HEX.test(expectedSha256) || !Number.isSafeInteger(expectedSize) || expectedSize < 16) {
    return Promise.reject(new Error(`Invalid expected pack size or SHA-256 for ${packUrl}`));
  }
  const existingFlight = inFlightPacks.get(packUrl);
  if (existingFlight) return raceWithSignal(existingFlight, signal);

  const networkFetch = options.networkFetch ?? (getNativeFetch() as FetchLike);
  // Shared download is decoupled from any single caller's signal; each caller races its own signal below.
  const promise = loadPackCore(packUrl, expectedSize, expectedSha256, networkFetch, undefined).finally(() => {
    if (inFlightPacks.get(packUrl) === promise) inFlightPacks.delete(packUrl);
  });
  inFlightPacks.set(packUrl, promise);
  return raceWithSignal(promise, signal);
}

/** Reset module-level pack runtime caches (for tests or explicit pool refreshes). Does not delete IDB blobs. */
export function resetStoryPackCaches(): void {
  packMemCache.clear();
  packMemBytes = 0;
  inFlightPacks.clear();
  failedPacks.clear();
  const dbPromise = packDbPromise;
  packDbPromise = null;
  if (dbPromise) void dbPromise.then((db) => db.close()).catch(() => undefined);
}

/* ------------------------- Session pack fetch wrapper ------------------------- */

function registerMapping(
  map: Map<string, StoryPackItem>,
  key: string,
  item: StoryPackItem,
): void {
  const current = map.get(key);
  if (!current || KIND_PRIORITY[item.kind] >= KIND_PRIORITY[current.kind]) {
    map.set(key, item);
  }
}

/**
 * Fetch-compatible wrapper intercepting pool-relative assets/... and models/... GET requests without Range and
 * serving their wire bytes from verified MNPK/1 packs via Blob.slice. Unmapped, failed, and non-pack requests fall
 * back to `fallback` (storyPlayerFetch). Abort signals are never swallowed or treated as pack failures.
 */
export function createStoryPackFetch(options: CreateStoryPackFetchOptions): StoryPackFetch {
  const root = normalizedStoryPoolCdn(options.storyPoolCdn);
  const fallback = options.fallback;
  const networkFetch = options.networkFetch ?? (getNativeFetch() as FetchLike);
  const assetToPack = new Map<string, StoryPackItem>();
  const disposedRef = { current: false };

  const items = options.mediaMap.packs?.items ?? [];
  // Deterministic priority: model > story > template > shared (apply lowest first, setMapping also enforces rank).
  for (const item of items) {
    if (item.kind === "model" && item.modelId) {
      registerMapping(assetToPack, `models/${item.modelId}.json`, item);
      for (const key of item.provides ?? []) registerMapping(assetToPack, key, item);
    } else {
      for (const key of item.provides ?? []) registerMapping(assetToPack, key, item);
    }
  }

  const registerModelPackEntries = (item: StoryPackItem, pack: LoadedStoryPack) => {
    if (item.kind !== "model") return;
    for (const key of pack.entries.keys()) {
      registerMapping(assetToPack, key, item);
    }
  };

  const packFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (disposedRef.current || !root) return fallback(input, init);
    const url = inputUrl(input);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return fallback(input, init);
    }

    // Fail-closed containment: must stay inside storyPoolCdn (which itself must pass isPoolResource).
    assertStoryPoolUrl(parsed.href, root);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" || hasRangeHeader(input, init)) return fallback(input, init);
    if (parsed.search) return fallback(input, init);

    const rootPathname = new URL(root).pathname;
    const rel = decodeURIComponent(parsed.pathname.slice(rootPathname.length));
    if (!rel.startsWith("assets/") && !rel.startsWith("models/")) return fallback(input, init);
    if (/\.(?:webm|mp4)$/i.test(rel)) return fallback(input, init);
    if (!POOL_ASSET_PATH.test(rel) && !POOL_MODEL_PATH.test(rel)) return fallback(input, init);

    const item = assetToPack.get(rel);
    if (!item || !POOL_PACK_PATH.test(item.path)) return fallback(input, init);
    if (!root) return fallback(input, init);
    const packUrl = new URL(item.path, root).href;
    assertStoryPoolUrl(packUrl, root);

    const failedAt = failedPacks.get(packUrl);
    if (failedAt !== undefined) {
      if (Date.now() - failedAt < FAILED_PACK_TTL_MS) return fallback(input, init);
      failedPacks.delete(packUrl);
    }

    try {
      if (init?.signal?.aborted) throw abortError(init.signal);
      const pack = await loadStoryPackVerified({
        packUrl,
        expectedSize: item.size,
        expectedSha256: item.sha256,
        networkFetch,
        signal: init?.signal ?? null,
      });
      registerModelPackEntries(item, pack);
      if (init?.signal?.aborted) throw abortError(init.signal);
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
        },
      });
    } catch (error) {
      if (init?.signal?.aborted || isAbortError(error)) throw error;
      failedPacks.set(packUrl, Date.now());
      evictMemPack(packUrl);
      void deletePackFromIdb(packUrl).catch(() => undefined);
      return fallback(input, init);
    }
  }) as StoryPackFetch;

  packFetch.warmup = async (signal?: AbortSignal): Promise<void> => {
    if (!root || disposedRef.current) return;
    const dedup = new Map<string, StoryPackItem>();
    for (const item of items) {
      const packUrl = new URL(item.path, root).href;
      if (!dedup.has(packUrl)) dedup.set(packUrl, item);
    }
    const order: Record<StoryPackKind, number> = { story: 0, template: 1, model: 2, shared: 3 };
    const queue = [...dedup.values()].sort((a, b) => order[a.kind] - order[b.kind]);
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        if (signal?.aborted || disposedRef.current) return;
        const item = queue[cursor++]!;
        try {
          const packUrl = new URL(item.path, root).href;
          const pack = await loadStoryPackVerified({
            packUrl,
            expectedSize: item.size,
            expectedSha256: item.sha256,
            networkFetch,
            signal: signal ?? null,
          });
          registerModelPackEntries(item, pack);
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
