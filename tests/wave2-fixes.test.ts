import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { buildAssembledStoryBundle } from "../src/lib/story/assembly/build-manifest";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import { MNPK_FORMAT, resetStoryPackCaches } from "../src/lib/story/assembly/pack";
import { loadMnpkPackVerified } from "../src/lib/packs/mnpk";
import {
  isValidDirectMediaMap,
  resetDirectStoryPoolCaches,
  resolveDirectStorySource,
} from "../src/lib/story/pool-direct";
import { getStoryArtworkUrl } from "../src/lib/story/assets";
import { loadStoryPoolReaderImages, findPoolMediaImageAsset } from "../src/lib/story/pool-media";
import { fetchAndParseStory, storyTableCache } from "../src/lib/story/parser";
import { staticBrowserQueries } from "../src/lib/assets/static-browser";
import { REPLAY_MANIFEST_FORMAT, resolveDeckRuntime } from "../src/lib/deck/runtime-source";
import { fetchPuzzleIndex } from "../src/lib/song-puzzle/client";
import type { ScriptTablesBundle, StoryMediaMap } from "../src/lib/story/assembly/types";

const POOL_CDN = "https://wave2-pool.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const RELEASE_ROOT = "https://wave2-release.example.test/moenotes-assets/current";
const ADV_ID = 10021;

const savedConfig = {
  poolCdn: assetConfig.poolCdn,
  storyPoolCdn: assetConfig.storyPoolCdn,
  releaseRoot: assetConfig.releaseRoot,
  api: assetConfig.api,
  slidePuzzle: { ...assetConfig.slidePuzzle },
};

beforeEach(() => {
  Object.assign(assetConfig, {
    poolCdn: POOL_CDN,
    storyPoolCdn: STORY_POOL_CDN,
    releaseRoot: RELEASE_ROOT,
    api: RELEASE_ROOT,
  });
});

afterEach(() => {
  resetStoryPackCaches();
  resetDirectStoryPoolCaches();
  storyTableCache.tables.clear();
  Object.assign(assetConfig, {
    ...savedConfig,
    slidePuzzle: { ...savedConfig.slidePuzzle },
  });
});

function desc(ch: string, ext = "png", size = 10) {
  return { asset: `assets/${ch.repeat(64)}.${ext}`, size };
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function buildMnpkPack(label: string, entryPayload = "hello pack", minTotalSize = 4096) {
  const entryKey = `assets/${(Buffer.from(label).toString("hex") + "0".repeat(64)).slice(0, 64)}.json`;
  const payload = new TextEncoder().encode(entryPayload);
  const offsets: Record<string, [number, number]> = { [entryKey]: [0, payload.byteLength] };
  const jsonBytes = new TextEncoder().encode(JSON.stringify({ format: MNPK_FORMAT, kind: "story", entries: offsets }));
  let headerLen = (jsonBytes.byteLength + 3) & ~3;
  if (headerLen < 64) headerLen = 64;
  const dataBase = 16 + headerLen;
  const total = Math.max(minTotalSize, dataBase + payload.byteLength);
  const bytes = new Uint8Array(new ArrayBuffer(total));
  for (let i = 0; i < 8; i += 1) bytes[i] = "MNPK0001".charCodeAt(i);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(8, headerLen, true);
  dv.setUint32(12, 1, true);
  bytes.fill(0x20, 16, dataBase);
  bytes.set(jsonBytes, 16);
  bytes.set(payload, dataBase);
  const sha256 = await sha256Hex(bytes);
  return { bytes, size: total, sha256, path: `packs/${sha256}.pack`, entryKey };
}

function makeBaseMediaMap(): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1",
    advId: ADV_ID,
    asset: "adv_script_mujica_002_1_02",
    playbackMode: 0,
    master: { _playbackMode: 0, _titleTextId: "777", _advEpisodeAsset: "adv_script_mujica_002_1_02", _sheetName: "main" },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: {},
    media: {
      frames: null, effects: null, postEffects: null, stills: null,
      talkWindows: null, chat: null, videos: null, crilips: null,
    },
    stages: {},
    baseTemplates: {
      sceneBase: desc("1", "json"),
      uiBase: desc("2", "json"),
      fontsByLang: { ja: desc("3", "json"), en: desc("4", "json"), "zh-Hant": desc("5", "json"), "zh-Hans": desc("6", "json"), ko: desc("7", "json") },
    },
    commonMediaFiles: {},
    requires: { cubismCore: false, motionSync: false, baseCommands: [] },
    titlesByLang: { "zh-Hans": "Sub lumine exponeris." },
    chatStatusTextsByLang: {},
    audio: false,
    audioFormat: null,
  };
}

