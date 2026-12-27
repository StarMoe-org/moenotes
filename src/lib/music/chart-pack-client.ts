import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { getPlayerAssetSpec, readCachedPlayerFile } from "@/lib/cache/player-files";
import {
  MAX_PACK_SIZE,
  MIN_PACK_SIZE,
  POOL_ASSET_PATH,
  createMnpkPackFetch,
  raceWithSignal,
  type FetchLike,
} from "@/lib/packs/mnpk";

/**
 * Optional MNPK/1 packs published on the chart-site CDN (`packs.json` + `packs/<sha256>.pack`).
 * Packs are purely additive: a missing/invalid index, missing/corrupt pack, or disabled flag falls back to loose CAS
 * assets through the caller's `fallbackFetch` (IndexedDB-backed player file cache). Manifests stay loose and unchanged.
 */

export const CHART_PACK_INDEX_FORMAT = "moenotes.chart-pack-index/1";

const PACK_PATH_RE = /^packs\/[0-9a-f]{64}\.pack$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const CHART_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MODEL_ID_RE = /^[a-z0-9_]+$/;
const VIDEO_EXTENSIONS = /\.(?:webm|mp4)$/i;
const MAX_PROVIDES_PER_PACK = 20_000;

const INDEX_ITEM_KINDS: ReadonlySet<string> = new Set(["chart-shared", "chart-band"]);
const CHART_DIFF_KINDS: ReadonlySet<string> = new Set(["chart-diff"]);
const MODEL_SHARED_KINDS: ReadonlySet<string> = new Set(["model-shared"]);
const MODEL_KINDS: ReadonlySet<string> = new Set(["model"]);

const CHART_KIND_PRIORITY: Readonly<Record<string, number>> = {
  "chart-shared": 1,
  "chart-band": 2,
  "chart-diff": 3,
};
const MODEL_KIND_PRIORITY: Readonly<Record<string, number>> = {
  "model-shared": 1,
  model: 2,
};

type JsonRecord = Record<string, unknown>;

export interface ChartPackItem {
  kind: "chart-shared" | "chart-band" | "chart-diff" | "model-shared" | "model";
  path: string;
  size: number;
  sha256: string;
  provides: string[];
  band?: number;
}

export interface ChartPackIndex {
  format: typeof CHART_PACK_INDEX_FORMAT;
  version: 1;
  items: ChartPackItem[];
  charts: Record<string, ChartPackItem[]>;
  modelShared: ChartPackItem[];
  models: Record<string, ChartPackItem[]>;
}

export interface GetChartPackIndexOptions {
  signal?: AbortSignal | null;
  /** Fetcher used for packs.json (defaults to native fetch). */
  metadataFetch?: FetchLike;
}

export interface ChartPackFetchOptions {
  signal?: AbortSignal | null;
  /** Fetcher used for packs.json. */
  metadataFetch?: FetchLike;
  /** Fetcher used for whole .pack downloads (defaults to native fetch, never fallbackFetch). */
  networkFetch?: FetchLike;
}

