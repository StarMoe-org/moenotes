import { assetConfig, deckEngine, isReleaseResource, musicDataSiteFor } from "@/config/assets";
import type { GameServer } from "@/config/servers";
import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { createMusicDataLoader, MusicDataError } from "@/lib/chart-data/client";
import type { MusicData } from "@/lib/chart-data/types";

/**
 * Where the deck solver runtime of a game server comes from (docs/deck-worker.md). The music data site's `build.json`
 * (or, without a `replay` field there, `music-data.json`) names the replay manifest by SHA-256; the manifest names the
 * deck data and the recommendation engine by URL, SHA-256 and size. Every URL comes back absolute.
 */

/** Deck data lines: JP, and the international line shared by the tw, kr and en servers. */
export type DeckServer = "jp" | "intl";
export const DECK_SERVER_OF: Readonly<Record<GameServer, DeckServer>> = { tw: "intl", jp: "jp", kr: "intl", en: "intl" };

const LOCAL_DECK_ROOT = assetConfig.deck.localEngineRoot;
export const REPLAY_MANIFEST_FORMAT = "nnnotes.replay-manifest/1";
export const DECK_DATA_FORMAT = "nnnotes.deck-data/1";

export interface DeckRuntimeFile { url: string; sha256: string; bytes: number }
export interface DeckEngineModel { name?: string; version?: string; source?: string; commit: string; format?: string }
export interface DeckRecommendEngine {
  /** Absent only in a development override that names no model. */
  model: DeckEngineModel | null;
  /** The wasm-bindgen ES module glue. */
  js: DeckRuntimeFile;
  wasm: DeckRuntimeFile;
  build: DeckRuntimeFile | null;
}
export interface DeckSolverRuntime {
  server: DeckServer;
  /** The file whose `replay` field named the manifest. */
  pointer: { kind: "build" | "music-data"; url: string };
  manifest: { url: string; sha256: string };
  deckData: DeckRuntimeFile;
  engine: DeckRecommendEngine;
  /**
   * The model commit the recommendation engine, the replay engine and the deck data all name. The Worker checks the
   * deck data's `provenance.deck.commit` against it. The separately pinned solver uses `null`.
   */
  modelCommit: string | null;
  /** True when using an engine independent of the regional data publication. */
  override: boolean;
  /** Optional Next.js live MasterData overlay endpoint merged over `deckData.master` in the Worker. */
  masterOverlayUrl?: string;
  /** Optional Next.js live chart overlay endpoint hydrating missing `deckData.charts` in the Worker. */
  chartsOverlayUrl?: string;
}

/** Build the version-scoped Next.js live MasterData overlay URL for a game server. */
export function buildDeckMasterOverlayUrl(
  server: GameServer,
  version?: string | null,
  basePath: string = assetConfig.deck.masterOverlayUrl,
  retryAttempt = 0,
  model?: DeckEngineModel | null,
): string {
  const params = new URLSearchParams({ server });
  const trimmedVersion = version?.trim();
  if (trimmedVersion) params.set("v", trimmedVersion);
  if (retryAttempt > 0) params.set("retry", String(retryAttempt));
  if (model?.name === "ournotes-deck") params.set("engine", model.name);
  return `${basePath}?${params.toString()}`;
}

/** Build the version-scoped Next.js live chart overlay URL for missing `MasterLiveMusicScore` entries. */
export function buildDeckChartsOverlayUrl(
  server: GameServer,
  version?: string | null,
  basePath: string = assetConfig.deck.chartsOverlayUrl,
  retryAttempt = 0,
): string {
  const params = new URLSearchParams({ server });
  const trimmedVersion = version?.trim();
  if (trimmedVersion) params.set("v", trimmedVersion);
  if (retryAttempt > 0) params.set("retry", String(retryAttempt));
  return `${basePath}?${params.toString()}`;
}

/** The published data offers no recommendation runtime; retrying does not help until the data is published again. */
export type DeckRuntimeUnavailableReason = "no-replay" | "no-deck-data" | "no-recommend-engine" | "model-mismatch";
/** Reading the published data failed: transport, a deadline, a SHA-256 or size mismatch, or a file this version cannot read. */
export type DeckRuntimeFailureCode = "network" | "integrity" | "format" | "timeout";
export type DeckRuntimeResolution =
  | { status: "available"; runtime: DeckSolverRuntime }
  | { status: "unavailable"; server: DeckServer; reason: DeckRuntimeUnavailableReason; message: string }
  | { status: "failed"; server: DeckServer; code: DeckRuntimeFailureCode; message: string };

