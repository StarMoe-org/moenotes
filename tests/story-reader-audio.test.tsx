import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { assetConfig } from "../src/config/assets";
import StoryAudioPackProgressBar from "../src/components/story/StoryAudioPackProgressBar";
import {
  createStoryAudioPackResolver,
  formatAudioPackProgress,
} from "../src/lib/story/audio-pack";
import { MNPK_FORMAT, resetMnpkPackCaches as resetStoryPackCaches } from "../src/lib/packs/mnpk";
import type { StoryMediaMap } from "../src/lib/story/pool-metadata";
import { resetStoryPoolMetadataCaches as resetDirectStoryPoolCaches } from "../src/lib/story/pool-metadata";
type StoryPackItem = NonNullable<StoryMediaMap["packs"]>["items"][number];
import { messagesByLocale, t } from "../src/i18n";
import type { AppLocale } from "../src/config/locales";

const POOL_CDN = "https://pool-cdn.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const RELEASE_ROOT = "https://release.example.test/moenotes-assets/current";
const VOICE_HASH = "3d6ceea9bb8c57f985156d6334d83eb78a8a36a936d0136a3bcc8e966a1448cb";
const VOICE_ASSET = `assets/${VOICE_HASH}.m4a`;
const VOICE_CUE = { sheet: "adv_voice_mygo_001_1_01", cue: "adv_voice_mygo_001_1_01_002" };
const LOOSE_VOICE_URL = `${STORY_POOL_CDN}${VOICE_ASSET}`;
const RELEASE_VOICE_404_URL = `${RELEASE_ROOT}/zh-Hans/Cri/Sound/${VOICE_CUE.sheet}/${VOICE_CUE.cue}.m4a`;

const savedConfig = {
  poolCdn: assetConfig.poolCdn,
  storyPoolCdn: assetConfig.storyPoolCdn,
  releaseRoot: assetConfig.releaseRoot,
};

beforeEach(() => {
  Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT });
  resetStoryPackCaches();
  resetDirectStoryPoolCaches();
});

afterEach(() => {
  resetStoryPackCaches();
  resetDirectStoryPoolCaches();
  Object.assign(assetConfig, savedConfig);
});

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data.slice().buffer as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function buildVoicePack(extraBytes = 65_536, marker = 0x5a): Promise<{
  bytes: Uint8Array;
  sha256: string;
  path: string;
  url: string;
  size: number;
  item: StoryPackItem;
}> {
  const voiceBytes = new Uint8Array(2048).fill(marker);
  const headerObj = { format: MNPK_FORMAT, kind: "story", entries: { [VOICE_ASSET]: [0, voiceBytes.byteLength] } };
  const headerJson = new TextEncoder().encode(JSON.stringify(headerObj));
  let headerPadded = (headerJson.byteLength + 3) & ~3;
  if (headerPadded < 64) headerPadded = 64;
  const dataBase = 16 + headerPadded;
  const total = Math.max(extraBytes, dataBase + voiceBytes.byteLength);
  const bytes = new Uint8Array(total);
  bytes.set(new TextEncoder().encode("MNPK0001"), 0);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(8, headerPadded, true);
  dv.setUint32(12, 1, true);
  bytes.fill(0x20, 16, dataBase);
  bytes.set(headerJson, 16);
  bytes.set(voiceBytes, dataBase);
  const sha256 = await sha256Hex(bytes);
  const path = `packs/${sha256}.pack`;
  return {
    bytes,
    sha256,
    path,
    url: `${STORY_POOL_CDN}${path}`,
    size: total,
    item: { kind: "story", path, size: total, sha256, provides: [VOICE_ASSET] },
  };
}