export interface ChartPackFetchSession {
  fetch: typeof fetch;
  dispose(): void;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonnegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Optional client kill switch: disabled ONLY when PUBLIC_CHART_PACKS is "0" or "false" (case-insensitive). */
export function isChartPacksEnabled(): boolean {
  const raw = process.env.PUBLIC_CHART_PACKS;
  if (raw === undefined) return true;
  const value = raw.trim().toLowerCase();
  return value !== "0" && value !== "false";
}

function isValidPackItem(
  value: unknown,
  allowedKinds: ReadonlySet<string>,
  allowBand: boolean,
): value is ChartPackItem {
  if (!isRecord(value) || typeof value.kind !== "string" || !allowedKinds.has(value.kind)) return false;
  if (value.band !== undefined && (!allowBand || !isNonnegativeSafeInt(value.band))) return false;
  if (typeof value.path !== "string" || !PACK_PATH_RE.test(value.path)) return false;
  if (typeof value.sha256 !== "string" || !SHA256_HEX.test(value.sha256) || value.path.slice(6, 70) !== value.sha256) return false;
  if (typeof value.size !== "number" || !Number.isSafeInteger(value.size) || value.size < MIN_PACK_SIZE || value.size > MAX_PACK_SIZE) {
    return false;
  }
  if (!Array.isArray(value.provides) || value.provides.length === 0 || value.provides.length > MAX_PROVIDES_PER_PACK) return false;
  return value.provides.every((key) =>
    typeof key === "string" && POOL_ASSET_PATH.test(key) && !VIDEO_EXTENSIONS.test(key));
}

function isValidItemList(value: unknown, allowedKinds: ReadonlySet<string>, allowBand: boolean): value is ChartPackItem[] {
  return Array.isArray(value) && value.every((item) => isValidPackItem(item, allowedKinds, allowBand));
}

/** Strict fail-closed validator for `packs.json`. */
export function isValidChartPackIndex(raw: unknown): raw is ChartPackIndex {
  if (!isRecord(raw) || raw.format !== CHART_PACK_INDEX_FORMAT || raw.version !== 1) return false;
  if (!isValidItemList(raw.items, INDEX_ITEM_KINDS, true)) return false;
  if (!isValidItemList(raw.modelShared, MODEL_SHARED_KINDS, false)) return false;
  if (!isRecord(raw.charts) || !isRecord(raw.models)) return false;
  for (const [chartKey, items] of Object.entries(raw.charts)) {
    if (!CHART_KEY_RE.test(chartKey) || !isValidItemList(items, CHART_DIFF_KINDS, false)) return false;
  }
  for (const [modelId, items] of Object.entries(raw.models)) {
    if (!MODEL_ID_RE.test(modelId) || !isValidItemList(items, MODEL_KINDS, false)) return false;
  }
  return true;
}

/** Normalize a plain HTTP(S) site root to end with exactly one `/` (rejects credentials, query, and hash). */
export function normalizeChartSiteRoot(siteRoot: string): string {
  const raw = siteRoot.trim();
  if (!raw) throw new Error("chart-site root is required");
  const url = new URL(raw.endsWith("/") ? raw : `${raw}/`);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.search || url.hash) {
    throw new Error("chart-site root must be a plain HTTP(S) URL without credentials, query, or fragment");
  }
  const decodedPath = decodeURIComponent(url.pathname);
  if (decodedPath.includes("\\") || decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error("chart-site root contains traversal segments");
  }
  return url.href;
}

/** Fail-closed containment check: URL must stay inside the chart-site root with no dot-segments. */
export function assertChartSiteUrl(url: string, root: string): URL {
  const normalizedRoot = normalizeChartSiteRoot(root);
  const parsed = new URL(url);
  const rootUrl = new URL(normalizedRoot);
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:")
    || parsed.username || parsed.password
    || parsed.origin !== rootUrl.origin
    || !parsed.href.startsWith(normalizedRoot)
    || !parsed.pathname.startsWith(rootUrl.pathname)) {
    throw new Error(`URL escapes chart-site root: ${url}`);
  }
  const decodedPath = decodeURIComponent(parsed.pathname);
  if (decodedPath.includes("\\") || decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error(`URL contains traversal segments: ${url}`);
  }
  return parsed;
}

const indexCache = new Map<string, Promise<ChartPackIndex | null>>();

/** Clear the per-siteRoot `packs.json` memo cache (for tests or explicit release refreshes). */
export function resetChartPackIndexCache(): void {
  indexCache.clear();
}

function abortError(signal?: AbortSignal | null): unknown {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

/**
 * Load and validate `packs.json` once per normalized site root. Any absence, HTTP error, bad JSON, schema failure,
 * or network failure resolves to `null` (loose CAS fallback). A caller's signal races the shared flight without
 * aborting or poisoning it (Strict Mode mount 1 aborting never breaks mount 2).
 */
export function getChartPackIndex(siteRoot: string, options: GetChartPackIndexOptions = {}): Promise<ChartPackIndex | null> {
  const root = normalizeChartSiteRoot(siteRoot);
  const { signal } = options;
  if (signal?.aborted) return Promise.reject(abortError(signal));
  const existing = indexCache.get(root);
  if (existing) return raceWithSignal(existing, signal);

  const metadataFetch = options.metadataFetch ?? (getNativeFetch() as FetchLike);
  const url = new URL("packs.json", root).href;
  const promise = (async (): Promise<ChartPackIndex | null> => {
    try {
      const response = await metadataFetch(url, {
        method: "GET",
        credentials: "omit",
        redirect: "error",
        headers: { Accept: "application/json" },
      });
      if (!response.ok || response.type === "opaque") {
        void response.body?.cancel().catch(() => undefined);
        return null;
      }
      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        return null;
      }
      return isValidChartPackIndex(raw) ? raw : null;
    } catch {
      return null;
    }
  })();

  indexCache.set(root, promise);
  return raceWithSignal(promise, signal);
}

function looseSession(fallbackFetch: typeof fetch): ChartPackFetchSession {
  return { fetch: fallbackFetch, dispose: () => {} };
}

