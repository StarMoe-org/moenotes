import { assetConfig } from "@/config/assets";
import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { loadMnpkPackVerified as loadStoryPackVerified, type LoadedMnpkPack as LoadedStoryPack } from "@/lib/packs/mnpk";
import { getStoryMediaMap as getMediaMap, normalizedStoryPoolCdn, poolUrl, type StoryMediaMap } from "./pool-metadata";

/**
 * Non-Live2D script reader voice resolver backed by the story pool.
 * - Single dialogue-line click (`resolveVoiceUrl`): never downloads a `.pack`. Reuses a pack blob slice only
 *   when that pack is already loaded in memory by this resolver (e.g. an earlier Auto-Play); otherwise plays
 *   the loose content-addressed `assets/<sha256>.m4a` from the story pool (0 guaranteed-404 release CRI probes).
 * - Auto-Play (`ensureAudioPacks`): downloads the episode's `kind="story"` MNPK/1 packs with real streaming
 *   wire-byte progress and cancellable caller abort signals, then serves subsequent voices from memory.
 */

const POOL_ASSET_PATH = /^assets\/[0-9a-f]{64}\.[a-z0-9]+(?:\.gz)?$/;
const POOL_PACK_PATH = /^packs\/[0-9a-f]{64}\.pack$/;

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface StoryAudioPackResolverOptions {
  advId: number;
  region: string;
  storyPoolCdn?: string;
  metadataFetch?: FetchLike;
  networkFetch?: FetchLike;
}

export interface StoryVoiceCue {
  sheet: string;
  cue: string;
}

export interface StoryAudioPackProgress {
  loadedBytes: number;
  totalBytes: number;
}

export interface EnsureStoryAudioPacksOptions {
  signal?: AbortSignal;
  onProgress?: (progress: StoryAudioPackProgress) => void;
}

export interface EnsureStoryAudioPacksResult {
  /** True when at least one episode story pack is available in memory for slicing. */
  loaded: boolean;
  packCount: number;
  loadedPackCount: number;
}

export interface StoryAudioPackResolver {
  resolveVoiceUrl(cue: StoryVoiceCue, fallbackUrl: string, signal?: AbortSignal): Promise<string>;
  ensureAudioPacks(options?: EnsureStoryAudioPacksOptions): Promise<EnsureStoryAudioPacksResult>;
  dispose(): void;
}

/**
 * Story CRI voices are packed/kept loose in the story pool, never under releaseRoot `Cri/Sound/adv_voice_*`.
 * When direct pool mode is active and releaseRoot is the source of `fallbackUrl`, an empty string tells the
 * caller to skip playback instead of firing a guaranteed-404 request. Legacy non-pool mode never suppresses.
 */
export function shouldSuppressReleaseVoiceFallback(
  fallbackUrl: string,
  storyPoolCdn: string,
  releaseRoot: string | undefined = assetConfig.releaseRoot,
): boolean {
  if (!normalizedStoryPoolCdn(storyPoolCdn) || !releaseRoot) return false;
  const release = releaseRoot.replace(/\/+$/, "");
  if (!fallbackUrl.startsWith(`${release}/`)) return false;
  try {
    return /\/Cri\/Sound\//.test(new URL(fallbackUrl).pathname);
  } catch {
    return false;
  }
}

/** Clamp wire-byte progress into a monotonic 0..100 percentage and stable 1-decimal MB strings. */
export function formatAudioPackProgress(loadedBytes: number, totalBytes: number): {
  percent: number;
  loadedMb: string;
  totalMb: string;
} {
  const total = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;
  const loaded = Number.isFinite(loadedBytes) && loadedBytes > 0
    ? (total > 0 ? Math.min(loadedBytes, total) : loadedBytes)
    : 0;
  const mb = (value: number) => (value / (1024 * 1024)).toFixed(1);
  return {
    percent: total > 0 ? Math.min(100, Math.max(0, Math.floor((loaded / total) * 100))) : 0,
    loadedMb: mb(loaded),
    totalMb: mb(total),
  };
}

