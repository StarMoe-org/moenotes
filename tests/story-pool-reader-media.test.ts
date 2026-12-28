import { afterEach, describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { createStoryAudioPackResolver, shouldSuppressReleaseVoiceFallback } from "../src/lib/story/audio-pack";
import { resetStoryPoolMetadataCaches } from "../src/lib/story/pool-metadata";
import {
  findPoolMediaImageAsset,
  isStoryPoolReaderMediaActive,
  loadStoryPoolReaderImages,
  mapStoryPoolImageUrls,
  resolvePoolMediaImageUrl,
  storyPoolImageAssetName,
  storyReaderPreloadVoiceUrls,
} from "../src/lib/story/pool-media";
import { resetMnpkPackCaches as resetStoryPackCaches } from "../src/lib/packs/mnpk";
import type { StoryMediaMap } from "../src/lib/story/pool-metadata";
import type { ParsedStoryScript } from "../src/lib/story/parser";

const STORY_POOL_CDN = "https://pool-cdn.example.test/pool/story-pool/";
const RELEASE_ROOT = "https://storage-next.example.test/moenotes-assets/current";
const STILL_HASH = "81d216b03c3403238c0c7aaa463b05a31f9d999e84a73ad852ce8b656fa6f2cb";
const STAGE_HASH = "a34ec7b905debab90788659c3de873e1700135d9c91ce255b36b4de77e4f17b4";
const VOICE_HASH = "3d6ceea9bb8c57f985156d6334d83eb78a8a36a936d0136a3bcc8e966a1448cb";

const savedConfig = {
  poolCdn: assetConfig.poolCdn,
  storyPoolCdn: assetConfig.storyPoolCdn,
  releaseRoot: assetConfig.releaseRoot,
};

afterEach(() => {
  Object.assign(assetConfig, savedConfig);
  resetStoryPoolMetadataCaches();
});

function mediaMap(commonMediaFiles: Record<string, { asset: string; size?: number }>): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1" as const,
    advId: 10000,
    asset: "adv_script_mygo_001_1_01",
    playbackMode: 0,
    master: { _playbackMode: 0, _titleTextId: "t" },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: { adv_voice_mygo_001_1_01: "audio/adv_voice_mygo_001_1_01" },
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
    stages: {},
    baseTemplates: {
      sceneBase: { asset: `assets/${"1".repeat(64)}.json` },
      uiBase: { asset: `assets/${"2".repeat(64)}.json` },
      fontsByLang: {},
    },
    commonMediaFiles,
    requires: { cubismCore: true, motionSync: false, baseCommands: [] },
    titlesByLang: {},
    chatStatusTextsByLang: {},
    audio: true,
    audioFormat: "aac",
  };
}

const stillReleaseUrl = `${RELEASE_ROOT}/zh-Hans/Adv/Still/anime/adv_still_anime_000001/data/adv_still_anime_000001/adv_still_anime_000001.webp`;
const stageReleaseUrl = `${RELEASE_ROOT}/zh-Hans/Adv/Stage/adv_bkg_stage_000021/data/adv_bkg_stage_000021/adv_bkg_stage_000021.webp`;

