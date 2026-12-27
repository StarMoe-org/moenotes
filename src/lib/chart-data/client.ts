import { assetConfig, isReleaseResource } from "@/config/assets";
import { cacheConfig } from "@/config/cache";
import { deleteAssetCache, getAssetCache, setAssetCache, type AssetCacheEntry } from "@/lib/cache/asset-cache";
import { getNativeFetch, isAssetCacheBypassed } from "@/lib/cache/cached-fetch";
import { pastEdgeCache } from "@/lib/cache/edge-retry";
import {
  assembleMusicDataFromFacts,
  MUSIC_FACTS_FORMAT,
  MUSIC_MASTER_FORMAT,
  MUSIC_METRICS_FORMAT,
  MusicDataError,
  parseMusicFacts,
  parseMusicMaster,
  parseMusicMetrics,
} from "./facts-adapter";
import type { MusicBuildManifest, MusicMasterSnapshot, MusicFactsDocument, MusicMetricsDocument } from "./facts-types";
import type { DataProvenance, MusicData } from "./types";

export { MUSIC_FACTS_FORMAT, MUSIC_MASTER_FORMAT, MUSIC_METRICS_FORMAT, MusicDataError, parseMusicFacts, parseMusicMaster, parseMusicMetrics };

/** The major version of music-data.json this tool reads; a file of another major version is rejected. */
export const MUSIC_DATA_FORMAT = "nnnotes.music-data/2";
export const MUSIC_DATA_FORMATS: readonly string[] = [MUSIC_DATA_FORMAT, "nnnotes.music-data/1"];

/** Mutable, self-contained snapshots have a short lifetime, independent of release-asset cache policy. */
export const MUSIC_DATA_CACHE_TTL_MS = 5 * 60 * 1000;

interface MusicDataCacheDependencies {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  get: (key: string) => Promise<AssetCacheEntry | null>;
  set: (entry: AssetCacheEntry) => Promise<void>;
  delete: (key: string) => Promise<void>;
  now: () => number;
  bypass: () => boolean;
}

interface FileIntegrity { sha256?: string; bytes?: number }

function validateMusicData(data: unknown): MusicData {
  if (!data || typeof data !== "object" || !("songs" in data) || !Array.isArray(data.songs)) throw new MusicDataError("music-data.json: no songs");
  if ("format" in data && typeof data.format === "string" && ![...MUSIC_DATA_FORMATS, MUSIC_FACTS_FORMAT].includes(data.format)) {
    throw new MusicDataError(`music-data.json: format ${data.format}`);
  }
  return data as MusicData;
}

/** A 4xx, an incompatible format or an allocation failure is the file's own answer; a CORS refusal, a cut-short body or a 5xx may pass. */
const worthRetrying = (error: unknown) => !(error instanceof RangeError) && (!(error instanceof MusicDataError) || /HTTP 5\d\d/.test(error.message));

/** Compact files at a build.json pointer are content-addressed: a corrupt 200 body or 5xx is retried once past the edge; 4xx is the file's answer. */
const compactWorthRetrying = (error: unknown) =>
  !(error instanceof RangeError) && !(error instanceof MusicDataError && /HTTP 4\d\d/.test(error.message));

const isHttp404 = (error: unknown) => error instanceof MusicDataError && /HTTP 404\b/.test(error.message);
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const abortError = () => new DOMException("The operation was aborted.", "AbortError");
const throwIfAborted = (signal?: AbortSignal) => { if (signal?.aborted) throw signal.reason ?? abortError(); };

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new MusicDataError("SHA-256 verification is unavailable");
  return [...new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes))].map((v) => v.toString(16).padStart(2, "0")).join("");
}

async function verifyIntegrity(bytes: ArrayBuffer, expected: FileIntegrity | undefined, label: string): Promise<void> {
  if (!expected) return;
  if (expected.bytes !== undefined && bytes.byteLength !== expected.bytes) throw new MusicDataError(`${label}: expected ${expected.bytes} bytes, got ${bytes.byteLength}`);
  if (expected.sha256 !== undefined && await sha256Hex(bytes) !== expected.sha256.toLowerCase()) throw new MusicDataError(`${label}: SHA-256 mismatch`);
}

