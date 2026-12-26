import { assetConfig } from "@/config/assets";
import { getLive2DProxyApiRoot } from "@/config/routes";
import { isGameServer, type GameServer } from "@/config/servers";
import { buildFetch } from "@/lib/build/fetch";
import { costumeGroupId, isCostumeReleased, type RawCharacterCostume, type RawCharacterCostumeGroup } from "@/lib/characters/data";
import { table } from "@/lib/masterdata/build-core";
import { getStorySites } from "@/lib/story/player-data";
import { getLive2DModelManifestUrl, type Live2DModel, type Live2DModelEntry, parseLive2DModel } from "@/lib/live2d/models";

export type Live2DSource = "chart" | "story";

export interface ReleasedLive2DEntry {
  server: GameServer;
  source: Live2DSource;
  root: string;
  entry: Live2DModelEntry;
}

export interface GatedLive2DBundle {
  root: string;
  manifest: Record<string, unknown>;
  assetPaths: ReadonlySet<string>;
}

const MODEL_ID = /^[a-z0-9_]+$/;
const ASSET_PATH = /^assets\/[a-f0-9]{64}(?:\.[a-z0-9_-]+)+$/;
const INDEX_TTL_MS = 15_000;
const BUNDLE_TTL_MS = 30_000;
export const LIVE2D_BUNDLE_MAX_ENTRIES = 128;

interface TimedCacheEntry<T> {
  expiresAt: number;
  promise: Promise<T>;
}

const indexCache = new Map<string, TimedCacheEntry<Live2DModelEntry[]>>();
const bundleCache = new Map<string, TimedCacheEntry<GatedLive2DBundle | null>>();

function getTimedLru<T>(cache: Map<string, TimedCacheEntry<T>>, key: string, now: number): Promise<T> | undefined {
  const cached = cache.get(key);
  if (!cached) return undefined;
  if (cached.expiresAt <= now) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, cached);
  return cached.promise;
}

function setTimedLru<T>(
  cache: Map<string, TimedCacheEntry<T>>,
  key: string,
  entry: TimedCacheEntry<T>,
  maxEntries: number,
  now: number,
): void {
  for (const [candidateKey, candidate] of cache) {
    if (candidate.expiresAt <= now) cache.delete(candidateKey);
  }
  cache.delete(key);
  while (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, entry);
}

/** Clear short-lived cloud lookups between proxy-handler tests. */
export function resetLive2DSiteAccessCachesForTests(): void {
  indexCache.clear();
  bundleCache.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** MasterCharacterCostume.live2dPath names one exact model, under a group directory. */
export function live2DModelIdFromCostumePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parts = value.split("/").filter(Boolean);
  const id = parts.at(-1) ?? "";
  return MODEL_ID.test(id) ? id : null;
}

/**
 * The Live2D models MasterData can date. `MasterCharacterCostume` lists the equippable costumes only: story-only outfits
 * (school, roomwear, halloween, …) have a model but no costume row and no start time anywhere in MasterData, so they
 * are not hidden for lacking a date, just as the untimed story categories are not. A costume that is listed is gated by
 * its own group's release, and so are its variants (`_low`, glasses, hairdown, …), which extend the same model id.
 */
export interface Live2DReleaseGate {
  /** Equippable-costume model ids whose group is not released (or whose group is missing). */
  readonly blocked: ReadonlySet<string>;
  /** Whether a cloud model may be listed and served: only an undated costume and its variants are withheld. */
  allows(modelId: string): boolean;
}

export function createLive2DReleaseGate(
  costumes: readonly RawCharacterCostume[],
  groups: readonly RawCharacterCostumeGroup[],
  now: number,
): Live2DReleaseGate {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const blocked = new Set<string>();
  for (const costume of costumes) {
    const id = live2DModelIdFromCostumePath(costume.live2dPath);
    if (!id) continue;
    const group = groupsById.get(costumeGroupId(costume));
    if (group && isCostumeReleased({ startAt: group.startAt ?? "", isInitial: group.isInitial === true }, now)) continue;
    blocked.add(id);
  }
  return {
    blocked,
    allows: (modelId) => ![...blocked].some((id) => modelId === id || modelId.startsWith(`${id}_`)),
  };
}

function sourceRoot(server: GameServer, source: Live2DSource): string | null {
  if (source === "chart") return assetConfig.chartSite;
  return getStorySites().find((site) => site.server === server)?.root ?? null;
}

function proxyRoot(server: GameServer, source: Live2DSource): string {
  return getLive2DProxyApiRoot(server, source);
}

