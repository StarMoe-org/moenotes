import { cacheConfig } from "@/config/cache";
import { cachedFetch } from "@/lib/cache/cached-fetch";

export interface LoadedCanvasImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  url: string;
  bytes: number;
}

export interface ProfileImageLoaderOptions {
  maxEntries?: number;
  maxBytes?: number;
  decodeBlob?: (blob: Blob) => Promise<ImageBitmap>;
  fetchResponse?: (url: string) => Promise<Response>;
}

const DEFAULT_MAX_ENTRIES = 64;
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;
const HTTP_URL_RE = /^https?:\/\//i;

function estimateBitmapBytes(width: number, height: number): number {
  return Math.max(1, width) * Math.max(1, height) * 4;
}

function closeBitmapSafe(bitmap: ImageBitmap): void {
  try {
    bitmap.close();
  } catch {
    // Ignore already-closed bitmaps.
  }
}

async function matchImageCacheStorage(url: string): Promise<Response | null> {
  if (typeof caches === "undefined" || !HTTP_URL_RE.test(url)) return null;
  try {
    const bareUrl = url.split("#", 1)[0] ?? url;
    const cache = await caches.open(cacheConfig.images.cacheName);
    const matched = await cache.match(bareUrl);
    if (matched && matched.ok && matched.type !== "opaque") {
      return matched;
    }
  } catch {
    // Ignore Cache Storage read failures and fall through to cachedFetch.
  }
  return null;
}

/**
 * Loads and caches decoded ImageBitmap instances for canvas rendering and export.
 * Deduplicates concurrent requests per URL, reuses SW Cache Storage when present,
 * routes misses through cachedFetch, and evicts unpinned entries in LRU order.
 */
export class ProfileImageLoader {
  private readonly completed = new Map<string, LoadedCanvasImage>();
  private readonly inFlight = new Map<string, Promise<LoadedCanvasImage>>();
  private readonly pinnedUrls = new Set<string>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly decodeBlob: (blob: Blob) => Promise<ImageBitmap>;
  private readonly customFetch?: ((url: string) => Promise<Response>) | undefined;
  private totalBytes = 0;
  private generation = 0;

  constructor(options: ProfileImageLoaderOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.maxBytes = Math.max(1, options.maxBytes ?? DEFAULT_MAX_BYTES);
    this.decodeBlob = options.decodeBlob ?? ((blob) => createImageBitmap(blob));
    this.customFetch = options.fetchResponse;
  }

  setPinnedUrls(urls: Iterable<string>): void {
    this.pinnedUrls.clear();
    for (const url of urls) {
      if (url) this.pinnedUrls.add(url);
    }
    this.evictIfNeeded();
  }

  getStats(): { entries: number; bytes: number } {
    return {
      entries: this.completed.size,
      bytes: this.totalBytes,
    };
  }

  getCached(url: string): LoadedCanvasImage | null {
    const entry = this.completed.get(url);
    if (!entry) return null;
    this.touchEntry(url, entry);
    return entry;
  }

  load(url: string): Promise<LoadedCanvasImage> {
    if (!url) {
      return Promise.reject(new Error("Image URL cannot be empty."));
    }

    const cached = this.completed.get(url);
    if (cached) {
      this.touchEntry(url, cached);
      return Promise.resolve(cached);
    }

    const existing = this.inFlight.get(url);
    if (existing) {
      return existing;
    }

    const startGeneration = this.generation;
    const task = this.fetchAndDecode(url, startGeneration).finally(() => {
      if (this.inFlight.get(url) === task) {
        this.inFlight.delete(url);
      }
    });

    this.inFlight.set(url, task);
    return task;
  }

  async preload(urls: readonly string[]): Promise<void> {
    const uniqueUrls = Array.from(new Set(urls.filter((url) => url.length > 0)));
    if (uniqueUrls.length === 0) return;
    await Promise.allSettled(uniqueUrls.map((url) => this.load(url)));
  }

  dispose(): void {
    this.generation += 1;
    for (const entry of this.completed.values()) {
      closeBitmapSafe(entry.bitmap);
    }
    this.completed.clear();
    this.inFlight.clear();
    this.pinnedUrls.clear();
    this.totalBytes = 0;
  }

  private touchEntry(url: string, entry: LoadedCanvasImage): void {
    this.completed.delete(url);
    this.completed.set(url, entry);
  }

  private setEntry(url: string, entry: LoadedCanvasImage): void {
    const previous = this.completed.get(url);
    if (previous) {
      this.totalBytes -= previous.bytes;
      this.completed.delete(url);
      if (previous.bitmap !== entry.bitmap) {
        closeBitmapSafe(previous.bitmap);
      }
    }
    this.completed.set(url, entry);
    this.totalBytes += entry.bytes;
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    while (this.completed.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      let victimKey: string | null = null;
      let victimEntry: LoadedCanvasImage | null = null;

      for (const [key, entry] of this.completed.entries()) {
        if (!this.pinnedUrls.has(key)) {
          victimKey = key;
          victimEntry = entry;
          break;
        }
      }

      if (!victimKey || !victimEntry) {
        break;
      }

      this.completed.delete(victimKey);
      this.totalBytes = Math.max(0, this.totalBytes - victimEntry.bytes);
      closeBitmapSafe(victimEntry.bitmap);
    }
  }

  private async fetchAndDecode(url: string, startGeneration: number): Promise<LoadedCanvasImage> {
    let response: Response | null = null;
    if (this.customFetch) {
      response = await this.customFetch(url);
    } else {
      response = await matchImageCacheStorage(url);
      if (!response) {
        const isLocalScheme = url.startsWith("blob:") || url.startsWith("data:");
        response = await cachedFetch(
          url,
          isLocalScheme ? undefined : { mode: "cors", credentials: "omit" },
        );
      }
    }

    if (!response.ok) {
      throw new Error(`Failed to load image (${response.status}): ${url}`);
    }

    const blob = await response.blob();
    const bitmap = await this.decodeBlob(blob);

    if (this.generation !== startGeneration) {
      closeBitmapSafe(bitmap);
      throw new Error("ProfileImageLoader was disposed before image load completed.");
    }

    const loaded: LoadedCanvasImage = {
      bitmap,
      width: bitmap.width,
      height: bitmap.height,
      url,
      bytes: estimateBitmapBytes(bitmap.width, bitmap.height),
    };
    this.setEntry(url, loaded);
    return loaded;
  }
}