/** A caller can leave a shared load without cancelling the other readers or losing its eventual cache entry. */
function forCaller<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task;
  const reason = () => signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
  if (signal.aborted) return Promise.reject(reason());
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener("abort", abort); reject(reason()); };
    signal.addEventListener("abort", abort, { once: true });
    task.then(value => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(reason());
      else resolve(value);
    }, error => { signal.removeEventListener("abort", abort); reject(error); });
  });
}

function resolveDependencies(overrides: Partial<MusicDataCacheDependencies>): MusicDataCacheDependencies {
  return {
    fetch: (url, init) => getNativeFetch()(url, init),
    get: getAssetCache, set: setAssetCache, delete: deleteAssetCache,
    now: Date.now, bypass: isAssetCacheBypassed, ...overrides,
  };
}

interface JsonDocumentLoaderOptions<T> {
  formatTag: string;
  label: string;
  validate(raw: unknown): T;
  retryCorrupt?: boolean;
}

/** Generic cached JSON document loader with isolated IndexedDB namespaces, in-flight dedup and one edge-cache bypass retry. */
function createJsonDocumentLoader<T>(options: JsonDocumentLoaderOptions<T>, overrides: Partial<MusicDataCacheDependencies>) {
  const { formatTag, label, validate, retryCorrupt = false } = options;
  const dependencies = resolveDependencies(overrides);
  const canRetry = retryCorrupt ? compactWorthRetrying : worthRetrying;
  const parsed = new Map<string, { data: T; expiresAt: number }>();
  const inFlight = new Map<string, Promise<T>>();
  const remember = (url: string, data: T, expiresAt: number) => {
    parsed.delete(url);
    parsed.set(url, { data, expiresAt });
    while (parsed.size > 2) parsed.delete(parsed.keys().next().value!);
  };
  const readOnce = async (target: string, integrity?: FileIntegrity): Promise<{ response: Response; blob: Blob; data: T }> => {
    // Do not give a shared fetch one reader's signal. Bypass also avoids the global release-asset wrapper.
    const response = await dependencies.fetch(target, { credentials: "omit", headers: { Accept: "application/json" }, ...(assetConfig.releaseRoot ? { redirect: "error" } : {}) });
    if (!response.ok) {
      // The edge's answer is not the file's: drop the body before a retry asks the origin.
      void response.body?.cancel().catch(() => undefined);
      throw new MusicDataError(`${label}: HTTP ${response.status}`);
    }
    const bytes = await response.arrayBuffer();
    await verifyIntegrity(bytes, integrity, label);
    const blob = new Blob([bytes], { type: "application/json" });
    return { response, blob, data: validate(JSON.parse(new TextDecoder().decode(bytes))) };
  };
  const network = async (url: string, key: string, cache: boolean, integrity?: FileIntegrity): Promise<T> => {
    let read: { response: Response; blob: Blob; data: T };
    try {
      read = await readOnce(url, integrity);
    } catch (error) {
      if (!canRetry(error)) {
        if (retryCorrupt && !(error instanceof MusicDataError)) throw new MusicDataError(`${label}: ${errorMessage(error)}`);
        throw error;
      }
      try {
        read = await readOnce(pastEdgeCache(url), integrity);
      } catch (retryError) {
        if (retryCorrupt && !(retryError instanceof MusicDataError)) throw new MusicDataError(`${label}: ${errorMessage(retryError)}`);
        throw retryError;
      }
    }
    const { response, blob, data } = read;
    if (cache && !dependencies.bypass()) {
      const now = dependencies.now(), expiresAt = now + MUSIC_DATA_CACHE_TTL_MS;
      remember(url, data, expiresAt);
      if (blob.size <= cacheConfig.assets.maxResponseBytes) {
        void Promise.resolve().then(() => dependencies.set({ key, url, blob, contentType: "application/json", size: blob.size,
          status: response.status, statusText: response.statusText, headers: { "content-type": "application/json", "content-length": String(blob.size) },
          cachedAt: now, lastAccessedAt: now, expiresAt, staleUntil: expiresAt })).catch(() => undefined);
      }
    }
    return data;
  };
  const load = async (url: string, key: string, integrity?: FileIntegrity): Promise<T> => {
    let cached: AssetCacheEntry | null = null;
    try { cached = await dependencies.get(key); } catch { /* Unavailable/private storage falls back to the network. */ }
    if (dependencies.bypass()) return network(url, key, false, integrity);
    if (cached) {
      const now = dependencies.now(), expiresAt = Math.min(cached.expiresAt, cached.cachedAt + MUSIC_DATA_CACHE_TTL_MS);
      if (cached.key === key && cached.url === url && cached.status >= 200 && cached.status < 300 && cached.cachedAt <= now && expiresAt > now) {
        try {
          const raw = JSON.parse(await cached.blob.text());
          if (integrity?.bytes !== undefined || integrity?.sha256 !== undefined) {
            await verifyIntegrity(await cached.blob.arrayBuffer(), integrity, label);
          }
          const data = validate(raw);
          if (dependencies.bypass()) return network(url, key, false, integrity);
          if (expiresAt > dependencies.now()) { remember(url, data, expiresAt); return data; }
        } catch { /* A corrupt or incompatible snapshot must never prevent a fresh retry. */ }
      }
      if (dependencies.bypass()) return network(url, key, false, integrity);
      try { await dependencies.delete(key); } catch { /* Best-effort cleanup; a good response can replace it. */ }
    }
    return network(url, key, true, integrity);
  };
  return (source: string, signal?: AbortSignal, integrity?: FileIntegrity): Promise<T> => {
    if (signal?.aborted) return Promise.reject(signal.reason ?? abortError());
    const address = new URL(source, typeof window === "undefined" ? undefined : window.location.href);
    address.hash = "";
    const url = address.href, key = `chart-data:${formatTag}:${url}`;
    if (dependencies.bypass()) return forCaller(network(url, key, false, integrity), signal);
    const memory = parsed.get(url);
    if (memory && memory.expiresAt > dependencies.now()) return forCaller(Promise.resolve(memory.data), signal);
    parsed.delete(url);
    let task = inFlight.get(url);
    if (!task) {
      const pending = load(url, key, integrity).finally(() => { if (inFlight.get(url) === pending) inFlight.delete(url); });
      inFlight.set(url, pending);
      task = pending;
    }
    return forCaller(task, signal);
  };
}

