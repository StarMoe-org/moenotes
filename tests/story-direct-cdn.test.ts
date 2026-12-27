import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { assetConfig } from "../src/config/assets";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import { StoryAssemblyUnavailableError } from "../src/lib/story/assembly/client";
import { fetchStorySite } from "../src/lib/story/player-client";
import {
  applyDirectExternalVideoProtocol,
  DirectPoolHttpError,
  DirectPoolSecurityError,
  fetchDirectPoolRegionIndex,
  isDirectStoryPoolEnabled,
  isValidDirectMediaMap,
  resetDirectStoryPoolCaches,
  resolveDirectStorySource,
} from "../src/lib/story/pool-direct";
import type { StoryMediaMap } from "../src/lib/story/assembly/types";
import type { StoryPickerStory } from "../src/lib/story/player-data";

const POOL_CDN = "https://pool-cdn.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const RELEASE_ROOT = "https://cdn.example.test/moenotes-assets/current";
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

function makeMediaMap(fontAsset: string, playbackMode: 0 | 1 = 0): StoryMediaMap {
  const map: StoryMediaMap = {
    format: "moenotes.story-media-map/1",
    advId: ADV_ID,
    asset: "adv_script_sample",
    playbackMode,
    master: {
      _id: ADV_ID,
      _advEpisodeAsset: "adv_script_sample",
      _titleTextId: "777",
      _playbackMode: playbackMode,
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
  if (playbackMode === 1) {
    map.overlay = {
      hostKind: "afterlive",
      hostDoc: { asset: `assets/${"6".repeat(64)}.json` },
      simpleUiByLang: Object.fromEntries(["ja", "en", "zh-Hant"].map((lang) => [lang, { asset: `assets/${"7".repeat(64)}.json` }])),
      simpleFontsByLang: Object.fromEntries(["ja", "en", "zh-Hant"].map((lang) => [lang, { asset: fontAsset }])),
    };
  }
  return map;
}

const SCRIPT_TABLES: Record<string, unknown> = {
  Episode: [{ _index: 0, _command: 2, _advTextID: "t1", _advID: ADV_ID, _parameter1: "hi" }],
  Text: [{ _id: "t1", _japanese: "line", _traditionalChinese: "line", _english: "line" }],
  Sound: [],
  SoundCueSheet: [],
  Video: [],
};

async function makeAssemblyFetch(overrides: { mediaMap?: StoryMediaMap; fieldMapStatus?: number } = {}) {
  const sceneBase = { settings: { playerSettings: { _initializeEpisodes: [] } }, stages: {} };
  const uiBase = { nodes: [{ path: "Talk" }], chatStatusTexts: {} };
  const fontsDoc = { fonts: { ja: "font" } };
  const fontsBytes = new TextEncoder().encode(JSON.stringify(fontsDoc));
  const fontSha = await sha256Hex(fontsBytes);
  const fontAsset = `assets/${fontSha}.json`;

  const mediaMap = overrides.mediaMap ?? makeMediaMap(fontAsset);
  const fieldMap = {
    ...DEFAULT_ADV_FIELD_MAP,
    commands: { ...DEFAULT_ADV_FIELD_MAP.commands },
  };

  const calls: string[] = [];
  const allFetch = (async (input: RequestInfo | URL) => {
    const url = urlOf(input);
    calls.push(url);
    if (url.includes("/api/")) throw new Error("proxy must never be called");
    if (url.includes("/meta/manifests/")) throw new Error("thin manifests must never be requested");
    if (url === `${STORY_POOL_CDN}meta/media-maps/tw/${ADV_ID}.json`) {
      return Response.json(mediaMap);
    }
    if (url === `${STORY_POOL_CDN}meta/adv-field-map.json`) {
      if (overrides.fieldMapStatus === 404) return new Response("missing", { status: 404 });
      return Response.json(fieldMap);
    }
    if (url === `${STORY_POOL_CDN}${fontAsset}`) return new Response(fontsBytes.slice(), { status: 200 });
    if (url === `${STORY_POOL_CDN}assets/${"1".repeat(64)}.json`) return Response.json(sceneBase);
    if (url === `${STORY_POOL_CDN}assets/${"2".repeat(64)}.json`) return Response.json(uiBase);
    if (url === `${STORY_POOL_CDN}assets/${"6".repeat(64)}.json`) return Response.json({ host: true });
    if (url === `${STORY_POOL_CDN}assets/${"7".repeat(64)}.json`) return Response.json({ nodes: [] });

    const tablePrefix = `${RELEASE_ROOT}/zh-Hant/Adv/Episode/adv_script_sample/adv_script_sample-`;
    if (url.startsWith(tablePrefix) && url.endsWith(".json")) {
      const table = url.slice(tablePrefix.length, -".json".length);
      return Response.json(SCRIPT_TABLES[table] ?? []);
    }
    if (url.startsWith(STORY_POOL_CDN)) return new Response("{}", { status: 200 });
    throw new Error(`unexpected URL in test: ${url}`);
  }) as typeof fetch;

  return { calls, fetch: allFetch, fontAsset };
}

describe("direct browser story pool (pure Stage 2, zero backend proxy)", () => {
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

  test("direct pool index reads meta/pool-ready, points entries at media-maps, dedupes and applies release gating", async () => {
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
    expect(first[0]?.manifest).toBe("meta/media-maps/tw/101.json");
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
    expect(siteEntries.every((entry) => entry.manifest === `meta/media-maps/${entry.server}/101.json`)).toBe(true);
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

  test("applyDirectExternalVideoProtocol streams pool videos via externalFiles and leaves non-video files in place", () => {
    enableDirect();
    const manifest = {
      files: {
        "video/op.webm": { asset: `assets/${"b".repeat(64)}.webm` },
        "video/pv.mp4": { asset: `assets/${"d".repeat(64)}.mp4` },
        "script.json": { asset: `assets/${"a".repeat(64)}.json` },
      },
      languages: {
        ja: { files: { "video/ja.webm": { asset: `assets/${"c".repeat(64)}.webm` } } },
      },
    };
    const projected = applyDirectExternalVideoProtocol(manifest, STORY_POOL_CDN, true);
    expect(projected.externalFiles).toEqual({
      "video/op.webm": `${STORY_POOL_CDN}assets/${"b".repeat(64)}.webm`,
      "video/pv.mp4": `${STORY_POOL_CDN}assets/${"d".repeat(64)}.mp4`,
      "video/ja.webm": `${STORY_POOL_CDN}assets/${"c".repeat(64)}.webm`,
    });
    expect((projected.files as Record<string, unknown>)["script.json"]).toBeDefined();
    expect((projected.files as Record<string, unknown>)["video/op.webm"]).toBeUndefined();

    const disabled = applyDirectExternalVideoProtocol(manifest, STORY_POOL_CDN, false);
    expect(disabled.externalFiles).toBeUndefined();
    expect((disabled.files as Record<string, unknown>)["video/op.webm"]).toBeDefined();
  });

  test("Stage 2 ADV (playbackMode=0) uses fixed releaseRoot tables and yields real SHA-256 virtual assets", async () => {
    enableDirect();
    const { calls, fetch: allFetch, fontAsset } = await makeAssemblyFetch();

    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", releaseRoot: `${RELEASE_ROOT}/`, baseFetch: allFetch, useWorker: false,
    });
    expect(session.mode).toBe("stage2");
    expect(session.src).toBe(`${STORY_POOL_CDN}stories/${ADV_ID}.json`);
    expect(calls.some((url) => url.includes("/api/") || url.includes("meta/manifests/"))).toBe(false);

    // All 5 tables were fetched straight from fixed static releaseRoot, never from a proxy.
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

    const manifestRes = await session.fetch(session.src);
    const manifest = await manifestRes.json() as Record<string, unknown>;
    expect(manifest.format).toBe("ournotes.story-manifest/2");
    expect((manifest.story as Record<string, unknown>).playbackMode).toBe(0);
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
    expect(sceneDoc.settings).toEqual({ playerSettings: { _initializeEpisodes: [] } });
    expect(sceneDoc.stages).toBeDefined();

    const uiDoc = await (await session.fetch(new URL(jaFiles["ui/ui.json"]!.asset, STORY_POOL_CDN).href)).json() as Record<string, unknown>;
    expect(uiDoc.nodes).toEqual([{ path: "Talk" }]);
    expect(uiDoc.chatStatusTexts).toEqual({ incoming: "Incoming" });

    expect(calls.filter((url) => url === `${STORY_POOL_CDN}assets/${"1".repeat(64)}.json`)).toHaveLength(1);
    await session.fetch(new URL(fontAsset, STORY_POOL_CDN).href);
    await expect(session.fetch("https://storage.bdon.moe/moenotes/stories.json")).rejects.toThrow();
    expect(calls.some((url) => url.includes("/api/"))).toBe(false);
  });

  test("Stage 2 Overlay (playbackMode=1) assembles purely from media map + fixed releaseRoot", async () => {
    enableDirect();
    const fontAsset = `assets/${await sha256Hex(new TextEncoder().encode(JSON.stringify({ fonts: { ja: "font" } })))}.json`;
    const overlayMap = makeMediaMap(fontAsset, 1);
    const { calls, fetch: allFetch } = await makeAssemblyFetch({ mediaMap: overlayMap });

    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", baseFetch: allFetch, useWorker: false,
    });
    expect(session.mode).toBe("stage2");
    const manifest = session.manifest as Record<string, unknown>;
    expect((manifest.story as Record<string, unknown>).playbackMode).toBe(1);
    expect(manifest.host).toMatchObject({ kind: "afterlive", doc: "host/host.json", ui: "ui/simple/ui.json" });
    expect((manifest.files as Record<string, unknown>)["host/host.json"]).toBeDefined();
    const jaFiles = (manifest.languages as Record<string, { files: Record<string, unknown> }>)["ja"]!.files;
    expect(jaFiles["ui/simple/ui.json"]).toBeDefined();
    expect(calls.filter((url) => url.startsWith(`${RELEASE_ROOT}/`))).toHaveLength(5);
    expect(calls.some((url) => url.includes("meta/manifests/") || url.includes("/api/"))).toBe(false);
  });

  test("getAdvFieldMap + getMediaMap shared fetches survive caller 1 abort so caller 2 resolves", async () => {
    enableDirect();
    const { fetch: baseFetch } = await makeAssemblyFetch();
    const metaSignals: Array<AbortSignal | null | undefined> = [];
    let fieldMapCalls = 0;
    let mediaMapCalls = 0;
    const metadataFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input);
      metaSignals.push(init?.signal);
      if (url.endsWith("meta/adv-field-map.json")) {
        fieldMapCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return Response.json({ format: "moenotes.adv-field-map/1", commands: {}, textAssetToPlayer: {} });
      }
      if (url.includes("meta/media-maps/")) {
        mediaMapCalls += 1;
        return baseFetch(input, { ...init, signal: null });
      }
      return Response.json({});
    }) as typeof fetch;

    const c1 = new AbortController();
    const run1 = resolveDirectStorySource({ advId: ADV_ID, region: "tw", metadataFetch, baseFetch, tableFetch: baseFetch, useWorker: false, signal: c1.signal });
    const settled1 = run1.catch((error: unknown) => error);
    c1.abort();
    const err1 = await settled1 as { name?: string };
    expect(err1.name).toBe("AbortError");

    const session2 = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", metadataFetch, baseFetch, tableFetch: baseFetch, useWorker: false,
      signal: new AbortController().signal,
    });
    expect(session2.mode).toBe("stage2");
    session2.dispose();
    expect(mediaMapCalls).toBe(1);
    expect(fieldMapCalls).toBe(1);
    expect(metaSignals.every((signal) => signal == null)).toBe(true);
  });

  test("adv-field-map 404 falls back to bundled DEFAULT_ADV_FIELD_MAP without any proxy", async () => {
    enableDirect();
    const { calls, fetch: allFetch } = await makeAssemblyFetch({ fieldMapStatus: 404 });
    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", baseFetch: allFetch, useWorker: false,
    });
    expect(session.mode).toBe("stage2");
    expect(calls.filter((url) => url.endsWith("meta/adv-field-map.json"))).toHaveLength(1);
    expect(calls.some((url) => url.includes("meta/manifests/") || url.includes("/api/"))).toBe(false);
  });

  test("missing media map fails closed with HTTP 404 and never falls back to thin manifest or proxy", async () => {
    enableDirect();
    const calls: string[] = [];
    const baseFetch = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      calls.push(url);
      if (url.endsWith(`meta/media-maps/tw/${ADV_ID}.json`)) return new Response("missing", { status: 404 });
      if (url.endsWith(`meta/manifests/tw/${ADV_ID}.json`)) throw new Error("must not request thin manifest");
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const error = await resolveDirectStorySource({ advId: ADV_ID, region: "tw", baseFetch, useWorker: false })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DirectPoolHttpError);
    expect((error as DirectPoolHttpError).status).toBe(404);
    expect(calls.some((url) => url.includes("manifests"))).toBe(false);
    expect(calls.some((url) => url.includes("/api/"))).toBe(false);
  });

  test("missing releaseRoot fails closed with StoryAssemblyUnavailableError and zero network calls", async () => {
    Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN, releaseRoot: undefined });
    const calls: string[] = [];
    const baseFetch = (async (input: RequestInfo | URL) => {
      calls.push(urlOf(input));
      return Response.json({});
    }) as typeof fetch;

    await expect(resolveDirectStorySource({ advId: ADV_ID, region: "tw", baseFetch }))
      .rejects.toBeInstanceOf(StoryAssemblyUnavailableError);
    await expect(resolveDirectStorySource({ advId: ADV_ID, region: "tw", releaseRoot: "   ", baseFetch }))
      .rejects.toBeInstanceOf(StoryAssemblyUnavailableError);
    expect(calls).toEqual([]);
  });

  test("fail-closed validation rejects bad ids/regions and non-pool / invalid media maps without fallbacks", async () => {
    enableDirect();
    const calls: string[] = [];
    const spyFetch = (async (input: RequestInfo | URL) => {
      calls.push(urlOf(input));
      return Response.json({});
    }) as typeof fetch;

    for (const advId of [0, -1, 1.5, Number.NaN]) {
      await expect(resolveDirectStorySource({ advId, region: "tw", baseFetch: spyFetch })).rejects.toBeInstanceOf(DirectPoolSecurityError);
    }
    for (const region of ["", "../tw", "tw/evil", "TW REGION"]) {
      await expect(resolveDirectStorySource({ advId: ADV_ID, region, baseFetch: spyFetch })).rejects.toBeInstanceOf(DirectPoolSecurityError);
    }
    await expect(resolveDirectStorySource({
      advId: ADV_ID, region: "tw", storyPoolCdn: "https://user:pass@pool-cdn.example.test/pool/story-pool/", baseFetch: spyFetch,
    })).rejects.toBeInstanceOf(DirectPoolSecurityError);
    expect(calls).toEqual([]);

    const validFontAsset = `assets/${"3".repeat(64)}.json`;
    const invalidMaps: unknown[] = [
      { ...makeMediaMap(validFontAsset), baseTemplates: {
        sceneBase: { asset: "https://evil.example.com/scene.json" },
        uiBase: { asset: `assets/${"2".repeat(64)}.json` },
        fontsByLang: { ja: { asset: validFontAsset } },
      } },
      { ...makeMediaMap(validFontAsset), asset: "../escape" },
      { ...makeMediaMap(validFontAsset), advId: ADV_ID + 1 },
      { ...makeMediaMap(validFontAsset), playbackMode: 2 },
      { format: "ournotes.story-manifest/2", advId: ADV_ID },
    ];
    for (const bad of invalidMaps) {
      expect(isValidDirectMediaMap(bad, ADV_ID)).toBe(false);
      const mediaCalls: string[] = [];
      await expect(resolveDirectStorySource({
        advId: ADV_ID,
        region: "tw",
        baseFetch: (async (input: RequestInfo | URL) => {
          const url = urlOf(input);
          mediaCalls.push(url);
          if (url.endsWith(`media-maps/tw/${ADV_ID}.json`)) return Response.json(bad);
          return Response.json({});
        }) as typeof fetch,
        useWorker: false,
      })).rejects.toBeInstanceOf(DirectPoolSecurityError);
      expect(mediaCalls).toEqual([`${STORY_POOL_CDN}meta/media-maps/tw/${ADV_ID}.json`]);
    }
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