/** A development engine descriptor: the `recommendEngine` shape, where a file may omit its SHA-256 and size. */
export interface DeckEngineOverride {
  model?: DeckEngineModel;
  js: { url: string; sha256?: string; bytes?: number };
  wasm: { url: string; sha256?: string; bytes?: number };
  build?: { url: string; sha256?: string; bytes?: number };
}

export interface DeckRuntimeSourceOptions {
  signal?: AbortSignal;
  /** Music data site of each deck data line; defaults to `assetConfig.musicDataSite` and `musicDataSiteJp`. */
  sites?: Readonly<Record<DeckServer, string>>;
  /**
   * Replaces the manifest's `recommendEngine`: a descriptor URL (relative to the page) or a descriptor. Defaults to
   * `assetConfig.deck.recommendEngine`. Only development builds read the environment override.
   */
  engineOverride?: string | DeckEngineOverride | null;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** Reads `music-data.json`; defaults to the chart data tool's loader and its short-lived browser cache. */
  loadMusicData?: (url: string, signal?: AbortSignal) => Promise<MusicData>;
}

class DeckRuntimeSourceError extends Error {
  constructor(readonly code: DeckRuntimeFailureCode, message: string, readonly status?: number) {
    super(message);
    this.name = "DeckRuntimeSourceError";
  }
}
class DeckRuntimeUnavailable extends Error {
  constructor(readonly reason: DeckRuntimeUnavailableReason, message: string) {
    super(message);
    this.name = "DeckRuntimeUnavailable";
  }
}

const HEX64 = /^[0-9a-f]{64}$/;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const pageBase = () => (typeof location === "undefined" ? undefined : location.href);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const sharedMusicData = createMusicDataLoader();

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((value) => value.toString(16).padStart(2, "0")).join("");
}

interface Transport {
  fetch: NonNullable<DeckRuntimeSourceOptions["fetch"]>;
  signal: AbortSignal | undefined;
  /** Cache the resolved build.json document briefly (production default fetch only; custom test/build fetchers coalesce in-flight). */
  cacheResolvedBuild?: boolean;
}

async function download(url: string, transport: Transport, init: RequestInit = {}): Promise<ArrayBuffer> {
  const { signal } = transport;
  let response: Response;
  try { response = await transport.fetch(url, { ...init, credentials: "omit", ...(assetConfig.releaseRoot ? { redirect: "error" } : {}), ...(signal ? { signal } : {}) }); }
  catch (error) { if (signal?.aborted) throw error; throw new DeckRuntimeSourceError("network", `${url}: ${message(error)}`); }
  if (!response.ok) throw new DeckRuntimeSourceError("network", `${url}: HTTP ${response.status}`, response.status);
  try { return await response.arrayBuffer(); }
  catch (error) { if (signal?.aborted) throw error; throw new DeckRuntimeSourceError("network", `${url}: ${message(error)}`); }
}

async function verified(url: string, expected: { sha256: string; bytes?: number }, transport: Transport): Promise<ArrayBuffer> {
  const bytes = await download(url, transport);
  if (expected.bytes !== undefined && bytes.byteLength !== expected.bytes) throw new DeckRuntimeSourceError("integrity", `${url}: ${bytes.byteLength} bytes, expected ${expected.bytes}`);
  const actual = await sha256Hex(bytes);
  if (actual !== expected.sha256) throw new DeckRuntimeSourceError("integrity", `${url}: SHA-256 ${actual}, expected ${expected.sha256}`);
  return bytes;
}

function parseJson(bytes: ArrayBuffer, label: string): unknown {
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new DeckRuntimeSourceError("format", `${label}: not JSON`); }
}

/** `{format, manifestUrl, sha256, charts}`, the same in `build.json` and `music-data.json`. */
function replayReference(value: unknown, label: string): { manifestUrl: string; sha256: string } {
  if (!record(value) || value.format !== REPLAY_MANIFEST_FORMAT) throw new DeckRuntimeSourceError("format", `${label}: replay reference of an unsupported format`);
  if (typeof value.manifestUrl !== "string" || !value.manifestUrl || typeof value.sha256 !== "string" || !HEX64.test(value.sha256)) {
    throw new DeckRuntimeSourceError("format", `${label}: invalid replay reference`);
  }
  return { manifestUrl: value.manifestUrl, sha256: value.sha256 };
}