/** Parsed snapshots are local to one page; separate pages share only the persisted body. */
export function createMusicDataLoader(overrides: Partial<MusicDataCacheDependencies> = {}) {
  return createJsonDocumentLoader<MusicData>({ formatTag: MUSIC_DATA_FORMAT, label: "music-data.json", validate: validateMusicData }, overrides);
}

const loadMusicData = createMusicDataLoader();

/** Read one validated snapshot; fresh page loads share its persisted body for five minutes. */
export async function fetchMusicData(signal?: AbortSignal, site = assetConfig.musicDataSite): Promise<MusicData> {
  const url = `${site}/music-data.json`;
  if (!isReleaseResource(url)) throw new MusicDataError("Music data is outside the configured release");
  const data = await loadMusicData(url, signal);
  if (assetConfig.releaseRoot && data.replay && !isReleaseResource(new URL(data.replay.manifestUrl, url).href)) {
    throw new MusicDataError("Replay manifest is outside the configured release");
  }
  return data;
}

// ---------------------------------------------------------------- compact dual-read loaders

interface BuildCacheState {
  inFlight: Map<string, Promise<MusicBuildManifest | null>>;
  cached: Map<string, { manifest: MusicBuildManifest; expiresAt: number }>;
}

const createBuildCacheState = (): BuildCacheState => ({ inFlight: new Map(), cached: new Map() });
const sharedBuildCacheState = createBuildCacheState();

const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function compactPointer(value: unknown): { file: string; sha256?: string; bytes?: number } | null {
  if (!isPlainObject(value) || typeof value.file !== "string" || !value.file) return null;
  return {
    file: value.file,
    ...(typeof value.sha256 === "string" ? { sha256: value.sha256 } : {}),
    ...(typeof value.bytes === "number" && Number.isFinite(value.bytes) ? { bytes: value.bytes } : {}),
  };
}

