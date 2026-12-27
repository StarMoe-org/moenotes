import { getPlayerAssetSpec, readCachedPlayerFile } from "@/lib/cache/player-files";
import {
  MNPK_FORMAT,
  MNPK_MAGIC,
  PACK_DB_NAME,
  PACK_DB_VERSION,
  MAX_PACK_SIZE,
  POOL_ASSET_PATH,
  POOL_MODEL_PATH,
  POOL_PACK_PATH,
  createMnpkPackFetch,
  loadMnpkPackVerified,
  resetMnpkPackCaches,
  type FetchLike,
  type LoadMnpkPackOptions,
  type LoadedMnpkPack,
  type MnpkPackFetch,
  type MnpkPackItem,
} from "@/lib/packs/mnpk";
import { assertStoryPoolUrl, normalizedStoryPoolCdn } from "../pool-direct";
import type { StoryMediaMap, StoryMediaMapPacks, StoryPackKind } from "./types";

export { MNPK_MAGIC, MNPK_FORMAT, PACK_DB_NAME, PACK_DB_VERSION, MAX_PACK_SIZE, parseMnpkHeader } from "@/lib/packs/mnpk";
export type { ParsedMnpkHeader } from "@/lib/packs/mnpk";

export type LoadedStoryPack = LoadedMnpkPack;
export type LoadStoryPackOptions = LoadMnpkPackOptions;
export type StoryPackFetch = MnpkPackFetch;
export const loadStoryPackVerified = loadMnpkPackVerified;

const MAX_ENTRIES = 20_000;
const STORY_MIN_PACK_SIZE = 1024;
const MAX_PACK_ITEMS = 256;
const POOL_MODEL_ID = /^[a-z0-9_]+$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const PACK_KINDS = new Set<StoryPackKind>(["template", "model", "story", "shared"]);
const KIND_PRIORITY: Record<StoryPackKind, number> = { shared: 1, template: 2, story: 3, model: 4 };
const VIDEO_EXTENSIONS = /\.(?:webm|mp4)$/i;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
    if (typeof item.size !== "number" || !Number.isSafeInteger(item.size) || item.size < STORY_MIN_PACK_SIZE || item.size > MAX_PACK_SIZE) {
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

export interface CreateStoryPackFetchOptions {
  storyPoolCdn: string;
  mediaMap: StoryMediaMap;
  fallback: FetchLike;
  networkFetch?: FetchLike;
  onPackProgress?: (packUrl: string, loadedBytes: number, expectedSize: number) => void;
  /** Fetch cold model manifests loosely instead of pulling a whole cold model pack just for its manifest. */
  fetchManifestLoose?: boolean;
}

/** Reset module-level pack runtime caches (for tests or explicit pool refreshes). Does not delete IDB blobs. */
export function resetStoryPackCaches(): void {
  resetMnpkPackCaches();
}

/**
 * Fetch-compatible wrapper intercepting pool-relative assets/... and models/... GET requests without Range and
 * serving their wire bytes from verified MNPK/1 packs via Blob.slice. Unmapped, failed, and non-pack requests fall
 * back to `fallback` (storyPlayerFetch). Abort signals are never swallowed or treated as pack failures.
 */
export function createStoryPackFetch(options: CreateStoryPackFetchOptions): StoryPackFetch {
  const root = normalizedStoryPoolCdn(options.storyPoolCdn);
  const rawItems = options.mediaMap.packs?.items ?? [];
  // Story model packs also map their models/<modelId>.json manifest entry up front.
  const items: MnpkPackItem[] = rawItems.map((item) => (
    item.kind === "model" && item.modelId
      ? { ...item, provides: [...(item.provides ?? []), `models/${item.modelId}.json`] }
      : item
  ));

  return createMnpkPackFetch({
    root,
    items,
    kindPriority: KIND_PRIORITY,
    fallback: options.fallback,
    ...(options.networkFetch ? { networkFetch: options.networkFetch } : {}),
    ...(options.onPackProgress ? { onPackProgress: options.onPackProgress } : {}),
    assertAllowedUrl: (url, storyRoot) => {
      assertStoryPoolUrl(url, storyRoot);
    },
    isEntryKey: (rel) => POOL_ASSET_PATH.test(rel) || POOL_MODEL_PATH.test(rel),
    skipExtensions: VIDEO_EXTENSIONS,
    readLooseCache: readCachedPlayerFile,
    getAssetSpec: (_rel, url) => getPlayerAssetSpec(url),
    ...(options.fetchManifestLoose ? { fetchManifestLoose: true } : {}),
  });
}