function makeMediaMap(packItems: StoryPackItem[]): StoryMediaMap {
  return {
    format: "moenotes.story-media-map/1",
    advId: 10000,
    asset: "adv_script_mygo_001_1_01",
    playbackMode: 0,
    master: { _playbackMode: 0, _titleTextId: "1" },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: { [VOICE_CUE.sheet]: `audio/${VOICE_CUE.sheet}` },
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
    stages: {},
    baseTemplates: {
      sceneBase: { asset: `assets/${"b".repeat(64)}.json` },
      uiBase: { asset: `assets/${"c".repeat(64)}.json` },
      fontsByLang: {},
    },
    commonMediaFiles: {
      [`audio/${VOICE_CUE.sheet}/${VOICE_CUE.cue}.m4a`]: { asset: VOICE_ASSET, size: 2048 },
    },
    packs: { version: 1, items: packItems },
    requires: { cubismCore: true, motionSync: false, baseCommands: [] },
    titlesByLang: {},
    chatStatusTextsByLang: {},
    audio: true,
    audioFormat: "aac",
  };
}

describe("regular story reader audio: single click direct loose fetch vs auto-play pack fetch", () => {
  test("single-line resolveVoiceUrl plays the real loose pool m4a URL with zero .pack requests and zero release CRI 404 probes", async () => {
    const pack = await buildVoicePack();
    const map = makeMediaMap([pack.item]);
    const requested: string[] = [];
    const metadataFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      expect(url).toBe(`${STORY_POOL_CDN}meta/media-maps/tw/10000.json`);
      return Response.json(map);
    }) as typeof fetch;
    const networkFetch = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      throw new Error("single-line click must never fetch a pack");
    }) as typeof fetch;

    const resolver = createStoryAudioPackResolver({
      advId: 10000,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch,
    });
    try {
      const url1 = await resolver.resolveVoiceUrl(VOICE_CUE, RELEASE_VOICE_404_URL);
      expect(url1).toBe(LOOSE_VOICE_URL);
      expect(url1).not.toContain("/Cri/Sound/");
      const url2 = await resolver.resolveVoiceUrl(VOICE_CUE, RELEASE_VOICE_404_URL);
      expect(url2).toBe(LOOSE_VOICE_URL);
      expect(requested.filter((u) => u.endsWith(".pack"))).toHaveLength(0);
      expect(requested.some((u) => u.includes("/Cri/Sound/"))).toBe(false);

      // Unknown cue never returns the guaranteed-404 releaseRoot CRI URL.
      const missing = await resolver.resolveVoiceUrl({ sheet: VOICE_CUE.sheet, cue: "missing_cue" }, RELEASE_VOICE_404_URL);
      expect(missing).toBe("");
      expect(requested.filter((u) => u.endsWith(".pack"))).toHaveLength(0);
    } finally {
      resolver.dispose();
    }
  });

  test("Auto-Play ensureAudioPacks streams .pack with real mid-stream progress, drives progress bar UI, and caches pack slices for single click", async () => {
    const pack = await buildVoicePack(96 * 1024, 0x77);
    const map = makeMediaMap([pack.item]);
    const packRequests: string[] = [];
    const chunkSize = Math.ceil(pack.size / 4);
    const metadataFetch = (async () => Response.json(map)) as typeof fetch;
    const networkFetch = (async (input: RequestInfo | URL) => {
      const url = String(input).split("?")[0];
      packRequests.push(String(input));
      expect(url).toBe(pack.url);
      let offset = 0;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (offset >= pack.size) {
            controller.close();
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 5));
          const end = Math.min(pack.size, offset + chunkSize);
          controller.enqueue(pack.bytes.slice(offset, end));
          offset = end;
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "content-type": "application/octet-stream", "content-length": String(pack.size) },
      });
    }) as typeof fetch;

    const twResolver = createStoryAudioPackResolver({
      advId: 10000,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch,
    });
    try {
      const progressEvents: Array<{ loadedBytes: number; totalBytes: number }> = [];
      let sawMidStream = false;
      const ensuredPromise = twResolver.ensureAudioPacks({
        onProgress: (p) => {
          progressEvents.push(p);
          if (p.totalBytes === pack.size && p.loadedBytes > 0 && p.loadedBytes < p.totalBytes) {
            sawMidStream = true;
            // Render the progress UI mid-download with this exact progress snapshot.
            const html = renderToString(
              <StoryAudioPackProgressBar locale="zh-CN" progress={p} onCancel={() => {}} />,
            );
            expect(html).toContain('role="progressbar"');
            expect(html).toContain('data-testid="story-pack-progress"');
            expect(html).toContain(t("zh-CN", "story.ui.packDownloading", {
              loaded: formatAudioPackProgress(p.loadedBytes, p.totalBytes).loadedMb,
              total: formatAudioPackProgress(p.loadedBytes, p.totalBytes).totalMb,
              percent: formatAudioPackProgress(p.loadedBytes, p.totalBytes).percent,
            }));
          }
        },
      });
      const ensured = await ensuredPromise;
      expect(sawMidStream).toBe(true);
      expect(ensured).toEqual({ loaded: true, packCount: 1, loadedPackCount: 1 });
      expect(packRequests).toHaveLength(1);

      // Monotonic non-decreasing real wire bytes, never reaching total before completion.
      for (let i = 1; i < progressEvents.length; i += 1) {
        expect(progressEvents[i]!.loadedBytes).toBeGreaterThanOrEqual(progressEvents[i - 1]!.loadedBytes);
      }
      expect(progressEvents.at(-1)).toEqual({ loadedBytes: pack.size, totalBytes: pack.size });

      // After Auto-Play loaded the pack into memory, single click reuses cached blob slice with zero network.
      const cachedVoiceUrl = await twResolver.resolveVoiceUrl(VOICE_CUE, RELEASE_VOICE_404_URL);
      expect(cachedVoiceUrl.startsWith("blob:")).toBe(true);
      const fetched = await globalThis.fetch(cachedVoiceUrl);
      const fetchedBytes = new Uint8Array(await fetched.arrayBuffer());
      expect(fetchedBytes.byteLength).toBe(2048);
      expect(fetchedBytes[0]).toBe(0x77);
      expect(packRequests).toHaveLength(1);
    } finally {
      twResolver.dispose();
    }
  });

  test("cancelling Auto-Play mid-download aborts cleanly, suppresses further progress callbacks and leaves single-click loose audio working", async () => {
    const pack = await buildVoicePack(96 * 1024, 0x33);
    const map = makeMediaMap([pack.item]);
    const firstChunk = 16 * 1024;
    let releaseRest!: () => void;
    const restGate = new Promise<void>((resolve) => { releaseRest = resolve; });
    let streamController!: ReadableStreamDefaultController<Uint8Array>;

    let streamFetchCalls = 0;
    const metadataFetch = (async () => Response.json(map)) as typeof fetch;
    const networkFetch = (async () => {
      streamFetchCalls += 1;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
          controller.enqueue(pack.bytes.slice(0, firstChunk));
        },
        async pull() {
          await restGate;
        },
      });
      return new Response(body, {
        status: 200,
        headers: { "content-type": "application/octet-stream", "content-length": String(pack.size) },
      });
    }) as typeof fetch;

    const resolver = createStoryAudioPackResolver({
      advId: 10000,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch,
    });
    try {
      const controller = new AbortController();
      const progressEvents: number[] = [];
      let midStreamSeen = false;
      const done = resolver.ensureAudioPacks({
        signal: controller.signal,
        onProgress: (p) => {
          progressEvents.push(p.loadedBytes);
          if (p.loadedBytes > 0 && p.loadedBytes < p.totalBytes) {
            midStreamSeen = true;
            controller.abort();
          }
        },
      });
      await expect(done).rejects.toBeDefined();
      expect(midStreamSeen).toBe(true);
      expect(streamFetchCalls).toBe(1);
      expect(controller.signal.aborted).toBe(true);
      expect(progressEvents.some((n) => n > 0 && n < pack.size)).toBe(true);

      // Release the remaining stream bytes after cancellation; caller's onProgress must stay silent.
      const countAtAbort = progressEvents.length;
      releaseRest();
      try { streamController.enqueue(pack.bytes.slice(firstChunk)); } catch { /* stream may already be cancelled */ }
      try { streamController.close(); } catch { /* ignore */ }
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(progressEvents).toHaveLength(countAtAbort);

      // Single click still resolves the direct loose m4a cleanly after cancelling auto-play.
      const loose = await resolver.resolveVoiceUrl(VOICE_CUE, RELEASE_VOICE_404_URL);
      expect(loose).toBe(LOOSE_VOICE_URL);
    } finally {
      releaseRest();
      resolver.dispose();
    }
  });

  test("unavailable .pack or episode without audio packs falls back gracefully to loose per-line pool audio", async () => {
    const pack = await buildVoicePack();
    const mapWithPack = makeMediaMap([pack.item]);
    const metadataFetch = (async () => Response.json(mapWithPack)) as typeof fetch;
    let packAttempts = 0;
    const networkFetch = (async () => {
      packAttempts += 1;
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const resolver = createStoryAudioPackResolver({
      advId: 10000,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch,
      networkFetch,
    });
    try {
      const ensured = await resolver.ensureAudioPacks();
      expect(ensured.loaded).toBe(false);
      expect(ensured.packCount).toBe(1);
      expect(ensured.loadedPackCount).toBe(0);
      expect(packAttempts).toBeGreaterThan(0);
      const loose = await resolver.resolveVoiceUrl(VOICE_CUE, RELEASE_VOICE_404_URL);
      expect(loose).toBe(LOOSE_VOICE_URL);
    } finally {
      resolver.dispose();
    }

    // Episode with no story packs at all: ensureAudioPacks makes zero .pack fetches and returns loaded=false.
    resetDirectStoryPoolCaches();
    const mapNoPacks = makeMediaMap([]);
    delete mapNoPacks.packs;
    const noPackMetaFetch = (async () => Response.json(mapNoPacks)) as typeof fetch;
    let networkCalls = 0;
    const noPackNetFetch = (async () => { networkCalls += 1; throw new Error("unexpected network"); }) as typeof fetch;
    const noPackResolver = createStoryAudioPackResolver({
      advId: 10000,
      region: "tw",
      storyPoolCdn: STORY_POOL_CDN,
      metadataFetch: noPackMetaFetch,
      networkFetch: noPackNetFetch,
    });
    try {
      const ensured = await noPackResolver.ensureAudioPacks();
      expect(ensured).toEqual({ loaded: false, packCount: 0, loadedPackCount: 0 });
      expect(networkCalls).toBe(0);
      expect(await noPackResolver.resolveVoiceUrl(VOICE_CUE, RELEASE_VOICE_404_URL)).toBe(LOOSE_VOICE_URL);
      expect(networkCalls).toBe(0);
    } finally {
      noPackResolver.dispose();
    }
  });

  test("progress bar initial preparing state and i18n strings render properly across all 13 locales", () => {
    const preparingHtml = renderToString(
      <StoryAudioPackProgressBar locale="zh-CN" progress={{ loadedBytes: 0, totalBytes: 0 }} onCancel={() => {}} />,
    );
    expect(preparingHtml).toContain(t("zh-CN", "story.ui.packPreparing"));
    expect(preparingHtml).not.toContain("aria-valuenow");

    const locales = Object.keys(messagesByLocale) as AppLocale[];
    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      const label = t(locale, "story.ui.packDownloading", { loaded: "1.5", total: "10.0", percent: 15 });
      expect(label).toContain("1.5");
      expect(label).toContain("10.0");
      expect(label).toContain("15");
      expect(label).not.toContain("{loaded}");
      expect(t(locale, "story.ui.packPreparing").length).toBeGreaterThan(0);
    }
    expect(t("zh-CN", "story.ui.packDownloading", { loaded: "1.5", total: "10.0", percent: 15 })).toBe(
      "下载语音包中... 1.5 / 10.0 MB (15%)",
    );
    expect(formatAudioPackProgress(5 * 1024 * 1024, 20 * 1024 * 1024)).toEqual({
      percent: 25,
      loadedMb: "5.0",
      totalMb: "20.0",
    });
  });
});