const musicContractMode = (): "auto" | "legacy" =>
  process.env.PUBLIC_MUSIC_DATA_CONTRACT === "legacy" ? "legacy" : "auto";

/** Snapshot identity of a `build.json` marker; null when required region / master version provenance is absent. */
function snapshotProvenance(build: MusicBuildManifest): { region: string; client?: DataProvenance["client"]; masterVersion: string; deckCommit?: string } | null {
  const p = build.provenance;
  if (!isPlainObject(p)) return null;
  const nestedMaster = isPlainObject((p as Record<string, unknown>).master) ? (p as Record<string, unknown>).master as Record<string, unknown> : undefined;
  const masterVersion = typeof p.masterVersion === "string" && p.masterVersion ? p.masterVersion
    : typeof nestedMaster?.version === "string" && nestedMaster.version ? nestedMaster.version : undefined;
  if (typeof p.region !== "string" || !p.region || !masterVersion) return null;
  const prov = p as Record<string, unknown>;
  return {
    region: p.region,
    ...(prov.client !== undefined ? { client: prov.client as DataProvenance["client"] } : {}),
    masterVersion,
    ...(typeof p.deckCommit === "string" && p.deckCommit ? { deckCommit: p.deckCommit } : {}),
  };
}

function createBuildReader(overrides: Partial<MusicDataCacheDependencies>, state: BuildCacheState) {
  const dependencies = resolveDependencies(overrides);
  return async (buildUrl: string, signal?: AbortSignal): Promise<MusicBuildManifest | null> => {
    throwIfAborted(signal);
    if (!isReleaseResource(buildUrl)) throw new MusicDataError("Music data is outside the configured release");
    if (!dependencies.bypass()) {
      const hit = state.cached.get(buildUrl);
      if (hit && hit.expiresAt > dependencies.now()) return hit.manifest;
    }
    // Coalesce concurrent build.json readers even during cache bypass (only settled results bypass the cache).
    const pending = state.inFlight.get(buildUrl);
    if (pending) return forCaller(pending, signal);
    const task = (async (): Promise<MusicBuildManifest | null> => {
      try {
        const response = await dependencies.fetch(buildUrl, {
          credentials: "omit", cache: "no-cache", headers: { Accept: "application/json" },
          ...(assetConfig.releaseRoot ? { redirect: "error" } : {}),
        });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          return null;
        }
        const parsed: unknown = JSON.parse(new TextDecoder().decode(await response.arrayBuffer()));
        if (!isPlainObject(parsed)) return null;
        const manifest = parsed as MusicBuildManifest;
        if (!dependencies.bypass()) {
          state.cached.delete(buildUrl);
          state.cached.set(buildUrl, { manifest, expiresAt: dependencies.now() + MUSIC_DATA_CACHE_TTL_MS });
          while (state.cached.size > 4) state.cached.delete(state.cached.keys().next().value!);
        }
        return manifest;
      } catch {
        // Pointer fetch failure, CORS or invalid JSON falls back to the legacy snapshot.
        // Never abort the shared in-flight task with one caller's signal; forCaller(task, signal) handles per-caller abort.
        return null;
      }
    })().finally(() => { if (state.inFlight.get(buildUrl) === task) state.inFlight.delete(buildUrl); });
    state.inFlight.set(buildUrl, task);
    return forCaller(task, signal);
  };
}

function createLegacyLoader(overrides: Partial<MusicDataCacheDependencies>) {
  const load = createMusicDataLoader(overrides);
  return async (signal: AbortSignal | undefined, site: string): Promise<MusicData> => {
    const url = `${site}/music-data.json`;
    if (!isReleaseResource(url)) throw new MusicDataError("Music data is outside the configured release");
    const data = await load(url, signal);
    if (assetConfig.releaseRoot && data.replay && !isReleaseResource(new URL(data.replay.manifestUrl, url).href)) {
      throw new MusicDataError("Replay manifest is outside the configured release");
    }
    return data;
  };
}