async function fetchIndex(root: string): Promise<Live2DModelEntry[]> {
  const url = `${root.replace(/\/+$/, "")}/models.json`;
  const response = await buildFetch(url, {
    cache: "no-store",
    credentials: "omit",
    headers: { Accept: "application/json" },
    redirect: "error",
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`Live2D model index returned HTTP ${response.status}`);
  const value: unknown = await response.json();
  if (!isRecord(value) || !Array.isArray(value.models)) return [];
  const entries: Live2DModelEntry[] = [];
  for (const candidate of value.models) {
    if (!isRecord(candidate) || typeof candidate.id !== "string" || !MODEL_ID.test(candidate.id)) continue;
    // Never trust a cloud path; the proxy derives the manifest name from this validated id.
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

async function cachedIndex(server: GameServer, source: Live2DSource, root: string): Promise<Live2DModelEntry[]> {
  const key = `${server}:${source}`;
  const clock = Date.now();
  const cached = indexCache.get(key);
  if (cached && cached.expiresAt > clock) return cached.promise;
  const promise = fetchIndex(root).catch((error: unknown) => {
    if (indexCache.get(key)?.promise === promise) indexCache.delete(key);
    throw error;
  });
  indexCache.set(key, { expiresAt: clock + INDEX_TTL_MS, promise });
  return promise;
}

/** A sanitized regional index with every equippable costume MasterData dates still unreleased left out. */
export async function getReleasedLive2DEntries(server: GameServer, now = Date.now()): Promise<ReleasedLive2DEntry[]> {
  const [costumes, groups] = await Promise.all([
    table<RawCharacterCostume>("MasterCharacterCostume.json", server),
    table<RawCharacterCostumeGroup>("MasterCharacterCostumeGroup.json", server),
  ]);
  // An empty costume catalog is no evidence that anything is public; a dead clock answers nothing either.
  if (!Number.isFinite(now) || costumes._allData.length === 0 || groups._allData.length === 0) return [];
  const gate = createLive2DReleaseGate(costumes._allData, groups._allData, now);

  const sources: Live2DSource[] = assetConfig.releaseRoot ? ["chart"] : ["chart", "story"];
  const indexes = await Promise.all(sources.map(async (source) => {
    const root = sourceRoot(server, source);
    if (!root) return [] as ReleasedLive2DEntry[];
    const entries = await cachedIndex(server, source, root);
    return entries
      .filter((entry) => gate.allows(entry.id))
      .map((entry): ReleasedLive2DEntry => ({ server, source, root, entry }));
  }));

  // When both sites contain the same officially released model, prefer the story site's smaller files, as before.
  const byId = new Map<string, ReleasedLive2DEntry>();
  for (const entry of indexes.flat()) if (entry.source === "chart" || !byId.has(entry.entry.id)) byId.set(entry.entry.id, entry);
  for (const entry of indexes.flat()) if (entry.source === "story") byId.set(entry.entry.id, entry);
  return [...byId.values()].map((entry) => ({
    ...entry,
    entry: { ...entry.entry, manifest: `models/${entry.entry.id}.json` },
  }));
}

/** Publicly serializable Live2D models; the browser receives only same-origin, per-region manifest URLs. */
export async function getReleasedLive2DModels(server: GameServer, now = Date.now()): Promise<Live2DModel[]> {
  const entries = await getReleasedLive2DEntries(server, now);
  return entries.map(({ source, entry }) => parseLive2DModel(entry, proxyRoot(server, source)));
}

function collectAssetPaths(files: unknown, output: Set<string>): boolean {
  if (!isRecord(files)) return false;
  for (const file of Object.values(files)) {
    if (!isRecord(file)) return false;
    if (typeof file.asset === "string") {
      if (!ASSET_PATH.test(file.asset)) return false;
      output.add(file.asset);
    }
    if (file.parts !== undefined) {
      if (!Array.isArray(file.parts)) return false;
      for (const part of file.parts) {
        if (!Array.isArray(part) || typeof part[1] !== "string" || !ASSET_PATH.test(part[1])) return false;
        output.add(part[1]);
      }
    }
    if (typeof file.asset !== "string" && file.parts === undefined) return false;
  }
  return true;
}

async function fetchModelBundle(entry: ReleasedLive2DEntry): Promise<GatedLive2DBundle | null> {
  const url = getLive2DModelManifestUrl(entry.entry.id, entry.root);
  const response = await buildFetch(url, {
    cache: "no-store",
    credentials: "omit",
    headers: { Accept: "application/json" },
    redirect: "error",
  });
  if (!response.ok) return null;
  const value: unknown = await response.json().catch(() => null);
  if (!isRecord(value) || ![2, 3].includes(Number(value.format)) || value.id !== entry.entry.id) return null;
  const assetPaths = new Set<string>();
  if (!collectAssetPaths(value.files, assetPaths)) return null;
  return { root: entry.root, manifest: value, assetPaths };
}

/** The model bundle gate rechecks regional MasterData on every manifest and asset request. */
export async function getGatedLive2DBundle(
  serverValue: string,
  sourceValue: string,
  modelId: string,
  now = Date.now(),
): Promise<GatedLive2DBundle | null> {
  if (!isGameServer(serverValue) || (sourceValue !== "chart" && sourceValue !== "story") || !MODEL_ID.test(modelId)) return null;
  const server = serverValue;
  const source = sourceValue as Live2DSource;
  const entry = (await getReleasedLive2DEntries(server, now)).find((candidate) => candidate.source === source && candidate.entry.id === modelId);
  if (!entry) return null;

  const key = `${server}:${source}:${modelId}`;
  const clock = Date.now();
  const cached = getTimedLru(bundleCache, key, clock);
  if (cached) return cached;
  const promise = fetchModelBundle(entry).catch((error: unknown) => {
    if (bundleCache.get(key)?.promise === promise) bundleCache.delete(key);
    throw error;
  });
  setTimedLru(bundleCache, key, { expiresAt: clock + BUNDLE_TTL_MS, promise }, LIVE2D_BUNDLE_MAX_ENTRIES, clock);
  return promise;
}

/** A path under the model root that a validated model manifest may name. */
export function getApprovedLive2DResourcePath(path: unknown): string | null {
  if (typeof path !== "string" || path.includes("\\") || path.includes("?") || path.includes("#")) return null;
  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  return ASSET_PATH.test(path) ? path : null;
}

/** Each listed model may only use the source that published its approved index entry. */
export function isLive2DSource(value: string): value is Live2DSource {
  return value === "chart" || value === "story";
}

/** Explicit proxy URL builder, used in tests and route handlers. */
export function live2DModelProxyManifest(server: GameServer, source: Live2DSource, modelId: string): string {
  return `${proxyRoot(server, source)}/models/${encodeURIComponent(modelId)}.json`;
}