function fileEntry(value: unknown, base: string | undefined, label: string): DeckRuntimeFile {
  if (!record(value) || typeof value.url !== "string" || !value.url || typeof value.sha256 !== "string" || !HEX64.test(value.sha256)
    || !Number.isSafeInteger(value.bytes) || (value.bytes as number) < 1) throw new DeckRuntimeSourceError("format", `${label}: invalid file entry`);
  const url = new URL(value.url, base).href;
  if (base && isReleaseResource(base) && !isReleaseResource(url)) throw new DeckRuntimeSourceError("format", `${label}: outside the configured release`);
  return { url, sha256: value.sha256, bytes: value.bytes as number };
}

function engineModel(value: unknown, label: string): DeckEngineModel {
  if (!record(value) || typeof value.commit !== "string" || !value.commit) throw new DeckRuntimeSourceError("format", `${label}: model names no commit`);
  const model: DeckEngineModel = { commit: value.commit };
  for (const key of ["name", "version", "source", "format"] as const) if (typeof value[key] === "string") model[key] = value[key];
  return model;
}

function recommendEngine(value: unknown, manifestUrl: string): DeckRecommendEngine & { model: DeckEngineModel } {
  if (!record(value)) throw new DeckRuntimeSourceError("format", "recommendEngine: not an object");
  return { model: engineModel(value.model, "recommendEngine"), js: fileEntry(value.js, manifestUrl, "recommendEngine.js"),
    wasm: fileEntry(value.wasm, manifestUrl, "recommendEngine.wasm"),
    build: value.build === undefined ? null : fileEntry(value.build, manifestUrl, "recommendEngine.build") };
}

/** A descriptor file may omit a SHA-256 or size; the file is then downloaded once here to fill them in. */
async function overrideFile(value: unknown, base: string | undefined, label: string, transport: Transport): Promise<DeckRuntimeFile> {
  if (!record(value) || typeof value.url !== "string" || !value.url) throw new DeckRuntimeSourceError("format", `${label}: invalid file entry`);
  if (value.sha256 !== undefined && value.bytes !== undefined) return fileEntry(value, base, label);
  const url = new URL(value.url, base).href, bytes = await download(url, transport), sha256 = await sha256Hex(bytes);
  if (value.sha256 !== undefined && value.sha256 !== sha256 || value.bytes !== undefined && value.bytes !== bytes.byteLength) {
    throw new DeckRuntimeSourceError("integrity", `${url}: differs from the engine override`);
  }
  return { url, sha256, bytes: bytes.byteLength };
}

async function overrideEngine(override: string | DeckEngineOverride, transport: Transport): Promise<DeckRecommendEngine> {
  let base = pageBase(), descriptor: unknown = override;
  if (typeof override === "string") {
    base = new URL(override === "ournotes-deck" ? `${LOCAL_DECK_ROOT}/runtime.json` : override, pageBase()).href;
    // The site bundle pins the manifest. The Worker checks both files against its hashes.
    if (override === `${assetConfig.deck.engineRoot}/runtime.json`) return recommendEngine(deckEngine, base);
    descriptor = parseJson(await download(base, transport, { cache: "no-cache" }), "engine override");
  }
  if (!record(descriptor)) throw new DeckRuntimeSourceError("format", "engine override: not an object");
  const [js, wasm, build] = await Promise.all([overrideFile(descriptor.js, base, "override.js", transport), overrideFile(descriptor.wasm, base, "override.wasm", transport),
    descriptor.build === undefined ? null : overrideFile(descriptor.build, base, "override.build", transport)]);
  return { model: descriptor.model === undefined ? null : engineModel(descriptor.model, "engine override"), js, wasm, build };
}

// Coalesce build.json downloads without binding the shared HTTP request to one caller's AbortSignal:
// React Strict Mode mount 1 aborting must not cancel build.json into a red (cancelled) request before mount 2.
// Production callers (default fetch) also share a short TTL cache so tab switches/remounts don't re-download build.json.
const BUILD_DOCUMENT_TTL_MS = 5 * 60_000;
const BUILD_MISSING_TTL_MS = 60_000;
const buildDownloadCache = new WeakMap<
  NonNullable<DeckRuntimeSourceOptions["fetch"]>,
  Map<string, { expiresAt: number; promise: Promise<ArrayBuffer | null> }>
>();

