import { getNativeFetch } from "@/lib/cache/cached-fetch";
import { loadStoryPackVerified, type LoadedStoryPack } from "./assembly/pack";
import { getMediaMap, isDirectStoryPoolEnabled, normalizedStoryPoolCdn, poolUrl } from "./pool-direct";
import type { StoryMediaMap, StoryPackItem } from "./assembly/types";
import type { ParsedStoryScript } from "./parser";

const POOL_IMAGE_ASSET = /^assets\/[0-9a-f]{64}\.(?:png|webp)$/;
const POOL_PACK_PATH = /^packs\/[0-9a-f]{64}\.pack$/;

/** Asset basename (without extension) of a story release still/background URL, e.g. `adv_still_anime_000001`. */
export function storyPoolImageAssetName(imageUrl: string): string | null {
  try {
    const pathname = new URL(imageUrl).pathname;
    const last = decodeURIComponent(pathname.split("/").filter(Boolean).at(-1) ?? "");
    const name = last.replace(/\.(?:webp|png)$/i, "");
    return /^[A-Za-z0-9_-]+$/.test(name) ? name : null;
  } catch {
    return null;
  }
}

/**
 * Find an unpacked pool texture descriptor (`textures/<assetName>-<hash>.png`) for a release still/background URL.
 * Returns the content-addressed pool `asset` path (`assets/<sha>.png`), or null when absent.
 */
export function findPoolMediaImageAsset(mediaMap: StoryMediaMap, imageUrl: string): string | null {
  const name = storyPoolImageAssetName(imageUrl);
  if (!name) return null;
  const files = mediaMap.commonMediaFiles ?? {};
  const exactKeys = [`textures/${name}.png`, `textures/${name}.webp`];
  for (const key of exactKeys) {
    const asset = files[key]?.asset;
    if (asset && POOL_IMAGE_ASSET.test(asset)) return asset;
  }
  const prefix = `textures/${name}-`;
  const candidates = Object.keys(files)
    .filter((key) => key.startsWith(prefix) && /\.(?:png|webp)$/i.test(key))
    .sort();
  for (const key of candidates) {
    const asset = files[key]?.asset;
    if (asset && POOL_IMAGE_ASSET.test(asset)) return asset;
  }
  return null;
}

export function resolvePoolMediaImageUrl(mediaMap: StoryMediaMap, imageUrl: string, storyPoolCdn: string): string | null {
  const asset = findPoolMediaImageAsset(mediaMap, imageUrl);
  if (!asset) return null;
  try {
    return poolUrl(asset, storyPoolCdn);
  } catch {
    return null;
  }
}

export function mapStoryPoolImageUrls(
  mediaMap: StoryMediaMap,
  imageUrls: readonly string[],
  storyPoolCdn: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const url of imageUrls) {
    const resolved = resolvePoolMediaImageUrl(mediaMap, url, storyPoolCdn);
    if (resolved) out[url] = resolved;
  }
  return out;
}

/** Whether the script reader must avoid raw releaseRoot voice/still/background URLs and read from the pool. */
export function isStoryPoolReaderMediaActive(advId: number | undefined | null): boolean {
  return Boolean(advId && Number.isSafeInteger(advId) && advId > 0 && isDirectStoryPoolEnabled());
}

/** Hidden `<audio preload="auto">` tags are only for legacy release URLs; pool mode resolves loose/packed pool voices on demand. */
export function storyReaderPreloadVoiceUrls(
  script: Pick<ParsedStoryScript, "lines">,
  currentIndex: number | null,
  poolMediaActive: boolean,
): string[] {
  if (poolMediaActive || currentIndex === null) return [];
  const urls: string[] = [];
  for (let i = currentIndex + 1; i < script.lines.length; i++) {
    const line = script.lines[i];
    if (line && line.voiceUrls[0]) {
      urls.push(line.voiceUrls[0]);
      if (urls.length >= 3) break;
    }
  }
  return urls;
}

export interface LoadedStoryPoolReaderImages {
  urls: Record<string, string>;
  dispose(): void;
}

function findPackForImageAsset(mediaMap: StoryMediaMap, assetRel: string): StoryPackItem | null {
  const items = mediaMap.packs?.items ?? [];
  for (const item of items) {
    if (POOL_PACK_PATH.test(item.path) && item.provides?.includes(assetRel)) return item;
  }
  return null;
}

export async function loadStoryPoolReaderImages(
  advId: number,
  region: string,
  imageUrls: readonly string[],
  options: { storyPoolCdn?: string; metadataFetch?: typeof fetch; networkFetch?: typeof fetch } = {},
): Promise<LoadedStoryPoolReaderImages> {
  const root = normalizedStoryPoolCdn(options.storyPoolCdn);
  const objectUrls: string[] = [];
  const dispose = () => {
    for (const url of objectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke errors.
      }
    }
    objectUrls.length = 0;
  };
  if (!root || imageUrls.length === 0) return { urls: {}, dispose };
  const metadataFetch = options.metadataFetch ?? getNativeFetch();
  const networkFetch = options.networkFetch ?? metadataFetch;
  const mediaMap = await getMediaMap(region, advId, root, metadataFetch);

  const out: Record<string, string> = {};
  const packCache = new Map<string, Promise<LoadedStoryPack>>();

  await Promise.all(imageUrls.map(async (imageUrl) => {
    const assetRel = findPoolMediaImageAsset(mediaMap, imageUrl);
    if (!assetRel) return;
    const packItem = findPackForImageAsset(mediaMap, assetRel);
    if (!packItem) {
      try {
        out[imageUrl] = poolUrl(assetRel, root);
      } catch {
        // Skip invalid pool paths.
      }
      return;
    }
    try {
      const packUrl = poolUrl(packItem.path, root);
      let packPromise = packCache.get(packUrl);
      if (!packPromise) {
        packPromise = loadStoryPackVerified({
          packUrl,
          expectedSize: packItem.size,
          expectedSha256: packItem.sha256,
          networkFetch,
        });
        packCache.set(packUrl, packPromise);
      }
      const pack = await packPromise;
      const span = pack.entries.get(assetRel);
      if (!span) return;
      const [offset, length] = span;
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0
        || offset + length > pack.byteLength - pack.dataBase) {
        return;
      }
      const mime = assetRel.endsWith(".webp") ? "image/webp" : "image/png";
      const piece = pack.blob.slice(pack.dataBase + offset, pack.dataBase + offset + length, mime);
      const blobUrl = URL.createObjectURL(piece);
      objectUrls.push(blobUrl);
      out[imageUrl] = blobUrl;
    } catch {
      // Fall back to loose pool URL only if pack fetch/verify fails.
      try {
        out[imageUrl] = poolUrl(assetRel, root);
      } catch {
        // Ignore.
      }
    }
  }));

  return { urls: out, dispose };
}
