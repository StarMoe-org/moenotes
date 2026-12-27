import { assetConfig } from "@/config/assets";
import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { loadStoryPackVerified, type LoadedStoryPack } from "./assembly/pack";
import type { StoryPackItem } from "./assembly/types";
import { getMediaMap, normalizedStoryPoolCdn, poolUrl } from "./pool-direct";

/**
 * Non-Live2D script reader voice resolver backed by the episode's `kind="story"` MNPK/1 audio packs.
 * Shares the exact same verified loader and `moenotes-story-packs` IndexedDB cache as the Live2D player,
 * so audio prefetched while reading text is already cached when opening the Live2D Story Player.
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

export interface StoryAudioPackResolver {
  resolveVoiceUrl(cue: StoryVoiceCue, fallbackUrl: string, signal?: AbortSignal): Promise<string>;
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

export function createStoryAudioPackResolver(options: StoryAudioPackResolverOptions): StoryAudioPackResolver {
  const root = normalizedStoryPoolCdn(options.storyPoolCdn);
  const region = options.region === "jp" ? "jp" : "tw";
  const advId = options.advId;
  const metadataFetch = options.metadataFetch ?? ((input: RequestInfo | URL, init?: RequestInit) => getNativeFetch()(input, init));
  const networkFetch = options.networkFetch ?? ((input: RequestInfo | URL, init?: RequestInit) => getNativeFetch()(input, init));

  let mediaMapPromise: Promise<Awaited<ReturnType<typeof getMediaMap>> | null> | null = null;
  const packPromises = new Map<string, Promise<LoadedStoryPack>>();
  const objectUrls = new Map<string, string>();
  let disposed = false;

  const loadMediaMap = () => {
    if (!mediaMapPromise) {
      mediaMapPromise = getMediaMap(region, advId, root, metadataFetch).catch(() => null);
    }
    return mediaMapPromise;
  };

  const findAssetRel = (mediaMap: NonNullable<Awaited<ReturnType<typeof getMediaMap>>>, cue: StoryVoiceCue): string | null => {
    if (!cue.sheet || !cue.cue || cue.sheet.includes("/") || cue.cue.includes("/")) return null;
    const files = mediaMap.commonMediaFiles ?? {};
    const directKeys = [`audio/${cue.sheet}/${cue.cue}.m4a`];
    const dir = mediaMap.audioIndex?.[cue.sheet];
    if (typeof dir === "string" && dir.startsWith("audio/") && !dir.includes("..")) {
      directKeys.push(`${dir.replace(/\/+$/, "")}/${cue.cue}.m4a`);
    }
    for (const key of directKeys) {
      const descriptor = files[key];
      if (descriptor?.asset && POOL_ASSET_PATH.test(descriptor.asset) && descriptor.asset.endsWith(".m4a")) {
        return descriptor.asset;
      }
    }
    return null;
  };

  const resolveVoiceUrl = async (
    cue: StoryVoiceCue,
    fallbackUrl: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    if (disposed || !root || !Number.isSafeInteger(advId) || advId <= 0) return fallbackUrl;
    if (signal?.aborted) return fallbackUrl;
    const fallback = () => (shouldSuppressReleaseVoiceFallback(fallbackUrl, root) ? "" : fallbackUrl);
    try {
      const mediaMap = await loadMediaMap();
      if (!mediaMap || disposed || signal?.aborted) return fallbackUrl;
      const assetRel = findAssetRel(mediaMap, cue);
      if (!assetRel) return fallback();
      // Loose content-addressed `.m4a` blobs are preserved in the pool even when also packed.
      const looseUrl = poolUrl(assetRel, root);

      const storyItems = (mediaMap.packs?.items ?? []).filter((item) => item.kind === "story" && POOL_PACK_PATH.test(item.path));
      const item: StoryPackItem | undefined = storyItems.find((candidate) => candidate.provides?.includes(assetRel));
      if (!item) return looseUrl;

      const packUrl = poolUrl(item.path, root);
      const cachedKey = `${packUrl}\n${assetRel}`;
      const existingUrl = objectUrls.get(cachedKey);
      if (existingUrl) return existingUrl;

      try {
        let packPromise = packPromises.get(packUrl);
        if (!packPromise) {
          packPromise = loadStoryPackVerified({
            packUrl,
            expectedSize: item.size,
            expectedSha256: item.sha256,
            networkFetch,
          }).catch((error: unknown) => {
            packPromises.delete(packUrl);
            throw error;
          });
          packPromises.set(packUrl, packPromise);
        }
        const pack = await packPromise;
        if (disposed || signal?.aborted) return fallbackUrl;

        const span = pack.entries.get(assetRel);
        if (!span) return looseUrl;
        const [offset, length] = span;
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0
          || offset + length > pack.byteLength - pack.dataBase) {
          return looseUrl;
        }
        const piece = pack.blob.slice(pack.dataBase + offset, pack.dataBase + offset + length, "audio/mp4");
        const url = URL.createObjectURL(piece);
        if (disposed) {
          URL.revokeObjectURL(url);
          return looseUrl;
        }
        objectUrls.set(cachedKey, url);
        return url;
      } catch {
        if (disposed || signal?.aborted) return fallbackUrl;
        return looseUrl;
      }
    } catch {
      if (disposed || signal?.aborted) return fallbackUrl;
      return fallback();
    }
  };

  return {
    resolveVoiceUrl,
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
      packPromises.clear();
    },
  };
}