export interface MusicCompactLoaderOptions extends Partial<MusicDataCacheDependencies> {
  /** Optional custom build cache state (defaults to an instance-local cache). */
  buildCache?: BuildCacheState;
}

/**
 * Dual-read loader for `ChartDataTool`: tries `<site>/build.json` -> compact facts + master sidecars and assembles
 * a full `MusicData` atomically; falls back cleanly to legacy `music-data.json` when compact pointers are absent.
 */
export function createMusicFactsLoader(overrides: MusicCompactLoaderOptions = {}) {
  const buildState = overrides.buildCache ?? createBuildCacheState();
  const readBuild = createBuildReader(overrides, buildState);
  const loadLegacy = createLegacyLoader(overrides);
  const loadFacts = createJsonDocumentLoader<MusicFactsDocument>(
    { formatTag: MUSIC_FACTS_FORMAT, label: "music-facts.json", validate: parseMusicFacts, retryCorrupt: true }, overrides);
  const loadMaster = createJsonDocumentLoader<MusicMasterSnapshot>(
    { formatTag: MUSIC_MASTER_FORMAT, label: "music-master.json", validate: parseMusicMaster, retryCorrupt: true }, overrides);
  const loadLegacyView = (signal?: AbortSignal, site?: string) => {
    const targetSite = site ?? assetConfig.musicDataSite;
    return loadLegacy(signal, targetSite);
  };

  const view = async (signal?: AbortSignal, site: string = assetConfig.musicDataSite): Promise<MusicData> => {
    throwIfAborted(signal);
    if (musicContractMode() === "legacy") return loadLegacyView(signal, site);
    const buildUrl = `${site}/build.json`;
    if (!isReleaseResource(buildUrl)) throw new MusicDataError("Music data is outside the configured release");
    let build: MusicBuildManifest | null;
    try { build = await readBuild(buildUrl, signal); }
    catch (error) {
      throwIfAborted(signal);
      if (error instanceof MusicDataError && /outside the configured release/.test(error.message)) throw error;
      return loadLegacyView(signal, site);
    }
    if (!build) return loadLegacyView(signal, site);
    const factsPtr = compactPointer(build.facts), masterPtr = compactPointer(build.master);
    const provenance = snapshotProvenance(build);
    if (!factsPtr || !masterPtr || !provenance) return loadLegacyView(signal, site);
    if (build.replay != null && (typeof build.replay !== "object" || typeof build.replay.manifestUrl !== "string")) {
      return loadLegacyView(signal, site);
    }

    let factsUrl: string, masterUrl: string;
    try {
      factsUrl = new URL(factsPtr.file, buildUrl).href;
      masterUrl = new URL(masterPtr.file, buildUrl).href;
    } catch {
      throw new MusicDataError("Compact music pointer has an invalid URL");
    }
    if (!isReleaseResource(factsUrl) || !isReleaseResource(masterUrl)) {
      throw new MusicDataError("Compact music document is outside the configured release");
    }

    let facts: MusicFactsDocument, master: MusicMasterSnapshot;
    try {
      [facts, master] = await Promise.all([
        loadFacts(factsUrl, signal, factsPtr),
        loadMaster(masterUrl, signal, masterPtr),
      ]);
    } catch (error) {
      throwIfAborted(signal);
      if (isHttp404(error)) return loadLegacyView(signal, site);
      if (error instanceof MusicDataError) throw error;
      throw new MusicDataError(`music-facts.json: ${errorMessage(error)}`);
    }

    const data = assembleMusicDataFromFacts(facts, master, {
      buildUrl,
      ...(build.replay ? { replay: build.replay } : {}),
      provenance,
    });
    if (data.replay && !isReleaseResource(data.replay.manifestUrl)) {
      throw new MusicDataError("Replay manifest is outside the configured release");
    }
    return data;
  };
  return (signal?: AbortSignal, site?: string) => view(signal, site);
}