function loadBuildDocument(buildUrl: string, transport: Transport): Promise<ArrayBuffer | null> {
  let byUrl = buildDownloadCache.get(transport.fetch);
  if (!byUrl) {
    byUrl = new Map();
    buildDownloadCache.set(transport.fetch, byUrl);
  }
  const existing = byUrl.get(buildUrl);
  if (existing && (!transport.cacheResolvedBuild || existing.expiresAt > Date.now())) return existing.promise;
  const sharedTransport: Transport = { fetch: transport.fetch, signal: undefined };
  const promise = (async () => {
    try {
      return await download(buildUrl, sharedTransport, { cache: "no-cache", headers: { Accept: "application/json" } });
    } catch (error) {
      if (error instanceof DeckRuntimeSourceError && error.status === 404) return null;
      throw error;
    }
  })();
  const entry = { expiresAt: 0, promise };
  byUrl.set(buildUrl, entry);
  promise.then(
    (value) => {
      if (byUrl.get(buildUrl) !== entry) return;
      if (!transport.cacheResolvedBuild) byUrl.delete(buildUrl);
      else entry.expiresAt = Date.now() + (value === null ? BUILD_MISSING_TTL_MS : BUILD_DOCUMENT_TTL_MS);
    },
    () => {
      if (byUrl.get(buildUrl) === entry) byUrl.delete(buildUrl);
    },
  );
  return promise;
}

function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    // Keep the shared download's eventual rejection handled even after this caller has already aborted.
    void promise.catch(() => undefined);
    return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => { cleanup(); reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError")); };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then((value) => { cleanup(); resolve(value); }, (error: unknown) => { cleanup(); reject(error); });
  });
}

/** `build.json` is uploaded last, so its `replay` names a complete manifest; older files carry it in `music-data.json` only. */
async function replayPointer(site: URL, transport: Transport, loadMusicData: NonNullable<DeckRuntimeSourceOptions["loadMusicData"]>) {
  const buildUrl = new URL("build.json", site).href;
  const build = await raceWithSignal(loadBuildDocument(buildUrl, transport), transport.signal);
  if (build) {
    const value = parseJson(build, "build.json");
    if (!record(value)) throw new DeckRuntimeSourceError("format", "build.json: not an object");
    if (value.replay !== undefined && value.replay !== null) return { kind: "build" as const, url: buildUrl, reference: replayReference(value.replay, "build.json") };
  }
  const musicDataUrl = new URL("music-data.json", site).href;
  let data: MusicData | null = null;
  try { data = await loadMusicData(musicDataUrl, transport.signal); }
  catch (error) {
    if (transport.signal?.aborted) throw error;
    // A missing music-data.json (compact-only standalone site) falls through to music-facts.json.
    if (!(error instanceof MusicDataError && /HTTP 404\b/.test(error.message))) {
      const network = error instanceof TypeError || error instanceof MusicDataError && /HTTP \d+/.test(error.message);
      throw new DeckRuntimeSourceError(network ? "network" : "format", `${musicDataUrl}: ${message(error)}`);
    }
  }
  if (data && data.replay !== undefined && data.replay !== null) {
    return { kind: "music-data" as const, url: musicDataUrl, reference: replayReference(data.replay, "music-data.json") };
  }
  const factsUrl = new URL("music-facts.json", site).href;
  let factsData: MusicData | null = null;
  try { factsData = await loadMusicData(factsUrl, transport.signal); }
  catch (error) {
    if (transport.signal?.aborted) throw error;
    if (error instanceof MusicDataError && /HTTP 404\b/.test(error.message)) return null;
    const network = error instanceof TypeError || error instanceof MusicDataError && /HTTP \d+/.test(error.message);
    throw new DeckRuntimeSourceError(network ? "network" : "format", `${factsUrl}: ${message(error)}`);
  }
  if (factsData && factsData.replay !== undefined && factsData.replay !== null) {
    return { kind: "music-data" as const, url: factsUrl, reference: replayReference(factsData.replay, "music-facts.json") };
  }
  return null;
}

/**
 * Resolve the deck solver runtime of a game server: available with every file's absolute URL, SHA-256 and size, or
 * unavailable with the reason, or failed. Read it again for each session: a new publication changes the hashes.
 * Aborting `signal` rejects with the abort reason.
 */
