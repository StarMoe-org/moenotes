import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { buildPublicEnv } from "../src/config/public-env";
import { fetchStorySite } from "../src/lib/story/player-client";
import { resetDirectStoryPoolCaches } from "../src/lib/story/pool-direct";
import type { StoryPickerStory } from "../src/lib/story/player-data";

describe("direct browser story client (static CDN only)", () => {
  const savedConfig = {
    poolCdn: assetConfig.poolCdn,
    storyPoolCdn: assetConfig.storyPoolCdn,
    storySite: assetConfig.storySite,
    storySiteJp: assetConfig.storySiteJp,
  };

  afterEach(() => {
    mock.restore();
    Object.assign(assetConfig, savedConfig);
    resetDirectStoryPoolCaches();
  });

  function pickerStory(advId: number, server: "tw" | "jp", startAt: string): StoryPickerStory {
    return {
      advId,
      assetServer: server,
      category: "event",
      title: `EP${advId}`,
      servers: [server],
      releaseDates: { [server]: startAt },
      groupId: "chapter:1",
      groupTitle: "Group",
      groupSubtitle: "",
      groupImage: "",
      episodeLabel: "",
      episodeKind: null,
      episodeNote: "",
      image: "",
      searchText: "",
    };
  }

  test("removed PUBLIC_STORY_POOL_MODE / STORY_POOL_INTERNAL_ROOT are never inlined into browser env", () => {
    const env = buildPublicEnv(
      {
        PUBLIC_STORY_POOL_MODE: "off",
        STORY_POOL_INTERNAL_ROOT: "https://internal.example.test/pool",
        PUBLIC_ASSET_POOL_CDN: "https://pool.example.test/pool",
      },
      { version: "1.0.0", revision: "abc123" },
    );
    expect("PUBLIC_STORY_POOL_MODE" in env).toBe(false);
    expect("STORY_POOL_INTERNAL_ROOT" in env).toBe(false);
    expect(env.PUBLIC_ASSET_POOL_CDN).toBe("https://pool.example.test/pool");
  });

  test("with storyPoolCdn set, fetchStorySite reads meta/pool-ready-<region>.json directly with release gating", async () => {
    const storyPoolCdn = "https://pool-cdn.example.test/pool/story-pool/";
    Object.assign(assetConfig, { poolCdn: "https://pool-cdn.example.test/pool/", storyPoolCdn });
    const now = Date.UTC(2026, 5, 1);
    const requested: string[] = [];
    const metadataFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requested.push(url);
      if (url.endsWith("pool-ready-tw.json")) {
        return Response.json({
          format: "moenotes.story-index-lite/1",
          stories: [
            { advId: 101, languages: ["ja", "zh-Hant"], title: "Released" },
            { advId: 102, languages: ["ja"], title: "Unreleased" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const entries = await fetchStorySite(new AbortController().signal, {
      metadataFetch,
      now,
      stories: [
        pickerStory(101, "tw", "2026/05/01 00:00:00"),
        pickerStory(102, "tw", "2026/12/01 00:00:00"),
      ],
    });
    expect(entries.map((entry) => entry.advId)).toEqual([101]);
    expect(entries[0]?.root).toBe(storyPoolCdn.replace(/\/+$/, ""));
    expect(entries[0]?.manifest).toBe("meta/media-maps/tw/101.json");
    expect(requested).toEqual([
      `${storyPoolCdn}meta/pool-ready-tw.json`,
      `${storyPoolCdn}meta/pool-ready-jp.json`,
    ]);
  });

  test("when storyPoolCdn is set and every pool-ready fails, it never falls back to static stories.json or a backend route", async () => {
    const storyPoolCdn = "https://pool-cdn.example.test/pool/story-pool/";
    Object.assign(assetConfig, {
      poolCdn: "https://pool-cdn.example.test/pool/",
      storyPoolCdn,
      storySite: "https://legacy.example.test",
      storySiteJp: "https://legacy-jp.example.test",
    });
    const requested: string[] = [];
    const metadataFetch = (async (input: RequestInfo | URL) => {
      requested.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    await expect(fetchStorySite(new AbortController().signal, { metadataFetch })).rejects.toThrow();
    expect(requested.every((url) => url.startsWith(`${storyPoolCdn}meta/pool-ready-`))).toBe(true);
    expect(requested.some((url) => url.endsWith("/stories.json") || url.includes("/api/"))).toBe(false);
  });

  test("with storyPoolCdn unset, fetchStorySite reads stories.json from storySite/storySiteJp directly in the browser", async () => {
    Object.assign(assetConfig, {
      poolCdn: "",
      storyPoolCdn: "",
      storySite: "https://static-tw.example.test",
      storySiteJp: "https://static-jp.example.test",
    });
    const now = Date.UTC(2026, 5, 1);
    const requested: string[] = [];
    spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requested.push(url);
      if (url === "https://static-tw.example.test/stories.json") {
        return Response.json({
          format: "ournotes.stories/1",
          stories: [
            { advId: 201, manifest: "stories/201.json", languages: ["zh-Hant"], language: "zh-Hant" },
            { advId: 202, manifest: "stories/202.json", languages: ["zh-Hant"], language: "zh-Hant" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch);

    const entries = await fetchStorySite(new AbortController().signal, {
      now,
      stories: [
        pickerStory(201, "tw", "2026/05/01 00:00:00"),
        pickerStory(202, "tw", "2099/01/01 00:00:00"),
      ],
    });
    expect(entries.map((entry) => [entry.advId, entry.root, entry.manifest])).toEqual([
      [201, "https://static-tw.example.test", "stories/201.json"],
    ]);
    expect(requested.sort()).toEqual([
      "https://static-jp.example.test/stories.json",
      "https://static-tw.example.test/stories.json",
    ]);
    expect(requested.some((url) => url.includes("/api/"))).toBe(false);
  });
});
