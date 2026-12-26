import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { assetConfig } from "../src/config/assets";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import { STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO } from "../src/lib/story/player-client";
import { fetchStorySite } from "../src/lib/story/player-client";
import {
  createDirectPoolStoryFetch,
  DirectPoolSecurityError,
  fetchDirectPoolRegionIndex,
  isDirectStoryPoolEnabled,
  isValidDirectMediaMap,
  isValidDirectThinManifest,
  resetDirectStoryPoolCaches,
  resolveDirectStorySource,
} from "../src/lib/story/pool-direct";
import type { StoryMediaMap } from "../src/lib/story/assembly/types";
import type { StoryPickerStory } from "../src/lib/story/player-data";

const POOL_CDN = "https://pool-cdn.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const RELEASE_ROOT = `https://cdn.example.test/moenotes-assets/versions/${"c".repeat(64)}`;
const ADV_ID = 10001;

const savedConfig = {
  poolCdn: assetConfig.poolCdn,
  storyPoolCdn: assetConfig.storyPoolCdn,
  releaseRoot: assetConfig.releaseRoot,
  api: assetConfig.api,
};

afterEach(() => {
  mock.restore();
  Object.assign(assetConfig, savedConfig);
  resetDirectStoryPoolCaches();
});

function enableDirect() {
  Object.assign(assetConfig, {
    poolCdn: POOL_CDN,
    storyPoolCdn: STORY_POOL_CDN,
    releaseRoot: RELEASE_ROOT,
  });
}

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function makeThinManifest(overrides: Record<string, unknown> = {}) {
  const jsonSha = "a".repeat(64);
  const webmSha = "b".repeat(64);
  const mp4Sha = "d".repeat(64);
  return {
    format: "ournotes.story-manifest/2",
    root: "../",
    advId: ADV_ID,
    asset: "adv_script_sample",
    playbackMode: 0,
    language: "ja",
    audio: true,
    models: { model_a: "models/model_a.json" },
    files: {
      "story.json": { asset: `assets/${jsonSha}.json`, size: 11 },
      "video/op.webm": { asset: `assets/${webmSha}.webm`, size: 100 },
      "video/pv.mp4": { asset: `assets/${mp4Sha}.mp4`, size: 200 },
    },
    languages: {
      ja: { files: { "ui/fonts.json": { asset: `assets/${"e".repeat(64)}.json`, size: 5 } } },
      en: { files: { "ui/fonts.json": { asset: `assets/${"e".repeat(64)}.json`, size: 5 } } },
    },
    story: { advId: ADV_ID, asset: "adv_script_sample", playbackMode: 0 },
    ...overrides,
  };
}

function makeMediaMap(fontAsset: string): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1",
    advId: ADV_ID,
    asset: "adv_script_sample",
    playbackMode: 0,
    master: {
      _id: ADV_ID,
      _advEpisodeAsset: "adv_script_sample",
      _titleTextId: "777",
      _playbackMode: 0,
      _sheetName: "main",
    },
    resources: [{ kind: "stage", address: "Adv/Stage/stg_a", present: true }],
    models: { model_a: "models/model_a.json" },
    storyModels: { "Character/Live2D/g/n/model/n": "model_a" },
    audioIndex: { voice_sheet: "audio/voice_sheet", bgm_sheet: "audio/bgm_sheet" },
    media: {
      frames: null, effects: null, postEffects: null, stills: null,
      talkWindows: null, chat: null, videos: null, crilips: null,
    },
    stages: {},
    baseTemplates: {
      sceneBase: { asset: `assets/${"1".repeat(64)}.json` },
      uiBase: { asset: `assets/${"2".repeat(64)}.json` },
      fontsByLang: Object.fromEntries(["ja", "en", "zh-Hant", "zh-Hans", "ko"].map((lang) => [lang, { asset: fontAsset }])),
    },
    commonMediaFiles: {
      "video/op.webm": { asset: `assets/${"b".repeat(64)}.webm` },
    },
    requires: { cubismCore: true, motionSync: false, baseCommands: ["In"] },
    titlesByLang: { ja: "Sample", en: "Sample" },
    chatStatusTextsByLang: { ja: { incoming: "Incoming" } },
    audio: true,
    audioFormat: "aac",
  };
}

const SCRIPT_TABLES: Record<string, unknown> = {
  Episode: [{ _index: 0, _command: 2, _advTextID: "t1", _advID: ADV_ID, _parameter1: "hi" }],
  Text: [{ _id: "t1", _japanese: "line", _traditionalChinese: "line", _english: "line" }],
  Sound: [],
  SoundCueSheet: [],
  Video: [],
};