const ASSEMBLY_TABLES: ScriptTablesBundle = {
  episode: [{ _index: 0, _command: 2, _advTextID: "t1", _advID: ADV_ID, _targetTextIDs: [] }],
  text: [{ _id: "t1", _japanese: "hi", _traditionalChinese: "hi", _simplifiedChinese: "你好", _english: "hi" }],
  sound: [],
  soundCueSheet: [],
  video: [],
};

describe("Wave 2 Task 1: languageFilesByLang restored into Stage 2 language groups", () => {
  const langFiles = {
    "zh-Hans": {
      "ui/fonts/font_atlas_a.png": desc("a", "png", 120),
      "ui/simple/fonts/simple_font.png": desc("b", "png", 80),
      "text.json": desc("c", "json", 30),
      // Attempts to override dynamically assembled JSONs must lose.
      "ui/ui.json": desc("d", "json"),
      "ui/fonts.json": desc("e", "json"),
    },
    ja: {
      "ui/fonts/ja_font.png": desc("f", "png", 99),
      "text.json": desc("9", "json", 42),
    },
  };

  test("isValidDirectMediaMap validates optional languageFilesByLang fail-closed", () => {
    const good = { ...makeBaseMediaMap(), languageFilesByLang: langFiles };
    expect(isValidDirectMediaMap(JSON.parse(JSON.stringify(good)), ADV_ID)).toBe(true);

    expect(isValidDirectMediaMap({ ...good, languageFilesByLang: [] }, ADV_ID)).toBe(false);
    expect(isValidDirectMediaMap({ ...good, languageFilesByLang: { fr: { "text.json": desc("c") } } }, ADV_ID)).toBe(false);
    expect(isValidDirectMediaMap({ ...good, languageFilesByLang: { ja: { "../escape.png": desc("c") } } }, ADV_ID)).toBe(false);
    expect(isValidDirectMediaMap({
      ...good,
      languageFilesByLang: { ja: { "ui/fonts/bad.png": { asset: "https://evil.example.test/x.png" } } },
    }, ADV_ID)).toBe(false);
    expect(isValidDirectMediaMap({ ...good, languageFilesByLang: { ja: { "ui/fonts/bad.png": {} } } }, ADV_ID)).toBe(false);
  });

  test("ui/fonts/*.png, ui/simple/*.png and text.json survive into manifest.languages[lang].files and assembled keys win", async () => {
    const mediaMap = { ...makeBaseMediaMap(), languageFilesByLang: langFiles };
    expect(isValidDirectMediaMap(JSON.parse(JSON.stringify(mediaMap)), ADV_ID)).toBe(true);
    const bundle = await buildAssembledStoryBundle({
      tables: ASSEMBLY_TABLES,
      mediaMap,
      sceneBase: { settings: {}, stages: {} },
      uiBase: { nodes: [] },
      language: "zh-Hans",
    });
    const zhFiles = bundle.manifest.languages["zh-Hans"]!.files;
    expect(zhFiles["ui/fonts/font_atlas_a.png"]).toEqual(desc("a", "png", 120));
    expect(zhFiles["ui/simple/fonts/simple_font.png"]).toEqual(desc("b", "png", 80));
    expect(zhFiles["text.json"]).toEqual(desc("c", "json", 30));
    expect(zhFiles["ui/ui.json"]).not.toEqual(desc("d", "json"));
    expect(zhFiles["ui/ui.json"]).toBeDefined();
    expect(zhFiles["ui/fonts.json"]).toEqual(mediaMap.baseTemplates.fontsByLang["zh-Hans"]!);

    const jaFiles = bundle.manifest.languages["ja"]!.files;
    expect(jaFiles["ui/fonts/ja_font.png"]).toEqual(desc("f", "png", 99));
    expect(jaFiles["text.json"]).toEqual(desc("9", "json", 42));
    // Untouched languages still have their assembled language docs.
    expect(bundle.manifest.languages["ko"]!.files["ui/languages.json"]).toBeDefined();
  });
});