describe("story script reader pool media resolution", () => {
  test("maps release still and background URLs to unpacked story-pool textures, rejecting unsafe descriptors", () => {
    Object.assign(assetConfig, { poolCdn: "https://pool-cdn.example.test/pool/", storyPoolCdn: STORY_POOL_CDN });
    const map = mediaMap({
      [`textures/adv_still_anime_000001-4f378e15.png`]: { asset: `assets/${STILL_HASH}.png`, size: 10 },
      [`textures/adv_bkg_stage_000021-d29d7375.png`]: { asset: `assets/${STAGE_HASH}.png`, size: 20 },
      "textures/adv_still_bad-evil.png": { asset: "../escape.png" },
    });

    expect(storyPoolImageAssetName(stillReleaseUrl)).toBe("adv_still_anime_000001");
    expect(findPoolMediaImageAsset(map, stillReleaseUrl)).toBe(`assets/${STILL_HASH}.png`);
    expect(resolvePoolMediaImageUrl(map, stillReleaseUrl, STORY_POOL_CDN))
      .toBe(`${STORY_POOL_CDN}assets/${STILL_HASH}.png`);
    expect(resolvePoolMediaImageUrl(map, stageReleaseUrl, STORY_POOL_CDN))
      .toBe(`${STORY_POOL_CDN}assets/${STAGE_HASH}.png`);
    expect(resolvePoolMediaImageUrl(map, `${RELEASE_ROOT}/zh-Hans/Adv/Still/x/data/x/adv_still_bad.webp`, STORY_POOL_CDN)).toBeNull();
    expect(resolvePoolMediaImageUrl(map, `${RELEASE_ROOT}/zh-Hans/Adv/Still/missing.webp`, STORY_POOL_CDN)).toBeNull();

    expect(mapStoryPoolImageUrls(map, [stillReleaseUrl, stageReleaseUrl], STORY_POOL_CDN)).toEqual({
      [stillReleaseUrl]: `${STORY_POOL_CDN}assets/${STILL_HASH}.png`,
      [stageReleaseUrl]: `${STORY_POOL_CDN}assets/${STAGE_HASH}.png`,
    });
  });

  test("suppresses raw voice preload URLs when pool media is active, preserving legacy preload otherwise", () => {
    const script = {
      lines: [0, 1, 2, 3, 4].map((i) => ({ voiceUrls: [`https://cdn/${i}.m4a`] })),
    } as unknown as Pick<ParsedStoryScript, "lines">;

    Object.assign(assetConfig, { poolCdn: "https://pool-cdn.example.test/pool/", storyPoolCdn: STORY_POOL_CDN });
    expect(isStoryPoolReaderMediaActive(10000)).toBe(true);
    expect(storyReaderPreloadVoiceUrls(script, 0, isStoryPoolReaderMediaActive(10000))).toEqual([]);

    Object.assign(assetConfig, { storyPoolCdn: "" });
    expect(isStoryPoolReaderMediaActive(10000)).toBe(false);
    expect(storyReaderPreloadVoiceUrls(script, 0, false)).toEqual(["https://cdn/1.m4a", "https://cdn/2.m4a", "https://cdn/3.m4a"]);
  });

  test("resolveVoiceUrl falls back to loose story-pool m4a (pack absent or pack fails) instead of 404 release voice", async () => {
    Object.assign(assetConfig, { poolCdn: "https://pool-cdn.example.test/pool/", storyPoolCdn: STORY_POOL_CDN });
    const voiceAsset = `assets/${VOICE_HASH}.m4a`;
    const mapWithoutPacks = mediaMap({
      "audio/adv_voice_mygo_001_1_01/adv_voice_mygo_001_1_01_001.m4a": { asset: voiceAsset, size: 100 },
    });
    const metadataFetch = (async () => Response.json(mapWithoutPacks)) as typeof fetch;
    const resolver = createStoryAudioPackResolver({
      advId: 10000,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch: (async () => { throw new Error("no pack expected"); }) as typeof fetch,
    });
    try {
      const releaseVoiceUrl = `${RELEASE_ROOT}/zh-Hans/Cri/Sound/adv_voice_mygo_001_1_01/adv_voice_mygo_001_1_01_001.m4a`;
      expect(await resolver.resolveVoiceUrl({ sheet: "adv_voice_mygo_001_1_01", cue: "adv_voice_mygo_001_1_01_001" }, releaseVoiceUrl))
        .toBe(`${STORY_POOL_CDN}${voiceAsset}`);
    } finally {
      resolver.dispose();
    }
  });

  test("unknown pool cue returns empty string for guaranteed-404 releaseRoot CRI voices, while legacy mode keeps fallbackUrl", async () => {
    Object.assign(assetConfig, { poolCdn: "https://pool-cdn.example.test/pool/", storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT });
    const map = mediaMap({});
    const metadataFetch = (async () => Response.json(map)) as typeof fetch;
    const releaseVoiceUrl = `${RELEASE_ROOT}/zh-Hans/Cri/Sound/adv_voice_missing/adv_voice_missing_001.m4a`;

    expect(shouldSuppressReleaseVoiceFallback(releaseVoiceUrl, STORY_POOL_CDN, RELEASE_ROOT)).toBe(true);
    expect(shouldSuppressReleaseVoiceFallback(releaseVoiceUrl, "", RELEASE_ROOT)).toBe(false);
    expect(shouldSuppressReleaseVoiceFallback("https://other-cdn.example.test/a.m4a", STORY_POOL_CDN, RELEASE_ROOT)).toBe(false);

    const poolResolver = createStoryAudioPackResolver({ advId: 10000, region: "tw", storyPoolCdn: STORY_POOL_CDN, metadataFetch });
    expect(await poolResolver.resolveVoiceUrl({ sheet: "adv_voice_missing", cue: "adv_voice_missing_001" }, releaseVoiceUrl)).toBe("");
    poolResolver.dispose();

    const legacyResolver = createStoryAudioPackResolver({ advId: 10000, region: "tw", storyPoolCdn: "", metadataFetch });
    expect(await legacyResolver.resolveVoiceUrl({ sheet: "adv_voice_missing", cue: "adv_voice_missing_001" }, releaseVoiceUrl)).toBe(releaseVoiceUrl);
    legacyResolver.dispose();
  });

  test("loadStoryPoolReaderImages extracts packed/pruned small stills from MNPK/1 packs and keeps unpacked stills direct", async () => {
    Object.assign(assetConfig, { poolCdn: "https://pool-cdn.example.test/pool/", storyPoolCdn: STORY_POOL_CDN });
    resetStoryPackCaches();

    const packedPng = new Uint8Array(1024);
    packedPng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const packedAsset = `assets/${STILL_HASH}.png`;
    const unpackedAsset = `assets/${STAGE_HASH}.png`;

    // Build a valid MNPK/1 pack containing packedAsset
    const headerObj = { format: "moenotes.static-pack/1", kind: "story", entries: { [packedAsset]: [0, packedPng.byteLength] } };
    const headerJson = new TextEncoder().encode(JSON.stringify(headerObj));
    const paddedLen = Math.max(64, (headerJson.byteLength + 3) & ~3);
    const packBytes = new Uint8Array(16 + paddedLen + packedPng.byteLength);
    packBytes.set(new TextEncoder().encode("MNPK0001"), 0);
    const dv = new DataView(packBytes.buffer);
    dv.setUint32(8, paddedLen, true);
    dv.setUint32(12, 1, true);
    packBytes.set(headerJson, 16);
    packBytes.fill(0x20, 16 + headerJson.byteLength, 16 + paddedLen);
    packBytes.set(packedPng, 16 + paddedLen);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", packBytes));
    const packSha = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
    const packPath = `packs/${packSha}.pack`;

    const map = mediaMap({
      "textures/adv_still_anime_000001-4f378e15.png": { asset: packedAsset, size: packedPng.byteLength },
      "textures/adv_bkg_stage_000021-d29d7375.png": { asset: unpackedAsset, size: 2_000_000 },
    });
    map.packs = {
      version: 1,
      items: [{ kind: "story", path: packPath, size: packBytes.byteLength, sha256: packSha, provides: [packedAsset] }],
    };

    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("meta/media-maps/tw/10000.json")) return Response.json(map);
      if (url.endsWith(packPath)) return new Response(packBytes, { status: 200, headers: { "content-type": "application/octet-stream" } });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const loaded = await loadStoryPoolReaderImages(10000, "tw", [stillReleaseUrl, stageReleaseUrl], {
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch: fetcher,
      networkFetch: fetcher,
    });
    try {
      expect(loaded.urls[stillReleaseUrl]?.startsWith("blob:")).toBe(true);
      expect(loaded.urls[stageReleaseUrl]).toBe(`${STORY_POOL_CDN}${unpackedAsset}`);
    } finally {
      loaded.dispose();
      resetStoryPackCaches();
    }
  });
});