/** Dual-read loader for chart metrics: `<site>/build.json` `metrics` pointer -> `MusicMetricsDocument`, else legacy `MusicData`. */
export function createMusicMetricsLoader(overrides: MusicCompactLoaderOptions = {}) {
  const buildState = overrides.buildCache ?? createBuildCacheState();
  const readBuild = createBuildReader(overrides, buildState);
  const loadLegacy = createLegacyLoader(overrides);
  const loadMetrics = createJsonDocumentLoader<MusicMetricsDocument>(
    { formatTag: MUSIC_METRICS_FORMAT, label: "music-metrics.json", validate: parseMusicMetrics, retryCorrupt: true }, overrides);

  const load = async (signal?: AbortSignal, site: string = assetConfig.musicDataSite): Promise<MusicMetricsDocument | MusicData> => {
    throwIfAborted(signal);
    if (musicContractMode() === "legacy") return loadLegacy(signal, site);
    const buildUrl = `${site}/build.json`;
    if (!isReleaseResource(buildUrl)) throw new MusicDataError("Music data is outside the configured release");
    let build: MusicBuildManifest | null;
    try { build = await readBuild(buildUrl, signal); }
    catch (error) {
      throwIfAborted(signal);
      if (error instanceof MusicDataError && /outside the configured release/.test(error.message)) throw error;
      return loadLegacy(signal, site);
    }
    if (!build) return loadLegacy(signal, site);
    const metricsPtr = compactPointer(build.metrics);
    if (!metricsPtr) return loadLegacy(signal, site);

    let metricsUrl: string;
    try { metricsUrl = new URL(metricsPtr.file, buildUrl).href; }
    catch { throw new MusicDataError("Compact metrics pointer has an invalid URL"); }
    if (!isReleaseResource(metricsUrl)) throw new MusicDataError("Compact metrics document is outside the configured release");

    try {
      return await loadMetrics(metricsUrl, signal, metricsPtr);
    } catch (error) {
      throwIfAborted(signal);
      if (isHttp404(error)) return loadLegacy(signal, site);
      if (error instanceof MusicDataError) throw error;
      throw new MusicDataError(`music-metrics.json: ${errorMessage(error)}`);
    }
  };
  return (signal?: AbortSignal, site?: string) => load(signal, site);
}

const defaultFactsLoader = createMusicFactsLoader({ buildCache: sharedBuildCacheState });
const defaultMetricsLoader = createMusicMetricsLoader({ buildCache: sharedBuildCacheState });

/** Top-level entry for `ChartDataTool` (respects `PUBLIC_MUSIC_DATA_CONTRACT=legacy`). */
export function fetchMusicFactsView(signal?: AbortSignal, site = assetConfig.musicDataSite): Promise<MusicData> {
  return defaultFactsLoader(signal, site);
}

/** Top-level entry for `useChartMetrics` (respects `PUBLIC_MUSIC_DATA_CONTRACT=legacy`). */
export function fetchMusicMetricsPayload(signal?: AbortSignal, site = assetConfig.musicDataSite): Promise<MusicMetricsDocument | MusicData> {
  return defaultMetricsLoader(signal, site);
}

/**
 * Transport only. The replay bridge verifies the exact manifest SHA, size and snapshot identity. The replay runtime
 * (manifest, deck data, engine JS and WASM) is read from the same bucket as the music data, so it gets the same one
 * read past the CDN cache; the SHA-256 still decides what the engine sees.
 */
export async function fetchMusicReplayResource(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (!isReleaseResource(url)) throw new MusicDataError("Replay resource is outside the configured release");
  try { return await readReplayResource(url, signal); }
  catch (error) {
    if (signal?.aborted || !worthRetrying(error)) throw error;
    return readReplayResource(pastEdgeCache(url), signal);
  }
}
async function readReplayResource(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: "omit", signal: signal ?? null, ...(assetConfig.releaseRoot ? { redirect: "error" } : {}) });
  if (!response.ok) {
    // The edge's answer is not the file's: drop the body before a retry asks the origin.
    void response.body?.cancel().catch(() => undefined);
    throw new MusicDataError(`Replay resource: HTTP ${response.status}`);
  }
  return response.arrayBuffer();
}
