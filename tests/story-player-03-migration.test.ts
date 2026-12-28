import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assetConfig } from "../src/config/assets";
import { fetchStorySite } from "../src/lib/story/player-client";
import type { StoryPickerStory } from "../src/lib/story/player-data";

const root = resolve(import.meta.dir, "..");
const saved = { poolCdn: assetConfig.poolCdn, storyPoolCdn: assetConfig.storyPoolCdn };

afterEach(() => {
  Object.assign(assetConfig, saved);
});

describe("ournotes-player 0.3 migration", () => {
  test("Stage 2 assembly and frontend pool-direct modules are removed; old 0.1.8 patch is gone", () => {
    expect(existsSync(resolve(root, "src/lib/story/assembly"))).toBe(false);
    expect(existsSync(resolve(root, "src/lib/story/pool-direct.ts"))).toBe(false);
    expect(existsSync(resolve(root, "patches/ournotes-player@0.1.8.patch"))).toBe(false);
  });

  test("installed ournotes-player/story and /live2d expose 0.3 pool/model entry points and patched fixes", async () => {
    const storyMod = await import("ournotes-player/story");
    expect(typeof storyMod.fetchStoryIndex).toBe("function");
    expect(typeof storyMod.StoryPlayer.create).toBe("function");
    expect(storyMod.STORY_MANIFEST_FORMAT).toBe("moenotes.story-media-map/1");
    expect(storyMod.STORY_MANIFEST_FORMATS).toContain("ournotes.story-manifest/2");

    const live2dMod = await import("ournotes-player/live2d");
    expect(typeof live2dMod.loadModelStore).toBe("function");
    expect(live2dMod.ModelPlayer.prototype.ensureMotion).toBeDefined();
  });

  test("fetchStorySite reads pool indexes through player fetchStoryIndex, applies release gating, and never hits backend /api/", async () => {
    Object.assign(assetConfig, {
      poolCdn: "https://storage-next.example.test/moenotes-assets/pool",
      storyPoolCdn: "https://storage-next.example.test/moenotes-assets/pool/story-pool/",
    });
    const now = Date.parse("2026-06-01T00:00:00Z");
    const localStories = [
      { advId: 101, category: "main", servers: ["tw"], releaseDates: { tw: "2026-05-01 00:00:00" } },
      { advId: 102, category: "main", servers: ["tw"], releaseDates: { tw: "2026-12-01 00:00:00" } },
    ] as unknown as StoryPickerStory[];
    const calls: string[] = [];
    const metadataFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.endsWith("meta/pool-ready-tw.json") || url.endsWith("meta/pool-ready-jp.json")) {
        const region = url.includes("-jp.") ? "jp" : "tw";
        return Response.json({
          format: "moenotes.story-index-lite/1",
          region,
          stories: [
            { advId: 101, languages: ["ja", "zh-Hant"], title: "Released", language: "ja", titles: {} },
            { advId: 102, languages: ["ja"], title: "Unreleased", language: "ja", titles: {} },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const entries = await fetchStorySite(new AbortController().signal, { metadataFetch, stories: localStories, now });
    expect(entries.map((e) => e.advId)).toEqual([101]);
    expect(entries.every((e) => e.manifest === `meta/media-maps/${e.server}/101.json`)).toBe(true);
    expect(calls.some((u) => u.includes("/api/"))).toBe(false);
    expect(calls.every((u) => u.includes("pool-ready-"))).toBe(true);
  });

  test("Dockerfile forwards PUBLIC_ASSET_POOL_CDN and PUBLIC_ASSET_RELEASE_ROOT build args", () => {
    const dockerfile = readFileSync(resolve(root, "Dockerfile"), "utf8");
    expect(dockerfile).not.toContain("PUBLIC_STORY_POOL_MODE");
    for (const name of ["PUBLIC_ASSET_POOL_CDN", "PUBLIC_ASSET_RELEASE_ROOT"]) {
      expect(dockerfile).toContain(`ARG ${name}=`);
    }
  });
});
