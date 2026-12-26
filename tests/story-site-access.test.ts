import { afterEach, describe, expect, mock, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { assetConfig } from "../src/config/assets";
import { getPlayerFileKey } from "../src/lib/cache/player-files";
import {
  buildDirectStaticStoryEntry,
  fetchStaticStorySiteIndex,
  fetchStorySite,
} from "../src/lib/story/player-client";
import {
  getIndexedStoryManifestPath,
  getStoryManifestUrl,
  isStorySiteRegion,
  type StoryPickerStory,
} from "../src/lib/story/player-data";

describe("direct static story-site browser access (no /api/v1/story-site backend)", () => {
  const savedConfig = {
    storyPoolCdn: assetConfig.storyPoolCdn,
    poolCdn: assetConfig.poolCdn,
    storySite: assetConfig.storySite,
    storySiteJp: assetConfig.storySiteJp,
  };

  afterEach(() => {
    mock.restore();
    Object.assign(assetConfig, savedConfig);
  });

  test("the story-site Next.js proxy routes are removed", () => {
    const appApi = join(import.meta.dir, "..", "src", "app", "api", "v1", "story-site");
    expect(existsSync(appApi)).toBe(false);
  });

  test("accepts only a manifest path naming the same episode inside stories/", () => {
    expect(getIndexedStoryManifestPath("stories/123.json", 123)).toBe("stories/123.json");
    expect(getIndexedStoryManifestPath("stories/jp/123.json", 123)).toBe("stories/jp/123.json");
    for (const [path, advId] of [
      ["stories/124.json", 123],
      ["../stories/123.json", 123],
      ["stories/%2e%2e/123.json", 123],
      ["https://example.invalid/stories/123.json", 123],
      ["/api/v1/story-site/tw/stories/123.json", 123],
      ["stories/123.json?x=1", 123],
      ["stories/jp/other/123.json", 123],
      ["stories/123.json", 0],
    ] as const) {
      expect(getIndexedStoryManifestPath(path, advId)).toBeNull();
    }
  });

  test("only configured story regions are accepted", () => {
    expect(isStorySiteRegion("tw")).toBe(true);
    expect(isStorySiteRegion("jp")).toBe(true);
    expect(isStorySiteRegion("kr")).toBe(false);
    expect(isStorySiteRegion("../../jp")).toBe(false);
  });

  test("sanitizes static index rows onto direct CDN roots and rejects spoofed paths, languages and regions", () => {
    const site = { root: "https://cdn.example.test/moenotes/", server: "tw" as const };
    const valid = buildDirectStaticStoryEntry({
      advId: 123,
      manifest: "stories/123.json",
      languages: ["zh-Hant", "xx", "zh-Hant", "ja"],
      language: "xx",
      titles: { ja: "日本語", "zh-Hant": "繁中" },
      playbackMode: 1,
      size: { common: 100, languages: { ja: 20 } },
    }, site);
    expect(valid).toEqual({
      id: "123",
      advId: 123,
      server: "tw",
      root: "https://cdn.example.test/moenotes",
      manifest: "stories/123.json",
      titles: { ja: "日本語", "zh-Hant": "繁中" },
      languages: ["zh-Hant", "ja"],
      language: "zh-Hant",
      playbackMode: 1,
      audio: true,
      size: { common: 100, languages: { ja: 20 } },
    });
    expect(getStoryManifestUrl(valid!.root, valid!.manifest)).toBe("https://cdn.example.test/moenotes/stories/123.json");

    expect(buildDirectStaticStoryEntry({ advId: 123, manifest: "https://evil.example/123.json", languages: ["ja"] }, site)).toBeNull();
    expect(buildDirectStaticStoryEntry({ advId: 123, manifest: "stories/123.json", languages: [] }, site)).toBeNull();
    expect(buildDirectStaticStoryEntry({ advId: 123, manifest: "stories/123.json", languages: ["ja"], regions: ["jp"] }, site)).toBeNull();
  });

  test("enforces frontend isStoryReleasedForServer gating (dated, missing-date, malformed and untimed stories)", async () => {
    Object.assign(assetConfig, {
      poolCdn: "",
      storyPoolCdn: "",
      storySite: "https://static.example.test/tw",
      storySiteJp: "https://static.example.test/jp",
    });
    const now = Date.UTC(2026, 5, 1);
    const rows = [
      { advId: 1, manifest: "stories/1.json", languages: ["ja"] }, // released main
      { advId: 2, manifest: "stories/2.json", languages: ["ja"] }, // future main
      { advId: 3, manifest: "stories/3.json", languages: ["ja"] }, // missing date
      { advId: 4, manifest: "stories/4.json", languages: ["ja"] }, // malformed date
      { advId: 5, manifest: "stories/5.json", languages: ["ja"] }, // untimed friendship, empty date
      { advId: 6, manifest: "stories/6.json", languages: ["ja"] }, // cloud-only, not in local catalog
    ];
    const stories = [
      { advId: 1, category: "main", servers: ["tw"], releaseDates: { tw: "2026/05/01 00:00:00" } },
      { advId: 2, category: "main", servers: ["tw"], releaseDates: { tw: "2026/07/01 00:00:00" } },
      { advId: 3, category: "main", servers: ["tw"], releaseDates: { tw: "" } },
      { advId: 4, category: "main", servers: ["tw"], releaseDates: { tw: "soon" } },
      { advId: 5, category: "friendship", servers: ["tw"], releaseDates: {} },
    ] as unknown as StoryPickerStory[];

    const metadataFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://static.example.test/tw/stories.json") {
        return Response.json({ format: "ournotes.stories/1", stories: rows });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const entries = await fetchStaticStorySiteIndex(
      { root: assetConfig.storySite, server: "tw" },
      new AbortController().signal,
      { stories, now, metadataFetch },
    );
    expect(entries.map((entry) => entry.advId)).toEqual([1, 5]);
    expect(entries.every((entry) => entry.root === "https://static.example.test/tw")).toBe(true);

    // And fetchStorySite's legacy branch never calls /api/v1/story-site even when env vars try to force a mode.
    process.env.PUBLIC_STORY_POOL_MODE = "proxy";
    try {
      const viaFetchStorySite = await fetchStorySite(new AbortController().signal, { stories, now, metadataFetch });
      expect(viaFetchStorySite.map((entry) => entry.advId)).toEqual([1, 5]);
    } finally {
      delete process.env.PUBLIC_STORY_POOL_MODE;
    }
  });

  test("player IndexedDB caching matches direct CDN content-addressed story blobs, not proxy paths", () => {
    Object.assign(assetConfig, { storySite: "https://storage.bdon.moe/moenotes", storyPoolCdn: "" });
    const hash = "a".repeat(64);
    const directAsset = `https://storage.bdon.moe/moenotes/assets/${hash}.m4a`;
    expect(getPlayerFileKey(directAsset, "https://bdon.moe/tools/story-player")).toBe(directAsset);
    expect(getPlayerFileKey(`${directAsset}?x=1`, "https://bdon.moe/tools/story-player")).toBeNull();
    expect(getPlayerFileKey(`https://bdon.moe/api/v1/story-site/jp/stories/10946/assets/${hash}.m4a`, "https://bdon.moe/tools/story-player")).toBeNull();
  });
});
