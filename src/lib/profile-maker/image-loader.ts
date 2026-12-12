import { cachedFetch } from "@/lib/cache/cached-fetch";

export interface LoadedCanvasImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  url: string;
}

/**
 * Loads and caches decoded ImageBitmap instances for canvas rendering and export.
 * Deduplicates concurrent requests per URL and routes HTTP(S)/static fetches through cachedFetch.
 */
export class ProfileImageLoader {
  private readonly completed = new Map<string, LoadedCanvasImage>();
  private readonly inFlight = new Map<string, Promise<LoadedCanvasImage>>();
  private generation = 0;

  getCached(url: string): LoadedCanvasImage | null {
    return this.completed.get(url) ?? null;
  }

  load(url: string): Promise<LoadedCanvasImage> {
    if (!url) {
      return Promise.reject(new Error("Image URL cannot be empty."));
    }

    const cached = this.completed.get(url);
    if (cached) {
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
      try {
        entry.bitmap.close();
      } catch {
        // Ignore already-closed bitmaps.
      }
    }
    this.completed.clear();
    this.inFlight.clear();
  }

  private async fetchAndDecode(url: string, startGeneration: number): Promise<LoadedCanvasImage> {
    const isLocalScheme = url.startsWith("blob:") || url.startsWith("data:");
    const response = await cachedFetch(
      url,
      isLocalScheme ? undefined : { mode: "cors", credentials: "omit" },
    );

    if (!response.ok) {
      throw new Error(`Failed to load image (${response.status}): ${url}`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    const bytes = await response.arrayBuffer();
    const blob = new Blob([bytes], contentType ? { type: contentType } : undefined);
    const bitmap = await createImageBitmap(blob);

    if (this.generation !== startGeneration) {
      try {
        bitmap.close();
      } catch {
        // Ignore close failure on disposed loader.
      }
      throw new Error("ProfileImageLoader was disposed before image load completed.");
    }

    const loaded: LoadedCanvasImage = {
      bitmap,
      width: bitmap.width,
      height: bitmap.height,
      url,
    };
    this.completed.set(url, loaded);
    return loaded;
  }
}