describe("Wave 2 Task 2: streaming pack progress and monotonic Stage 2 progress", () => {
  test("loadMnpkPackVerified streams bytes with ReadableStream reader, coalesces in-flight callers and fans progress out to all", async () => {
    const pack = await buildMnpkPack("stream-test-1", "x".repeat(1800), 8192);
    let networkCalls = 0;
    const networkFetch = (async () => {
      networkCalls += 1;
      const chunkSize = 1024;
      let offset = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          return new Promise<void>((resolve) => {
            setTimeout(() => {
              if (offset >= pack.size) {
                controller.close();
              } else {
                const next = pack.bytes.subarray(offset, Math.min(pack.size, offset + chunkSize));
                offset += next.byteLength;
                controller.enqueue(next);
              }
              resolve();
            }, 12);
          });
        },
      });
      const res = new Response(stream, {
        status: 200,
        headers: { "content-type": "application/octet-stream", "content-length": String(pack.size) },
      });
      Object.defineProperty(res, "arrayBuffer", {
        value: () => { throw new Error("arrayBuffer() must not be used when res.body stream is available"); },
      });
      return res;
    }) as typeof fetch;

    const packUrl = `${STORY_POOL_CDN}${pack.path}`;
    const sub1Progress: Array<[number, number]> = [];
    const sub2Progress: Array<[number, number]> = [];
    const c1 = new AbortController();

    const p1 = loadMnpkPackVerified({
      packUrl, expectedSize: pack.size, expectedSha256: pack.sha256, networkFetch, signal: c1.signal,
      onProgress: (l, t) => sub1Progress.push([l, t]),
    });
    await Bun.sleep(30);
    const p2 = loadMnpkPackVerified({
      packUrl, expectedSize: pack.size, expectedSha256: pack.sha256, networkFetch,
      onProgress: (l, t) => sub2Progress.push([l, t]),
    });
    await Bun.sleep(10);
    c1.abort();

    await expect(p1).rejects.toThrow();
    const loaded = await p2;
    expect(loaded.byteLength).toBe(pack.size);
    expect(networkCalls).toBe(1);
    expect(sub1Progress.length).toBeGreaterThan(0);
    // Subscriber 2 attached mid-flight, saw intermediate byte progress and reached completion.
    expect(sub2Progress.some(([l]) => l > 0 && l < pack.size)).toBe(true);
    expect(sub2Progress.at(-1)).toEqual([pack.size, pack.size]);
    for (let i = 1; i < sub2Progress.length; i += 1) {
      expect(sub2Progress[i]![0]).toBeGreaterThanOrEqual(sub2Progress[i - 1]![0]);
    }

    // A subsequent call hits verified memory cache, reports completion and makes zero network calls.
    const cachedProgress: Array<[number, number]> = [];
    const cached = await loadMnpkPackVerified({
      packUrl, expectedSize: pack.size, expectedSha256: pack.sha256, networkFetch,
      onProgress: (l, t) => cachedProgress.push([l, t]),
    });
    expect(cached.byteLength).toBe(pack.size);
    expect(networkCalls).toBe(1);
    expect(cachedProgress.at(-1)).toEqual([pack.size, pack.size]);
  });

  test("loadMnpkPackVerified falls back to arrayBuffer() when res.body is absent", async () => {
    const pack = await buildMnpkPack("stream-fallback-2", "fallback body", 2048);
    const progress: number[] = [];
    const fakeResponse = {
      status: 200,
      type: "default",
      headers: new Headers({ "content-type": "application/octet-stream" }),
      body: null,
      arrayBuffer: async () => pack.bytes.slice().buffer,
    } as unknown as Response;
    const loaded = await loadMnpkPackVerified({
      packUrl: `${STORY_POOL_CDN}${pack.path}`,
      expectedSize: pack.size,
      expectedSha256: pack.sha256,
      networkFetch: (async () => fakeResponse) as typeof fetch,
      onProgress: (l) => progress.push(l),
    });
    expect(loaded.byteLength).toBe(pack.size);
    expect(progress).toContain(pack.size);
  });

  test("resolveDirectStorySource reports (0, uniquePackTotal) right after media map and streams monotonic byte progress", async () => {
    const packA = await buildMnpkPack("resolve-pack-a", "a".repeat(1500), 6144);
    const packB = await buildMnpkPack("resolve-pack-b", "b".repeat(1500), 6144);
    const mediaMap: StoryMediaMap = {
      ...makeBaseMediaMap(),
      commonMediaFiles: {
        "textures/adv_data_mahoro_019_chaticon_hs_2nd_01-f66bf174.png": desc("8", "png", 1234),
      },
      packs: {
        version: 1,
        items: [
          { kind: "story", path: packA.path, size: packA.size, sha256: packA.sha256, provides: [packA.entryKey] },
          { kind: "story", path: packB.path, size: packB.size, sha256: packB.sha256, provides: [packB.entryKey] },
          // Duplicate pack item must not inflate the known download total.
          { kind: "story", path: packA.path, size: packA.size, sha256: packA.sha256, provides: [packA.entryKey] },
        ],
      },
      languageFilesByLang: {
        "zh-Hans": {
          "ui/fonts/ui_atlas.png": desc("c", "png", 321),
          "ui/simple/fonts/simple_atlas.png": desc("d", "png", 654),
          "text.json": desc("e", "json", 77),
        },
      },
    };
    const uniqueTotal = packA.size + packB.size;
    const packByUrl = new Map([
      [`${STORY_POOL_CDN}${packA.path}`, packA],
      [`${STORY_POOL_CDN}${packB.path}`, packB],
    ]);

    const allFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const pack = packByUrl.get(url);
      if (pack) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const mid = Math.floor(pack.size / 2);
            controller.enqueue(pack.bytes.subarray(0, mid));
            controller.enqueue(pack.bytes.subarray(mid));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "application/octet-stream", "content-length": String(pack.size) },
        });
      }
      if (url.endsWith(`/meta/media-maps/tw/${ADV_ID}.json`)) return Response.json(JSON.parse(JSON.stringify(mediaMap)));
      if (url.endsWith("/meta/adv-field-map.json")) return Response.json(DEFAULT_ADV_FIELD_MAP);
      if (url.endsWith(`${desc("1", "json").asset}`)) return Response.json({ settings: {}, stages: {} });
      if (url.endsWith(`${desc("2", "json").asset}`)) return Response.json({ nodes: [] });
      if (url.includes(`/assets/${"3".repeat(64)}.json`) || url.includes(`/assets/${"4".repeat(64)}.json`)
        || url.includes(`/assets/${"5".repeat(64)}.json`) || url.includes(`/assets/${"6".repeat(64)}.json`)
        || url.includes(`/assets/${"7".repeat(64)}.json`)) {
        return Response.json({ fonts: {} });
      }
      if (url.startsWith(`${RELEASE_ROOT}/`)) {
        const match = /adv_script_mujica_002_1_02-([A-Za-z]+)\.json$/.exec(url);
        const table = match?.[1] as keyof typeof tableByName | undefined;
        return Response.json(table && table in tableByName ? tableByName[table] : []);
      }
      throw new Error(`unexpected URL: ${url}`);
    }) as typeof fetch;
    const tableByName: Record<string, unknown> = {
      Episode: ASSEMBLY_TABLES.episode,
      Text: ASSEMBLY_TABLES.text,
      Sound: [],
      SoundCueSheet: [],
      Video: [],
    };

    const events: Array<[number, number]> = [];
    const session = await resolveDirectStorySource({
      advId: ADV_ID,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      releaseRoot: RELEASE_ROOT,
      baseFetch: allFetch,
      tableFetch: allFetch,
      useWorker: false,
      onProgress: (loaded, total) => events.push([loaded, total]),
    });
    try {
      // Resolver no longer fakes 100% of all story packs before the player runs: without eager warmup only
      // the packs needed for assembly load here, so progress stays strictly below uniqueTotal and monotonic.
      expect(events.length).toBeGreaterThanOrEqual(1);
      expect(events[0]).toEqual([0, uniqueTotal]);
      for (const [loaded, total] of events) expect(total).toBe(uniqueTotal);
      for (let i = 1; i < events.length; i += 1) {
        expect(events[i]![0]).toBeGreaterThanOrEqual(events[i - 1]![0]);
      }
      expect(events.at(-1)![0]).toBeLessThan(uniqueTotal);

      const zhFiles = (session.manifest.languages as Record<string, { files: Record<string, unknown> }>)["zh-Hans"]!.files;
      expect(zhFiles["ui/fonts/ui_atlas.png"]).toEqual(desc("c", "png", 321));
      expect(zhFiles["ui/simple/fonts/simple_atlas.png"]).toEqual(desc("d", "png", 654));
      expect(zhFiles["text.json"]).toEqual(desc("e", "json", 77));
    } finally {
      session.dispose();
    }
  });
});