export async function resolveDeckRuntime(server: GameServer, options: DeckRuntimeSourceOptions = {}): Promise<DeckRuntimeResolution> {
  const deckServer = DECK_SERVER_OF[server];
  const override = options.engineOverride === undefined ? assetConfig.deck.recommendEngine : options.engineOverride;
  const sites = options.sites ?? (override === "ournotes-deck"
    ? { intl: `${LOCAL_DECK_ROOT}/intl`, jp: `${LOCAL_DECK_ROOT}/jp` }
    : { intl: musicDataSiteFor(server), jp: assetConfig.musicDataSiteJp });
  const transport: Transport = {
    fetch: options.fetch ?? getNativeFetch(),
    signal: options.signal,
    cacheResolvedBuild: options.fetch === undefined,
  };
  try {
    const site = new URL(`${sites[deckServer].replace(/\/+$/, "")}/`, pageBase());
    const pointer = await replayPointer(site, transport, options.loadMusicData ?? sharedMusicData);
    if (!pointer) throw new DeckRuntimeUnavailable("no-replay", `${site.href}: neither build.json nor music-data.json names a replay manifest`);
    const manifestUrl = new URL(pointer.reference.manifestUrl, pointer.url).href;
    if (isReleaseResource(pointer.url) && !isReleaseResource(manifestUrl)) throw new DeckRuntimeSourceError("format", "Replay manifest is outside the configured release");
    // Decouple the shared manifest download from one caller's abort too; the caller still leaves early via raceWithSignal.
    const sharedTransport: Transport = { fetch: transport.fetch, signal: undefined };
    const manifest = parseJson(await raceWithSignal(verified(manifestUrl, pointer.reference, sharedTransport), transport.signal), "replay manifest");
    if (!record(manifest) || manifest.format !== REPLAY_MANIFEST_FORMAT) throw new DeckRuntimeSourceError("format", `${manifestUrl}: unsupported manifest format`);
    if (manifest.deckData === undefined) throw new DeckRuntimeUnavailable("no-deck-data", `${manifestUrl}: no deckData`);
    if (!record(manifest.deckData) || manifest.deckData.format !== DECK_DATA_FORMAT) throw new DeckRuntimeSourceError("format", `${manifestUrl}: deckData of an unsupported format`);
    const deckData = fileEntry(manifest.deckData, manifestUrl, "deckData");
    let engine: DeckRecommendEngine, modelCommit: string | null = null;
    if (override) engine = await overrideEngine(override, transport);
    else {
      if (manifest.recommendEngine === undefined) throw new DeckRuntimeUnavailable("no-recommend-engine", `${manifestUrl}: this data version has no recommendation engine`);
      const published = recommendEngine(manifest.recommendEngine, manifestUrl);
      const replayCommit = record(manifest.engine) && record(manifest.engine.model) ? manifest.engine.model.commit : undefined;
      if (published.model.commit !== replayCommit) {
        throw new DeckRuntimeUnavailable("model-mismatch", `${manifestUrl}: recommendation engine model ${published.model.commit} differs from replay engine model ${String(replayCommit)}`);
      }
      engine = published;
      modelCommit = published.model.commit;
    }
    return { status: "available", runtime: { server: deckServer, pointer: { kind: pointer.kind, url: pointer.url }, manifest: { url: manifestUrl, sha256: pointer.reference.sha256 },
      deckData, engine, modelCommit, override: !!override } };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (error instanceof DeckRuntimeUnavailable) return { status: "unavailable", server: deckServer, reason: error.reason, message: error.message };
    if (error instanceof DeckRuntimeSourceError) return { status: "failed", server: deckServer, code: error.code, message: error.message };
    throw error;
  }
}

/**
 * Synthesize a self-contained runtime backed by the configured recommendation engine and an empty baseline
 * `nnnotes.deck-data/1` snapshot when the external `music-data` bucket has no published replay manifest or is
 * unreachable. The Worker then hydrates all MasterData tables and exported charts from the live Next.js overlays.
 */
export async function resolveLiveDeckRuntimeFallback(
  server: GameServer,
  options: DeckRuntimeSourceOptions = {},
): Promise<DeckSolverRuntime | null> {
  const deckServer = DECK_SERVER_OF[server];
  const override = options.engineOverride === undefined ? assetConfig.deck.recommendEngine || null : options.engineOverride;
  if (!override) return null;
  const transport: Transport = { fetch: options.fetch ?? ((url, init) => getNativeFetch()(url, init)), signal: options.signal };
  const engine = await overrideEngine(override, transport);
  const region = deckServer === "jp" ? "jp" : "tw";
  const syntheticDeckBytes = new TextEncoder().encode(JSON.stringify({
    format: DECK_DATA_FORMAT,
    provenance: { region, deck: { commit: "moenotes-live-overlay" }, replay: { musicLengthsMs: {} } },
    master: {},
    charts: [],
  }));
  const deckSha256 = await sha256Hex(syntheticDeckBytes.slice().buffer);
  let binary = "";
  for (let i = 0; i < syntheticDeckBytes.length; i++) {
    binary += String.fromCharCode(syntheticDeckBytes[i]!);
  }
  const dataUrl = `data:application/json;base64,${btoa(binary)}`;
  return {
    server: deckServer,
    pointer: { kind: "build", url: dataUrl },
    manifest: { url: dataUrl, sha256: deckSha256 },
    deckData: { url: dataUrl, sha256: deckSha256, bytes: syntheticDeckBytes.byteLength },
    engine,
    modelCommit: null,
    override: true,
  };
}