function isAbortLike(error: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  return Boolean(error && typeof error === "object" && (error as { name?: unknown }).name === "AbortError");
}

function abortErrorFor(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

export function createStoryAudioPackResolver(options: StoryAudioPackResolverOptions): StoryAudioPackResolver {
  const root = normalizedStoryPoolCdn(options.storyPoolCdn);
  const region = options.region === "jp" ? "jp" : "tw";
  const advId = options.advId;
  const metadataFetch = options.metadataFetch ?? ((input: RequestInfo | URL, init?: RequestInit) => getNativeFetch()(input, init));
  const networkFetch = options.networkFetch ?? ((input: RequestInfo | URL, init?: RequestInit) => getNativeFetch()(input, init));

  let mediaMapPromise: Promise<StoryMediaMap | null> | null = null;
  // Packs fully loaded into memory via ensureAudioPacks; never triggers a network fetch by itself.
  const loadedPacks = new Map<string, LoadedStoryPack>();
  const objectUrls = new Map<string, string>();
  let disposed = false;

  const loadMediaMap = () => {
    if (!mediaMapPromise) {
      mediaMapPromise = getMediaMap(region, advId, root, metadataFetch).catch(() => null);
    }
    return mediaMapPromise;
  };

  const findAssetRel = (mediaMap: StoryMediaMap, cue: StoryVoiceCue): string | null => {
    if (!cue.sheet || !cue.cue || /[/\\]/.test(cue.sheet) || /[/\\]/.test(cue.cue)) return null;
    const directKeys = [`audio/${cue.sheet}/${cue.cue}.m4a`];
    const dir = mediaMap.audioIndex?.[cue.sheet];
    if (typeof dir === "string" && dir.startsWith("audio/") && !dir.includes("..") && !dir.includes("\\")) {
      directKeys.push(`${dir.replace(/\/+$/, "")}/${cue.cue}.m4a`);
    }
    const maps = [mediaMap.commonMediaFiles ?? {}, ...Object.values(mediaMap.languageFilesByLang ?? {}).map((group) => group ?? {})];
    for (const files of maps) {
      for (const key of directKeys) {
        const descriptor = files[key];
        if (descriptor?.asset && POOL_ASSET_PATH.test(descriptor.asset) && descriptor.asset.endsWith(".m4a")) {
          return descriptor.asset;
        }
      }
    }
    return null;
  };

  const sliceVoiceFromLoadedPacks = (assetRel: string): string | null => {
    for (const [packUrl, pack] of loadedPacks) {
      const span = pack.entries.get(assetRel);
      if (!span) continue;
      const [offset, length] = span;
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0
        || offset + length > pack.byteLength - pack.dataBase) {
        continue;
      }
      const cachedKey = `${packUrl}\n${assetRel}`;
      const existing = objectUrls.get(cachedKey);
      if (existing) return existing;
      const piece = pack.blob.slice(pack.dataBase + offset, pack.dataBase + offset + length, "audio/mp4");
      const url = URL.createObjectURL(piece);
      if (disposed) {
        URL.revokeObjectURL(url);
        return null;
      }
      objectUrls.set(cachedKey, url);
      return url;
    }
    return null;
  };

  const resolveVoiceUrl = async (
    cue: StoryVoiceCue,
    fallbackUrl: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    if (disposed || signal?.aborted) return "";
    if (!root || !Number.isSafeInteger(advId) || advId <= 0) return fallbackUrl;
    const fallback = () => (shouldSuppressReleaseVoiceFallback(fallbackUrl, root) ? "" : fallbackUrl);
    try {
      // Metadata JSON only (deduplicated/cached in pool-metadata): resolves the exact loose pool .m4a URL.
      const mediaMap = await loadMediaMap();
      if (disposed || signal?.aborted) return "";
      if (!mediaMap) return fallback();
      const assetRel = findAssetRel(mediaMap, cue);
      if (!assetRel) return fallback();

      // Reuse an already-loaded in-memory pack (e.g. after Auto-Play); otherwise go straight to loose .m4a.
      const packedUrl = sliceVoiceFromLoadedPacks(assetRel);
      if (packedUrl) return packedUrl;
      return poolUrl(assetRel, root);
    } catch {
      if (disposed || signal?.aborted) return "";
      return fallback();
    }
  };

  const ensureAudioPacks = async (
    options?: EnsureStoryAudioPacksOptions,
  ): Promise<EnsureStoryAudioPacksResult> => {
    const signal = options?.signal;
    const onProgress = options?.onProgress;
    if (disposed || signal?.aborted) throw abortErrorFor(signal);
    if (!root || !Number.isSafeInteger(advId) || advId <= 0) {
      return { loaded: false, packCount: 0, loadedPackCount: 0 };
    }

    const mediaMap = await loadMediaMap();
    if (disposed || signal?.aborted) throw abortErrorFor(signal);
    if (!mediaMap) return { loaded: false, packCount: 0, loadedPackCount: 0 };

    const items: Array<{
      kind: string;
      path: string;
      size: number;
      sha256: string;
    }> = [];
    const seenPaths = new Set<string>();
    for (const item of mediaMap.packs?.items ?? []) {
      if (item.kind !== "story" || !POOL_PACK_PATH.test(item.path) || seenPaths.has(item.path)) continue;
      if (!Number.isSafeInteger(item.size) || item.size <= 0 || !item.sha256) continue;
      seenPaths.add(item.path);
      items.push(item);
    }
    if (items.length === 0) return { loaded: false, packCount: 0, loadedPackCount: 0 };

    const totalBytes = items.reduce((sum, item) => sum + item.size, 0);
    const loadedByPath = new Map<string, number>();
    let lastReported = 0;
    const emitProgress = () => {
      if (!onProgress || signal?.aborted || disposed) return;
      let sum = 0;
      for (const item of items) sum += Math.min(item.size, loadedByPath.get(item.path) ?? 0);
      const loadedBytes = Math.min(totalBytes, Math.max(lastReported, sum));
      lastReported = loadedBytes;
      onProgress({ loadedBytes, totalBytes });
    };

    emitProgress();

    const outcomes = await Promise.allSettled(items.map(async (item) => {
      const packUrl = poolUrl(item.path, root);
      try {
        let pack = loadedPacks.get(packUrl);
        if (!pack) {
          pack = await loadStoryPackVerified({
            packUrl,
            expectedSize: item.size,
            expectedSha256: item.sha256,
            networkFetch,
            signal: signal ?? null,
            onProgress: (loaded) => {
              if (signal?.aborted || disposed) return;
              loadedByPath.set(item.path, Math.max(loadedByPath.get(item.path) ?? 0, loaded));
              emitProgress();
            },
          });
        }
        if (disposed) return false;
        loadedPacks.set(packUrl, pack);
        loadedByPath.set(item.path, item.size);
        emitProgress();
        return true;
      } catch (error) {
        if (isAbortLike(error, signal)) throw error;
        // Unavailable/broken pack: leave this pack out so playback falls back to loose per-line audio.
        loadedByPath.set(item.path, 0);
        return false;
      }
    }));

    if (disposed || signal?.aborted) throw abortErrorFor(signal);
    for (const outcome of outcomes) {
      if (outcome.status === "rejected" && isAbortLike(outcome.reason, signal)) {
        throw outcome.reason ?? abortErrorFor(signal);
      }
    }
    let loadedPackCount = 0;
    for (const item of items) {
      if ((loadedByPath.get(item.path) ?? 0) >= item.size) loadedPackCount += 1;
    }
    return {
      loaded: loadedPackCount > 0,
      packCount: items.length,
      loadedPackCount,
    };
  };

  return {
    resolveVoiceUrl,
    ensureAudioPacks,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const url of objectUrls.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke errors.
        }
      }
      objectUrls.clear();
      loadedPacks.clear();
    },
  };
}