describe("Wave 2 Task 3: story reader chat icons, birthday cover, script 404 resilience", () => {
  test("chat icon URLs map to pool textures in commonMediaFiles and load via loadStoryPoolReaderImages", async () => {
    const map = makeBaseMediaMap();
    map.commonMediaFiles = {
      "textures/adv_data_mahoro_019_chaticon_hs_2nd_01-f66bf174.png": desc("8", "png", 1234),
      "textures/adv_data_nagi_018_chaticon_hs_1st_01-1ca0cb34.png": desc("9", "png", 2345),
    };
    const mahoroReleaseUrl = `${RELEASE_ROOT}/zh-cn/Adv/Chat/Icon/adv_data_mahoro_019_chaticon_hs_2nd_01/adv_data_mahoro_019_chaticon_hs_2nd_01.webp`;
    expect(findPoolMediaImageAsset(map, mahoroReleaseUrl)).toBe(desc("8", "png").asset);

    const root = `${STORY_POOL_CDN}`;
    const result = await loadStoryPoolReaderImages(ADV_ID, "tw", [mahoroReleaseUrl], {
      storyPoolCdn: root,
      metadataFetch: (async () => Response.json({
        ...map,
        commonMediaFiles: map.commonMediaFiles,
      })) as typeof fetch,
    });
    try {
      expect(result.urls[mahoroReleaseUrl]).toBe(`${root}${desc("8", "png").asset}`);
      expect(result.urls[mahoroReleaseUrl]).not.toContain("Adv/Chat/Icon");
    } finally {
      result.dispose();
    }
  });

  test("birthday artwork uses published banner instead of missing Story/Image/Episode cover; main still uses image", () => {
    const birthday = {
      category: "birthday" as const,
      assets: { image: "ui_image_chapter_33_episode_5", banner: "ui_banner_chapter_33_episode_5" },
    };
    const bUrl = getStoryArtworkUrl(birthday, "zh-CN");
    expect(bUrl).toContain("Story/Banner/Episode/ui_banner_chapter_33_episode_5");
    expect(bUrl).not.toContain("ui_image_chapter_33_episode_5");

    const mainUrl = getStoryArtworkUrl({
      category: "main",
      assets: { image: "ui_image_chapter_2_episode_2", banner: "ui_banner_chapter_2_episode_2" },
    }, "zh-CN");
    expect(mainUrl).toContain("Story/Image/Episode/ui_image_chapter_2_episode_2");
  });

  test("fetchAndParseStory tolerates 404 on Sound/SoundCueSheet tables without losing readable script lines", async () => {
    storyTableCache.tables.clear();
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("-Episode/")) return Response.json({ _header: [], _allData: [{ _index: 0, _command: 2, _advTextID: "t1", _targetTextIDs: [] }] });
      if (url.includes("-Text/")) return Response.json({ _header: [], _allData: [{ _id: "t1", _japanese: "hi", _simplifiedChinese: "你好" }] });
      if (url.includes("-Sound/") || url.includes("-SoundCueSheet/")) {
        return new Response("not found", { status: 404 });
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;
    const script = await fetchAndParseStory("adv_script_no_audio_tables", { locale: "zh-CN", fetcher });
    expect(script.lines).toHaveLength(1);
    expect(script.lines[0]?.text).toBe("你好");
    storyTableCache.tables.clear();
  });
});