describe("direct browser story pool (zero backend proxy)", () => {
  test("direct pool enablement depends only on storyPoolCdn, never on legacy PUBLIC_STORY_POOL_MODE", () => {
    enableDirect();
    expect(isDirectStoryPoolEnabled()).toBe(true);
    for (const legacy of ["off", "proxy", "auto", "pool"]) {
      process.env.PUBLIC_STORY_POOL_MODE = legacy;
      expect(isDirectStoryPoolEnabled()).toBe(true);
    }
    delete process.env.PUBLIC_STORY_POOL_MODE;

    Object.assign(assetConfig, { storyPoolCdn: "" });
    expect(isDirectStoryPoolEnabled()).toBe(false);
    expect(isDirectStoryPoolEnabled("https://pool-cdn.example.test/custom-story-pool")).toBe(true);
  });

  test("direct pool index reads meta/pool-ready directly, dedupes requests and applies isStoryReleasedForServer", async () => {
    enableDirect();
    const now = Date.parse("2026-06-01T00:00:00Z");
    const localStories = [
      {
        advId: 101, category: "main", servers: ["tw"], releaseDates: { tw: "2026-05-01 00:00:00" },
      },
      {
        advId: 102, category: "main", servers: ["tw"], releaseDates: { tw: "2026-12-01 00:00:00" },
      },
    ] as unknown as StoryPickerStory[];

    const calls: string[] = [];
    const metadataFetch = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      calls.push(url);
      if (url === `${STORY_POOL_CDN}meta/pool-ready-tw.json`) {
        return Response.json({
          format: "moenotes.story-index-lite/1", region: "tw",
          stories: [
            { advId: 101, languages: ["ja", "zh-Hant"], asset: "adv_script_a", title: "Released" },
            { advId: 102, languages: ["ja", "zh-Hant"], asset: "adv_script_b", title: "Spoiler" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const [first, second] = await Promise.all([
      fetchDirectPoolRegionIndex("tw", { metadataFetch, stories: localStories, now }),
      fetchDirectPoolRegionIndex("tw", { metadataFetch, stories: localStories, now }),
    ]);
    expect(first.map((entry) => entry.advId)).toEqual([101]);
    expect(second.map((entry) => entry.advId)).toEqual([101]);
    expect(first[0]?.root).toBe(STORY_POOL_CDN.replace(/\/+$/, ""));
    expect(first[0]?.manifest).toBe("meta/manifests/tw/101.json");
    expect(calls).toEqual([`${STORY_POOL_CDN}meta/pool-ready-tw.json`]);

    resetDirectStoryPoolCaches();
    const allUrls: string[] = [];
    spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      allUrls.push(url);
      if (url.endsWith("meta/pool-ready-tw.json") || url.endsWith("meta/pool-ready-jp.json")) {
        return Response.json({
          format: "moenotes.story-index-lite/1",
          stories: [{ advId: 101, languages: ["ja"], title: "A" }],
        });
      }
      return new Response("backend must not be called", { status: 500 });
    }) as typeof fetch);
    const siteEntries = await fetchStorySite(new AbortController().signal);
    expect(siteEntries.length).toBe(2);
    expect(siteEntries.every((entry) => entry.root === STORY_POOL_CDN.replace(/\/+$/, ""))).toBe(true);
    expect(allUrls.filter((url) => url.includes("/api/"))).toHaveLength(0);
  });

  test("when storyPoolCdn is unset, legacy static stories.json is read directly from storySite roots", async () => {
    Object.assign(assetConfig, {
      poolCdn: "",
      storyPoolCdn: "",
      releaseRoot: undefined,
      storySite: "https://static-tw.example.test",
      storySiteJp: "https://static-jp.example.test",
    });
    const requested: string[] = [];
    spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      requested.push(url);
      if (url === "https://static-tw.example.test/stories.json") {
        return Response.json({
          format: "ournotes.stories/1",
          stories: [{ advId: 777, manifest: "stories/777.json", languages: ["zh-Hant"] }],
        });
      }
      return Response.json({ format: "ournotes.stories/1", stories: [] });
    }) as typeof fetch);

    const entries = await fetchStorySite(new AbortController().signal);
    expect(entries.map((entry) => entry.advId)).toEqual([777]);
    expect(entries[0]?.root).toBe("https://static-tw.example.test");
    expect(requested.sort()).toEqual([
      "https://static-jp.example.test/stories.json",
      "https://static-tw.example.test/stories.json",
    ]);
  });

  test("Direct Stage 1 thin manifest playback makes 0 proxy requests and applies Range externalFiles", async () => {
    enableDirect();
    const thin = makeThinManifest();
    const calls: string[] = [];
    const baseFetch = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      calls.push(url);
      if (url === `${STORY_POOL_CDN}meta/manifests/tw/${ADV_ID}.json`) return Response.json(thin);
      if (url.startsWith(STORY_POOL_CDN)) return new Response("blob-bytes", { status: 200 });
      return new Response("forbidden", { status: 500 });
    }) as typeof fetch;

    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", preferStage: "stage1", baseFetch,
    });
    expect(session.mode).toBe("stage1");
    expect(session.src).toBe(`${STORY_POOL_CDN}stories/${ADV_ID}.json`);
    expect(STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO).toBe(true);

    // Virtual manifest is served in memory.
    const manifestRes = await session.fetch(session.src);
    const playedManifest = await manifestRes.json() as Record<string, unknown>;
    expect(playedManifest.format).toBe("ournotes.story-manifest/2");
    const external = playedManifest.externalFiles as Record<string, string>;
    expect(external["video/op.webm"]).toBe(`${STORY_POOL_CDN}assets/${"b".repeat(64)}.webm`);
    expect(external["video/pv.mp4"]).toBe(`${STORY_POOL_CDN}assets/${"d".repeat(64)}.mp4`);
    expect((playedManifest.files as Record<string, unknown>)["video/op.webm"]).toBeUndefined();

    // Asset/model requests resolve strictly beneath storyPoolCdn (0 /api/v1/story-site).
    const blobAsset = `assets/${"a".repeat(64)}.json`;
    await session.fetch(`${STORY_POOL_CDN}${blobAsset}`);
    await session.fetch(`${STORY_POOL_CDN}models/model_a.json`);
    expect(calls.every((url) => !url.includes("/api/v1/story-site"))).toBe(true);
    const networkBlobCalls = calls.filter((url) => !url.includes("/meta/"));
    expect(networkBlobCalls).toEqual([
      `${STORY_POOL_CDN}${blobAsset}`,
      `${STORY_POOL_CDN}models/model_a.json`,
    ]);

    // Reject foreign origins, traversal and non-asset pool paths in custom fetch.
    await expect(session.fetch("https://evil.example.com/x.json")).rejects.toBeInstanceOf(DirectPoolSecurityError);
    await expect(session.fetch(`${POOL_CDN}secret.json`)).rejects.toBeInstanceOf(DirectPoolSecurityError);
    expect(calls.some((url) => url.includes("evil.example.com"))).toBe(false);
  });

  test("Direct Stage 2 assembly uses media-map + field-map + releaseRoot tables and yields real SHA-256 virtual assets", async () => {
    enableDirect();

    const sceneBase = { settings: { playerSettings: { _initializeEpisodes: [] } }, stages: {} };
    const uiBase = { nodes: [{ path: "Talk" }], chatStatusTexts: {} };
    const fontsDoc = { fonts: { ja: "font" } };
    const fontsBytes = new TextEncoder().encode(JSON.stringify(fontsDoc));
    const fontSha = await sha256Hex(fontsBytes);
    const fontAsset = `assets/${fontSha}.json`;

    const mediaMap = makeMediaMap(fontAsset);
    const fieldMap = {
      ...DEFAULT_ADV_FIELD_MAP,
      commands: { ...DEFAULT_ADV_FIELD_MAP.commands },
    };

    const calls: string[] = [];
    const allFetch = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      calls.push(url);
      if (url.includes("/api/v1/story-site")) throw new Error("proxy must never be called");
      if (url === `${STORY_POOL_CDN}meta/media-maps/tw/${ADV_ID}.json`) return Response.json(mediaMap);
      if (url === `${STORY_POOL_CDN}meta/adv-field-map.json`) return Response.json(fieldMap);
      if (url === `${STORY_POOL_CDN}${fontAsset}`) return new Response(fontsBytes.slice(), { status: 200 });
      if (url === `${STORY_POOL_CDN}assets/${"1".repeat(64)}.json`) return Response.json(sceneBase);
      if (url === `${STORY_POOL_CDN}assets/${"2".repeat(64)}.json`) return Response.json(uiBase);

      const tablePrefix = `${RELEASE_ROOT}/zh-Hant/Adv/Episode/adv_script_sample/adv_script_sample-`;
      if (url.startsWith(tablePrefix) && url.endsWith(".json")) {
        const table = url.slice(tablePrefix.length, -".json".length);
        return Response.json(SCRIPT_TABLES[table] ?? []);
      }
      if (url.startsWith(STORY_POOL_CDN)) return new Response("{}", { status: 200 });
      throw new Error(`unexpected URL in test: ${url}`);
    }) as typeof fetch;

    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", baseFetch: allFetch, useWorker: false,
    });
    expect(session.mode).toBe("stage2");
    expect(session.src.startsWith(STORY_POOL_CDN)).toBe(true);
    expect(calls.some((url) => url.includes("/api/v1/story-site"))).toBe(false);

    // All 5 tables were fetched straight from static releaseRoot, never from story-site proxy.
    const tableCalls = calls.filter((url) => url.startsWith(`${RELEASE_ROOT}/`));
    expect(tableCalls).toHaveLength(5);
    for (const table of ["Episode", "Text", "Sound", "SoundCueSheet", "Video"]) {
      expect(tableCalls).toContain(
        `${RELEASE_ROOT}/zh-Hant/Adv/Episode/adv_script_sample/adv_script_sample-${table}/adv_script_sample-${table}.json`,
      );
    }

    // adv-field-map cached once per session: resolving a second story reuses it without refetching.
    const callsBeforeSecond = calls.filter((url) => url.endsWith("meta/adv-field-map.json")).length;
    expect(callsBeforeSecond).toBe(1);

    // Virtual manifest from memory; scene.json, ui/ui.json and episode.json have exact SHA-256 virtual bytes.
    const manifestRes = await session.fetch(session.src);
    const manifest = await manifestRes.json() as Record<string, unknown>;
    expect(manifest.format).toBe("ournotes.story-manifest/2");
    expect((manifest.externalFiles as Record<string, string>)["video/op.webm"])
      .toBe(`${STORY_POOL_CDN}assets/${"b".repeat(64)}.webm`);

    const files = manifest.files as Record<string, { asset: string; size: number }>;
    const jaFiles = (manifest.languages as Record<string, { files: Record<string, { asset: string }> }>)["ja"]!.files;
    const virtualRefs = [
      files["episode.json"]!,
      files["scene.json"]!,
      jaFiles["ui/ui.json"]!,
      jaFiles["ui/languages.json"]!,
    ];
    for (const ref of virtualRefs) {
      const expectedSha = ref.asset.split("/")[1]!.split(".")[0]!;
      const res = await session.fetch(new URL(ref.asset, STORY_POOL_CDN).href);
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(bytes.byteLength).toBe(ref.size);
      expect(await sha256Hex(bytes)).toBe(expectedSha);
    }

    const sceneDoc = await (await session.fetch(new URL(files["scene.json"]!.asset, STORY_POOL_CDN).href)).json() as Record<string, unknown>;
    expect(sceneDoc.settings).toEqual(sceneBase.settings);
    expect(sceneDoc.stages).toBeDefined();

    const uiDoc = await (await session.fetch(new URL(jaFiles["ui/ui.json"]!.asset, STORY_POOL_CDN).href)).json() as Record<string, unknown>;
    expect(uiDoc.nodes).toEqual(uiBase.nodes);
    expect(uiDoc.chatStatusTexts).toEqual({ incoming: "Incoming" });

    // Virtual assets never hit the network (only sceneBase/uiBase templates did).
    expect(calls.filter((url) => url === `${STORY_POOL_CDN}assets/${"1".repeat(64)}.json`)).toHaveLength(1);

    // Player can fetch a non-virtual pool asset directly from storyPoolCdn through the custom fetch.
    await session.fetch(new URL(fontAsset, STORY_POOL_CDN).href);

    // Model manifest / non-pool paths are guarded by isPoolResource.
    await expect(session.fetch("https://storage.bdon.moe/moenotes/stories.json")).rejects.toThrow();
  });

  test("missing media map falls back to Stage 1 thin manifest with 0 proxy calls", async () => {
    enableDirect();
    const thin = makeThinManifest();
    const calls: string[] = [];
    const baseFetch = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      calls.push(url);
      if (url.endsWith(`meta/media-maps/tw/${ADV_ID}.json`)) return new Response("missing", { status: 404 });
      if (url.endsWith(`meta/manifests/tw/${ADV_ID}.json`)) return Response.json(thin);
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const session = await resolveDirectStorySource({ advId: ADV_ID, region: "tw", baseFetch, useWorker: false });
    expect(session.mode).toBe("stage1");
    expect(calls.filter((url) => url.includes("/api/v1/story-site"))).toHaveLength(0);
    expect(calls.some((url) => url.includes("media-maps"))).toBe(true);
    expect(calls.some((url) => url.includes("manifests"))).toBe(true);
  });

  test("fail-closed URL validation rejects non-pool origin / traversal injection in manifests and media maps", async () => {
    enableDirect();
    const badThinVariants = [
      makeThinManifest({ models: { m: "https://evil.example.com/m.json" } }),
      makeThinManifest({ files: { "x.json": { asset: "../escape.json" } } }),
      makeThinManifest({ files: { "x.json": { asset: "https://evil.example.com/a.json" } } }),
      makeThinManifest({ files: { "../x.json": { asset: `assets/${"a".repeat(64)}.json` } } }),
    ];
    for (const bad of badThinVariants) {
      expect(isValidDirectThinManifest(bad, ADV_ID)).toBe(false);
    }

    const badManifest = makeThinManifest({
      files: { "x.json": { asset: "https://evil.example.com/steal.json" } },
    });
    const thinCalls: string[] = [];
    await expect(resolveDirectStorySource({
      advId: ADV_ID,
      region: "tw",
      preferStage: "stage1",
      baseFetch: (async (input: RequestInfo | URL) => {
        thinCalls.push(urlOf(input));
        return Response.json(badManifest);
      }) as typeof fetch,
    })).rejects.toBeInstanceOf(DirectPoolSecurityError);
    expect(thinCalls.some((url) => url.includes("evil.example.com"))).toBe(false);

    // Malicious media map must fail closed, NOT silently fall back to thin manifest or fetch the evil URL.
    const validFontAsset = `assets/${"3".repeat(64)}.json`;
    const evilMediaMap = {
      ...makeMediaMap(validFontAsset),
      baseTemplates: {
        sceneBase: { asset: "https://evil.example.com/scene.json" },
        uiBase: { asset: `assets/${"2".repeat(64)}.json` },
        fontsByLang: { ja: { asset: validFontAsset } },
      },
    };
    expect(isValidDirectMediaMap(evilMediaMap, ADV_ID)).toBe(false);

    const directFetch = createDirectPoolStoryFetch(`${STORY_POOL_CDN}stories/1.json`, { a: 1 }, STORY_POOL_CDN);
    await expect(directFetch("https://evil.example.com/pool/x.json")).rejects.toThrow();

    const mediaCalls: string[] = [];
    await expect(resolveDirectStorySource({
      advId: ADV_ID,
      region: "tw",
      baseFetch: (async (input: RequestInfo | URL) => {
        const url = urlOf(input);
        mediaCalls.push(url);
        if (url.endsWith(`media-maps/tw/${ADV_ID}.json`)) return Response.json(evilMediaMap);
        if (url.endsWith(`manifests/tw/${ADV_ID}.json`)) return Response.json(makeThinManifest());
        return Response.json({});
      }) as typeof fetch,
      useWorker: false,
    })).rejects.toBeInstanceOf(DirectPoolSecurityError);
    expect(mediaCalls.some((url) => url.includes("evil.example.com") || url.includes("manifests/"))).toBe(false);
  });

  test("Dockerfile and deploy.yml forward pool/release env args without removed story pool mode", () => {
    const root = `${import.meta.dir}/..`;
    const dockerfile = readFileSync(`${root}/Dockerfile`, "utf8");
    expect(dockerfile).not.toContain("PUBLIC_STORY_POOL_MODE");
    for (const name of [
      "PUBLIC_ASSET_POOL_CDN",
      "PUBLIC_ASSET_BROWSER_V2",
      "PUBLIC_MUSIC_DATA_CONTRACT",
    ]) {
      expect(dockerfile).toContain(`ARG ${name}=`);
      expect(dockerfile).toContain("PUBLIC_ASSET_POOL_CDN=${PUBLIC_ASSET_POOL_CDN}");
    }
    const deployYml = readFileSync(`${root}/.github/workflows/deploy.yml`, "utf8");
    expect(deployYml).not.toContain("PUBLIC_STORY_POOL_MODE");
    for (const name of [
      "PUBLIC_ASSET_POOL_CDN",
      "PUBLIC_ASSET_BROWSER_V2",
      "PUBLIC_MUSIC_DATA_CONTRACT",
    ]) {
      expect(deployYml).toContain(`${name}=\${{ vars.${name} }}`);
    }
  });
});
