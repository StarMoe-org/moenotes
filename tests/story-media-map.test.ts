import { afterEach, describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import {
  DirectPoolSecurityError,
  isValidDirectMediaMap,
  resetDirectStoryPoolCaches,
  resolveDirectStorySource,
} from "../src/lib/story/pool-direct";

const POOL_CDN = "https://pool-cdn.example.test/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const RELEASE_ROOT = `https://cdn.example.test/moenotes-assets/versions/${"c".repeat(64)}`;

function desc(ch = HASH_A, ext = "json") {
  return { asset: `assets/${ch}.${ext}`, size: 120 };
}

function validMediaMap(advId: number, playbackMode: 0 | 1 = 0): Record<string, unknown> {
  const map: Record<string, unknown> = {
    format: "moenotes.story-media-map/1",
    advId,
    asset: `adv_${advId}`,
    playbackMode,
    master: { _id: advId, _advEpisodeAsset: `adv_${advId}`, _titleTextId: "10", _playbackMode: playbackMode },
    resources: [],
    models: { model_a: "models/model_a.json" },
    storyModels: { "Character/Live2D/g/m/model/m": "model_a" },
    audioIndex: { vs: "audio/vs" },
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
    stages: { stg: desc(HASH_B, "json.gz") },
    baseTemplates: {
      sceneBase: desc(HASH_A, "json"),
      uiBase: desc(HASH_B, "json"),
      fontsByLang: { ja: desc(HASH_B, "json.gz") },
    },
    commonMediaFiles: { "audio/vs/a.m4a": desc(HASH_A, "m4a") },
    requires: { cubismCore: true, motionSync: false, baseCommands: ["Talk"] },
    titlesByLang: { ja: `T${advId}` },
    chatStatusTextsByLang: { ja: {} },
    audio: true,
    audioFormat: "aac",
    assetBase: "https://evil.example.test/injected/",
  };
  if (playbackMode === 1) {
    map.overlay = {
      hostKind: "afterlive",
      simpleUiByLang: { ja: desc(HASH_A, "json.gz") },
      simpleFontsByLang: { ja: desc(HASH_A, "json.gz") },
    };
  }
  return map;
}

describe("direct browser story media maps (no backend envelope)", () => {
  const savedConfig = {
    releaseRoot: assetConfig.releaseRoot,
    poolCdn: assetConfig.poolCdn,
    storyPoolCdn: assetConfig.storyPoolCdn,
  };

  afterEach(() => {
    Object.assign(assetConfig, savedConfig);
    resetDirectStoryPoolCaches();
  });

  test("strict media-map validation accepts ADV and Overlay shapes and rejects spoofed paths/descriptors", () => {
    expect(isValidDirectMediaMap(validMediaMap(101, 0), 101)).toBe(true);
    expect(isValidDirectMediaMap(validMediaMap(102, 1), 102)).toBe(true);
    expect(isValidDirectMediaMap(validMediaMap(101, 0), 999)).toBe(false);

    const badModel = validMediaMap(106, 0);
    badModel.models = { bad: "../../evil.json" };
    expect(isValidDirectMediaMap(badModel, 106)).toBe(false);

    const badMaster = validMediaMap(107, 0);
    badMaster.master = { ...(badMaster.master as object), _playbackMode: 1 };
    expect(isValidDirectMediaMap(badMaster, 107)).toBe(false);

    const badOverlay = validMediaMap(108, 1);
    badOverlay.overlay = { hostKind: "afterlive", simpleUiByLang: {}, simpleFontsByLang: {} };
    expect(isValidDirectMediaMap(badOverlay, 108)).toBe(false);

    for (const badAsset of [
      "https://evil.example.test/scene.json",
      "../escape.json",
      `assets/${HASH_A}.json?x=1`,
      "assets/not-a-sha.json",
    ]) {
      const map = validMediaMap(109, 0);
      map.baseTemplates = { ...(map.baseTemplates as object), sceneBase: { asset: badAsset } };
      expect(isValidDirectMediaMap(map, 109)).toBe(false);
    }
  });

  test("Stage 2 browser assembly reads meta/media-maps + meta/adv-field-map + release tables and pins pool URLs", async () => {
    Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT });
    const fontAsset = `assets/${"3".repeat(64)}.json`;
    const map = {
      ...validMediaMap(101, 0),
      commonMediaFiles: {},
      stages: {},
      baseTemplates: {
        sceneBase: desc("4".repeat(64), "json"),
        uiBase: desc("5".repeat(64), "json"),
        fontsByLang: { ja: { asset: fontAsset } },
      },
    } as never;

    const calls: string[] = [];
    const baseFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.includes("/api/")) throw new Error(`backend must not be called: ${url}`);
      if (url === `${STORY_POOL_CDN}meta/media-maps/tw/101.json`) return Response.json(map);
      if (url === `${STORY_POOL_CDN}meta/adv-field-map.json`) return Response.json(DEFAULT_ADV_FIELD_MAP);
      if (url === `${STORY_POOL_CDN}assets/${"4".repeat(64)}.json`) {
        return Response.json({ settings: { playerSettings: { _initializeEpisodes: [] } }, stages: {} });
      }
      if (url === `${STORY_POOL_CDN}assets/${"5".repeat(64)}.json`) {
        return Response.json({ nodes: [], chatStatusTexts: {} });
      }
      if (url.startsWith(`${RELEASE_ROOT}/`)) return Response.json({ _allData: [] });
      if (url.startsWith(STORY_POOL_CDN)) return new Response("{}", { status: 200 });
      throw new Error(`unexpected fetch outside pool/release CDN: ${url}`);
    }) as typeof fetch;

    const session = await resolveDirectStorySource({
      advId: 101,
      region: "tw",
      baseFetch,
      useWorker: false,
    });
    expect(session.mode).toBe("stage2");
    expect(session.src).toBe(`${STORY_POOL_CDN}stories/101.json`);
    expect(JSON.stringify(session.manifest)).not.toContain("evil.example.test");
    expect(calls.some((url) => url.startsWith(`${STORY_POOL_CDN}meta/media-maps/tw/101.json`))).toBe(true);
    expect(calls.some((url) => url.startsWith(`${STORY_POOL_CDN}meta/adv-field-map.json`))).toBe(true);
    expect(calls.filter((url) => url.startsWith(`${RELEASE_ROOT}/`))).toHaveLength(5);
  });

  test("invalid media map fails closed (never falls back to thin manifest or fetches spoofed URLs)", async () => {
    Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT });
    const evil = validMediaMap(109, 0);
    evil.baseTemplates = { ...(evil.baseTemplates as object), sceneBase: { asset: "https://evil.example.test/scene.json" } };

    const calls: string[] = [];
    await expect(resolveDirectStorySource({
      advId: 109,
      region: "tw",
      baseFetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("media-maps")) return Response.json(evil);
        if (url.includes("manifests")) throw new Error("must not fall back to thin manifest after a validation refusal");
        return Response.json({});
      }) as typeof fetch,
      useWorker: false,
    })).rejects.toBeInstanceOf(DirectPoolSecurityError);
    expect(calls.every((url) => url.includes("media-maps"))).toBe(true);
  });
});