interface ParsedManifestRef {
  siteRoot: string;
  key: string;
}

function parseManifestRef(manifestUrl: string, subdir: "charts" | "models", keyRe: RegExp): ParsedManifestRef | null {
  try {
    const base = typeof window !== "undefined" ? window.location.href : undefined;
    const manifest = new URL(manifestUrl, base);
    if ((manifest.protocol !== "https:" && manifest.protocol !== "http:")
      || manifest.username || manifest.password || manifest.search || manifest.hash) {
      return null;
    }
    const siteRoot = normalizeChartSiteRoot(new URL("../", manifest).href);
    const rel = manifest.href.slice(siteRoot.length);
    const match = new RegExp(`^${subdir}/([^/]+)\\.json$`).exec(rel);
    if (!match || !keyRe.test(match[1]!)) return null;
    if (rel !== `${subdir}/${match[1]!}.json`) return null;
    return { siteRoot, key: match[1]! };
  } catch {
    return null;
  }
}

function wrapPackSession(packFetch: ReturnType<typeof createMnpkPackFetch>): ChartPackFetchSession {
  return {
    fetch: packFetch as unknown as typeof fetch,
    dispose: () => packFetch.dispose(),
  };
}

/** Pack fetch session for `charts/<chartKey>.json`; manifest, loose BGM/jacket, and failed packs use `fallbackFetch`. */
export async function createChartPackFetchForChart(
  manifestUrl: string,
  fallbackFetch: typeof fetch,
  options: ChartPackFetchOptions = {},
): Promise<ChartPackFetchSession> {
  if (!isChartPacksEnabled()) return looseSession(fallbackFetch);
  const ref = parseManifestRef(manifestUrl, "charts", CHART_KEY_RE);
  if (!ref) return looseSession(fallbackFetch);

  const index = await getChartPackIndex(ref.siteRoot, {
    signal: options.signal ?? null,
    ...(options.metadataFetch ? { metadataFetch: options.metadataFetch } : {}),
  });
  if (!index) return looseSession(fallbackFetch);

  const chartItems = Object.hasOwn(index.charts, ref.key) ? index.charts[ref.key] ?? [] : [];
  const items = [...index.items, ...chartItems];
  if (items.length === 0) return looseSession(fallbackFetch);

  return wrapPackSession(createMnpkPackFetch({
    root: ref.siteRoot,
    items,
    kindPriority: CHART_KIND_PRIORITY,
    fallback: fallbackFetch,
    networkFetch: options.networkFetch ?? (getNativeFetch() as FetchLike),
    assertAllowedUrl: (url, root) => { assertChartSiteUrl(url, root); },
    isEntryKey: (rel) => POOL_ASSET_PATH.test(rel),
    skipExtensions: VIDEO_EXTENSIONS,
    readLooseCache: readCachedPlayerFile,
    getAssetSpec: (_rel, url) => getPlayerAssetSpec(url),
  }));
}

/** Pack fetch session for `models/<modelId>.json` (Live2D viewer). */
export async function createChartPackFetchForModel(
  manifestUrl: string,
  fallbackFetch: typeof fetch,
  options: ChartPackFetchOptions = {},
): Promise<ChartPackFetchSession> {
  if (!isChartPacksEnabled()) return looseSession(fallbackFetch);
  const ref = parseManifestRef(manifestUrl, "models", MODEL_ID_RE);
  if (!ref) return looseSession(fallbackFetch);

  const index = await getChartPackIndex(ref.siteRoot, {
    signal: options.signal ?? null,
    ...(options.metadataFetch ? { metadataFetch: options.metadataFetch } : {}),
  });
  if (!index) return looseSession(fallbackFetch);

  const modelItems = Object.hasOwn(index.models, ref.key) ? index.models[ref.key] ?? [] : [];
  const items = [...index.modelShared, ...modelItems];
  if (items.length === 0) return looseSession(fallbackFetch);

  return wrapPackSession(createMnpkPackFetch({
    root: ref.siteRoot,
    items,
    kindPriority: MODEL_KIND_PRIORITY,
    fallback: fallbackFetch,
    networkFetch: options.networkFetch ?? (getNativeFetch() as FetchLike),
    assertAllowedUrl: (url, root) => { assertChartSiteUrl(url, root); },
    isEntryKey: (rel) => POOL_ASSET_PATH.test(rel),
    skipExtensions: VIDEO_EXTENSIONS,
    readLooseCache: readCachedPlayerFile,
    getAssetSpec: (_rel, url) => getPlayerAssetSpec(url),
  }));
}