describe("Wave 2 Task 3.3 / 3.5: AssetViewer index.json, slidepuzzle dedup and deck build.json coalescing", () => {
  test("staticBrowserQueries coalesces browser/index.json across concurrent callers and Strict Mode aborts", async () => {
    const root = "https://asset-viewer.example.test/release";
    let indexCalls = 0;
    let releaseIndex!: () => void;
    const gate = new Promise<void>((resolve) => { releaseIndex = resolve; });
    const readJson = (async (url: string) => {
      if (url.endsWith("/browser/index.json")) {
        indexCalls += 1;
        await gate;
        return {
          format: "moenotes.browser/1",
          sources: [{
            region: "tw", locale: "zh-Hant", language: "zh-tw", resource_version: "1", snapshot: "tw:zh-Hant:1",
            path: "browser/tw-catalog.json",
          }],
        };
      }
      return { entries: [] };
    }) as unknown as Parameters<typeof staticBrowserQueries>[1];

    const read = staticBrowserQueries(root, readJson);
    const c1 = new AbortController();
    const c2 = new AbortController();
    const regionsUrl = `${root}/regions`;
    const q1 = read(regionsUrl, c1.signal);
    const q2 = read(regionsUrl, c2.signal);
    const q3 = read(regionsUrl, new AbortController().signal);

    await Bun.sleep(5);
    expect(indexCalls).toBe(1);
    c1.abort();
    c2.abort();
    releaseIndex();

    await expect(q1).rejects.toMatchObject({ name: "AbortError" });
    await expect(q2).rejects.toMatchObject({ name: "AbortError" });
    const regions = await q3 as Array<{ id: string }>;
    expect(regions[0]?.id).toBe("tw");
    expect(indexCalls).toBe(1);

    // Pre-aborted signal rejects without touching network.
    await expect(read(regionsUrl, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(indexCalls).toBe(1);
  });

  test("slidepuzzle fetches only the single configured URL and deduplicates failing remounts within backoff window", async () => {
    Object.assign(assetConfig, {
      slidePuzzle: {
        site: "https://slidepuzzle.example.test/dist",
      },
    });
    const requested: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    try {
      const first = fetchPuzzleIndex({ force: true });
      await expect(first).rejects.toThrow("https://slidepuzzle.example.test/dist/index.jsonl");
      // Immediate second mount does NOT re-fire the 404 request.
      const second = fetchPuzzleIndex();
      await expect(second).rejects.toThrow();
      expect(requested).toEqual(["https://slidepuzzle.example.test/dist/index.jsonl"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("deck resolveDeckRuntime coalesces build.json across Strict Mode abort without cancelling network request", async () => {
    const siteBase = `${RELEASE_ROOT}/music/zh-cn`;
    const manifest = {
      format: REPLAY_MANIFEST_FORMAT,
      deckData: { format: "nnnotes.deck-data/1", url: "deck.json", sha256: "a".repeat(64), bytes: 10 },
      engine: { model: { commit: "abc123" } },
      recommendEngine: {
        model: { commit: "abc123" },
        js: { url: "js.js", sha256: "b".repeat(64), bytes: 10 },
        wasm: { url: "wasm.wasm", sha256: "c".repeat(64), bytes: 10 },
      },
    };
    const manifestDoc = new TextEncoder().encode(JSON.stringify(manifest));
    const manifestDigest = await sha256Hex(manifestDoc);
    const buildDoc = new TextEncoder().encode(JSON.stringify({
      replay: { format: REPLAY_MANIFEST_FORMAT, manifestUrl: `replay/${manifestDigest}/manifest.json`, sha256: manifestDigest },
    }));
    const manifestUrl = `${siteBase}/replay/${manifestDigest}/manifest.json`;

    let buildRequests = 0;
    let releaseBuild!: () => void;
    const gate = new Promise<void>((resolve) => { releaseBuild = resolve; });
    const fetchMock = (async (url: string) => {
      if (url === `${siteBase}/build.json`) {
        buildRequests += 1;
        await gate;
        return new Response(buildDoc.slice(), { status: 200 });
      }
      if (url === manifestUrl) return new Response(manifestDoc.slice(), { status: 200 });
      return new Response("not found", { status: 404 });
    }) as unknown as NonNullable<Parameters<typeof resolveDeckRuntime>[1]>["fetch"];

    const opts = {
      sites: { intl: siteBase, jp: siteBase },
      engineOverride: null,
      fetch: fetchMock,
    };
    const c1 = new AbortController();
    const first = resolveDeckRuntime("tw", { ...opts, signal: c1.signal });
    await Bun.sleep(5);
    const second = resolveDeckRuntime("tw", opts);
    await Bun.sleep(5);
    c1.abort();
    releaseBuild();

    await expect(first).rejects.toThrow();
    const resolved = await second;
    expect(resolved.status).toBe("available");
    expect(buildRequests).toBe(1);
  });
});
