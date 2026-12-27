import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { assetConfig } from "../src/config/assets";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import {
  isValidDirectMediaMap,
  resetDirectStoryPoolCaches,
  resolveDirectStorySource,
} from "../src/lib/story/pool-direct";
import type { StoryMediaMap } from "../src/lib/story/assembly/types";

const POOL_CDN = "https://frozen-pool.example.test/moenotes-assets/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const RELEASE_ROOT = "https://frozen-release.example.test/moenotes-assets/current";
const ADV_ID = 10053;
const SCRIPT = "adv_script_frozen_test";

const saved = { poolCdn: assetConfig.poolCdn, releaseRoot: assetConfig.releaseRoot };

beforeEach(() => {
  resetDirectStoryPoolCaches();
  assetConfig.poolCdn = POOL_CDN;
  assetConfig.releaseRoot = RELEASE_ROOT;
});

afterEach(() => {
  resetDirectStoryPoolCaches();
  assetConfig.poolCdn = saved.poolCdn;
  assetConfig.releaseRoot = saved.releaseRoot;
});

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function plainDesc(obj: unknown, store: Map<string, Uint8Array>): Promise<{ asset: string; size: number }> {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const asset = `assets/${await sha256Hex(bytes)}.json`;
  store.set(new URL(asset, STORY_POOL_CDN).href, bytes);
  return { asset, size: bytes.byteLength };
}

async function gzDesc(obj: unknown, store: Map<string, Uint8Array>): Promise<{ asset: string; size: number; stored: number }> {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  const wire = new Uint8Array(gzipSync(raw));
  const asset = `assets/${await sha256Hex(wire)}.json.gz`;
  store.set(new URL(asset, STORY_POOL_CDN).href, wire);
  return { asset, size: raw.byteLength, stored: wire.byteLength };
}

function languageMap() {
  return Object.fromEntries(["ja", "en", "zh-Hant", "zh-Hans", "ko"].map((lang, i) => [lang, `text-${lang}`]));
}

async function makeMediaMap(store: Map<string, Uint8Array>): Promise<StoryMediaMap> {
  const sceneBase = await plainDesc({ settings: {}, stages: {} }, store);
  const uiBase = await plainDesc({ nodes: [], materials: {}, textures: {}, sprites: {} }, store);
  const fontDesc = await plainDesc({ format: "ournotes.story-fonts/1", language: "ja", fonts: {} }, store);
  return {
    format: "moenotes.story-media-map/1",
    advId: ADV_ID,
    asset: SCRIPT,
    playbackMode: 0,
    master: { _id: ADV_ID, _advEpisodeAsset: SCRIPT, _titleTextId: "0", _playbackMode: 0 },
    resources: [],
    models: {},
    storyModels: {},
    audioIndex: {},
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null, crilips: null },
    stages: {},
    baseTemplates: { sceneBase, uiBase, fontsByLang: Object.fromEntries(Object.keys(languageMap()).map((l) => [l, fontDesc])) },
    commonMediaFiles: {},
    requires: { cubismCore: true, motionSync: false, baseCommands: [] },
    titlesByLang: { "zh-Hans": "想要了解" },
    chatStatusTextsByLang: {},
    audio: false,
    audioFormat: null,
  };
}

function frozenEpisode() {
  return {
    advId: ADV_ID,
    asset: SCRIPT,
    commandCount: 1,
    commands: [{ i: 0, cmd: "Talk", AdvTextID: "1" }],
    text: { "1": { japanese: "中学生A", english: "Middle schooler A", traditionalChinese: "中學生A", simplifiedChinese: "中学生A", korean: "중학생A" } },
    sounds: {},
    cuesheets: {},
    videos: {},
    resources: [],
    master: { _id: ADV_ID, _advEpisodeAsset: SCRIPT, _titleTextId: "0", _playbackMode: 0 },
    title: null,
  };
}

function tableResponseFor(table: string) {
  if (table === "Episode") return [{ _index: 0, _command: 2, _advTextId: "1" }];
  if (table === "Text") return [{ _id: "1", _japanese: "中学生A", _simplifiedChinese: "初中生A", _traditionalChinese: "中學生A", _english: "Middle schooler A", _korean: "중학생A" }];
  return [];
}

