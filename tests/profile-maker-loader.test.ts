import { describe, expect, test } from "bun:test";
import { ProfileImageLoader } from "../src/lib/profile-maker/image-loader";

function makeFakeBitmap(width: number, height: number, closedOut: string[], id: string): ImageBitmap {
  return {
    width,
    height,
    close: () => {
      closedOut.push(id);
    },
  } as unknown as ImageBitmap;
}

describe("profile-maker image loader LRU", () => {
  test("evicts oldest unpinned bitmaps when exceeding maxEntries or maxBytes and closes them", async () => {
    const closed: string[] = [];
    const loader = new ProfileImageLoader({
      maxEntries: 3,
      maxBytes: 10 * 10 * 4 * 2, // enough for 2 10x10 bitmaps (800 bytes)
      fetchResponse: async (url) => new Response(url, { status: 200 }),
      decodeBlob: async (blob) => makeFakeBitmap(10, 10, closed, await blob.text()),
    });

    await loader.load("https://example.invalid/a.png");
    await loader.load("https://example.invalid/b.png");
    expect(loader.getStats()).toEqual({ entries: 2, bytes: 800 });
    expect(closed).toEqual([]);

    // Touching a.png promotes it to MRU so b.png is evicted when c.png loads
    expect(loader.getCached("https://example.invalid/a.png")?.url).toBe("https://example.invalid/a.png");
    await loader.load("https://example.invalid/c.png");
    expect(loader.getStats()).toEqual({ entries: 2, bytes: 800 });
    expect(closed).toEqual(["https://example.invalid/b.png"]);
    expect(loader.getCached("https://example.invalid/b.png")).toBeNull();

    // Pinning a.png protects it even when it is oldest; c.png gets evicted instead
    loader.setPinnedUrls(["https://example.invalid/a.png"]);
    await loader.load("https://example.invalid/d.png");
    expect(loader.getCached("https://example.invalid/a.png")).not.toBeNull();
    expect(loader.getCached("https://example.invalid/c.png")).toBeNull();
    expect(closed).toContain("https://example.invalid/c.png");

    loader.dispose();
    expect(loader.getStats()).toEqual({ entries: 0, bytes: 0 });
    expect(closed).toContain("https://example.invalid/a.png");
    expect(closed).toContain("https://example.invalid/d.png");
  });

  test("deduplicates concurrent loads and rejects empty URLs", async () => {
    let fetchCount = 0;
    const closed: string[] = [];
    const loader = new ProfileImageLoader({
      fetchResponse: async (url) => {
        fetchCount += 1;
        return new Response(url, { status: 200 });
      },
      decodeBlob: async (blob) => makeFakeBitmap(4, 4, closed, await blob.text()),
    });

    await expect(loader.load("")).rejects.toThrow();

    const [first, second] = await Promise.all([
      loader.load("https://example.invalid/same.png"),
      loader.load("https://example.invalid/same.png"),
    ]);
    expect(first).toBe(second);
    expect(fetchCount).toBe(1);
    loader.dispose();
  });
});