function installMockFetch(blobs: Map<string, Uint8Array>, mediaMap: StoryMediaMap, thinManifest: unknown, releaseTables: boolean) {
  const urls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url === `${STORY_POOL_CDN}meta/media-maps/tw/${ADV_ID}.json`) return Response.json(mediaMap);
    if (url === `${STORY_POOL_CDN}meta/adv-field-map.json`) return Response.json(DEFAULT_ADV_FIELD_MAP);
    if (url === `${STORY_POOL_CDN}meta/manifests/tw/${ADV_ID}.json`) {
      return thinManifest ? Response.json(thinManifest) : new Response("not found", { status: 404 });
    }
    if (blobs.has(url)) return new Response(blobs.get(url)!, { status: 200 });
    if (releaseTables && url.startsWith(`${RELEASE_ROOT}/`)) {
      const m = /-([A-Za-z]+)\.json$/.exec(url);
      return Response.json(tableResponseFor(m?.[1] ?? ""));
    }
    throw new Error(`unexpected request: ${url}`);
  }) as typeof fetch;
  return { fetcher, urls };
}

async function readAssembledEpisode(session: { fetch: typeof fetch; manifest: unknown }) {
  const manifest = session.manifest as { files: Record<string, { asset: string }> };
  const url = new URL(manifest.files["episode.json"]!.asset, STORY_POOL_CDN).href;
  const res = await session.fetch(url);
  return res.json() as Promise<{ text: Record<string, Record<string, string>> }>;
}

describe("Stage 2 frozen pool episode vs mutable release script tables", () => {
  test("uses mediaMap.episodeFile directly and never fetches release script tables (U+521D subset drift regression)", async () => {
    const blobs = new Map<string, Uint8Array>();
    const mediaMap = await makeMediaMap(blobs);
    const epDesc = await gzDesc(frozenEpisode(), blobs);
    mediaMap.episodeFile = epDesc;
    expect(isValidDirectMediaMap(mediaMap, ADV_ID)).toBe(true);

    const { fetcher, urls } = installMockFetch(blobs, mediaMap, null, true);
    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT,
      baseFetch: fetcher, useWorker: false,
    });
    try {
      const ep = await readAssembledEpisode(session);
      expect(ep.text["1"]!.simplifiedChinese).toBe("中学生A");
      expect(ep.text["1"]!.simplifiedChinese).not.toContain("初");
      expect(urls.some((u) => u.startsWith(`${RELEASE_ROOT}/`))).toBe(false);
      expect(urls.some((u) => u.endsWith(`/${ADV_ID}.json`) && u.includes("meta/manifests"))).toBe(false);
    } finally {
      session.dispose();
    }
  });

  test("never fetches Stage 1 thin manifests when episodeFile is absent (pure media-map fallback)", async () => {
    const blobs = new Map<string, Uint8Array>();
    const mediaMap = await makeMediaMap(blobs);
    const epDesc = await gzDesc(frozenEpisode(), blobs);
    const thin = { format: "ournotes.story-manifest/2", advId: ADV_ID, files: { "episode.json": epDesc } };
    const { fetcher, urls } = installMockFetch(blobs, mediaMap, thin, true);
    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT,
      baseFetch: fetcher, useWorker: false,
    });
    try {
      const ep = await readAssembledEpisode(session);
      expect(ep.text["1"]!.simplifiedChinese).toBe("初中生A");
      expect(urls.some((u) => u.includes("meta/manifests/"))).toBe(false);
    } finally {
      session.dispose();
    }
  });

  test("falls back to release script tables when the media map supplies no episodeFile", async () => {
    const blobs = new Map<string, Uint8Array>();
    const mediaMap = await makeMediaMap(blobs);
    const { fetcher, urls } = installMockFetch(blobs, mediaMap, null, true);
    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT,
      baseFetch: fetcher, useWorker: false,
    });
    try {
      const ep = await readAssembledEpisode(session);
      expect(ep.text["1"]!.simplifiedChinese).toBe("初中生A");
      expect(urls.some((u) => u.startsWith(`${RELEASE_ROOT}/`) && u.endsWith("-Text.json"))).toBe(true);
    } finally {
      session.dispose();
    }
  });
});
