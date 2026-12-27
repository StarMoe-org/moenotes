import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
// Import internal modules directly so the browser custom-element HTMLElement base class is never evaluated in Bun.
// @ts-expect-error upstream JS module without declaration path mapping
import { loadStoryStore } from "../node_modules/ournotes-player/src/story/assets.js";
import { assetConfig } from "../src/config/assets";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import { resetStoryPackCaches } from "../src/lib/story/assembly/pack";
import { resetDirectStoryPoolCaches, resolveDirectStorySource } from "../src/lib/story/pool-direct";
import { StoryLoadProgress, type StoryLoadProgressUpdate } from "../src/lib/story/load-progress";
import type { StoryMediaMap } from "../src/lib/story/assembly/types";

const POOL_CDN = "https://progress-int-pool.example.test/pool/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const RELEASE_ROOT = "https://progress-int-release.example.test/current";
const ADV_ID = 4242;
const saved = { poolCdn: assetConfig.poolCdn, storyPoolCdn: assetConfig.storyPoolCdn, releaseRoot: assetConfig.releaseRoot };

beforeEach(() => {
  resetDirectStoryPoolCaches();
  resetStoryPackCaches();
  Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT });
});

afterEach(() => {
  resetDirectStoryPoolCaches();
  resetStoryPackCaches();
  Object.assign(assetConfig, saved);
});

async function shaHex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const h = await crypto.subtle.digest("SHA-256", copy.buffer);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function buildPack(kind: string, entries: Array<[string, Uint8Array]>) {
  const rawEntries: Record<string, [number, number]> = {};
  let offset = 0;
  const payloads: Uint8Array[] = [];
  for (const [key, data] of entries) {
    rawEntries[key] = [offset, data.byteLength];
    offset += data.byteLength;
    payloads.push(data);
  }
  const headerText = JSON.stringify({ format: "moenotes.static-pack/1", kind, entries: rawEntries });
  const headerBytes = new TextEncoder().encode(headerText);
  const paddedLen = Math.ceil(Math.max(64, headerBytes.byteLength) / 4) * 4;
  const total = 16 + paddedLen + offset;
  const pack = new Uint8Array(total);
  pack.set(new TextEncoder().encode("MNPK0001"), 0);
  const dv = new DataView(pack.buffer);
  dv.setUint32(8, paddedLen, true);
  dv.setUint32(12, entries.length, true);
  pack.set(headerBytes, 16);
  for (let i = 16 + headerBytes.byteLength; i < 16 + paddedLen; i += 1) pack[i] = 0x20;
  let at = 16 + paddedLen;
  for (const p of payloads) { pack.set(p, at); at += p.byteLength; }
  const sha = await shaHex(pack);
  return { path: `packs/${sha}.pack`, sha256: sha, size: pack.byteLength, bytes: pack };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Stage 2 pack + loose integration with real loadStoryStore and StoryLoadProgress", () => {
  test("progress stays loaded < total while pack/loose fetches are pending and enters initializing after transfers", async () => {
    const packAsset = `assets/${"a".repeat(64)}.png`;
    const looseAsset = `assets/${"b".repeat(64)}.m4a`;
    const packPayload = new Uint8Array(20_000).fill(7);
    const loosePayload = new Uint8Array(16_000).fill(9);

    const builtPack = await buildPack("story", [[packAsset, packPayload]]);
    const packItem = { kind: "story", path: builtPack.path, size: builtPack.size, sha256: builtPack.sha256, provides: [packAsset] };

    const sceneRaw = new TextEncoder().encode(JSON.stringify({ settings: {}, stages: {} }));
    const uiRaw = new TextEncoder().encode(JSON.stringify({ nodes: [] }));
    const fontRaw = new TextEncoder().encode(JSON.stringify({ language: "ja", fonts: {} }));
    const epObj = { advId: ADV_ID, commands: [], text: {}, master: { _id: ADV_ID, _playbackMode: 0, _titleTextId: "0" } };
    const epRaw = new TextEncoder().encode(JSON.stringify(epObj));
    const epWire = new Uint8Array(gzipSync(epRaw));
    const epAsset = `assets/${await shaHex(epWire)}.json.gz`;

    const sceneDesc = { asset: `assets/${await shaHex(sceneRaw)}.json`, size: sceneRaw.byteLength };
    const uiDesc = { asset: `assets/${await shaHex(uiRaw)}.json`, size: uiRaw.byteLength };
    const fontDesc = { asset: `assets/${await shaHex(fontRaw)}.json`, size: fontRaw.byteLength };
    const epDesc = { asset: epAsset, size: epRaw.byteLength, stored: epWire.byteLength };

    const mm: StoryMediaMap = {
      format: "moenotes.story-media-map/1", advId: ADV_ID, asset: "adv_test", playbackMode: 0,
      master: { _id: ADV_ID, _playbackMode: 0, _titleTextId: "0", _advEpisodeAsset: "adv_test" },
      resources: [], models: {}, storyModels: {}, audioIndex: {},
      media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: null, videos: null },
      stages: {},
      baseTemplates: { sceneBase: sceneDesc, uiBase: uiDesc, fontsByLang: { ja: fontDesc } },
      commonMediaFiles: {
        "textures/a.png": { asset: packAsset, size: packPayload.byteLength },
        "audio/adv_voice_test/v.m4a": { asset: looseAsset, size: loosePayload.byteLength },
      },
      packs: { version: 1, items: [packItem] },
      episodeFile: epDesc,
      requires: { cubismCore: true, motionSync: false, baseCommands: [] },
      titlesByLang: {}, chatStatusTextsByLang: {}, audio: true, audioFormat: "aac",
    };

    const events: StoryLoadProgressUpdate[] = [];
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });

    // Deferred gates for the pack and loose network bodies so we can inspect progress mid-transfer.
    let packRelease!: () => void;
    let looseRelease!: () => void;
    const packHold = new Promise<void>((r) => { packRelease = r; });
    const looseHold = new Promise<void>((r) => { looseRelease = r; });

    const makeSlowStream = (bytes: Uint8Array, hold: Promise<void>) => new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(bytes.subarray(0, Math.floor(bytes.byteLength / 2)));
        await hold;
        controller.enqueue(bytes.subarray(Math.floor(bytes.byteLength / 2)));
        controller.close();
      },
    });

    const customFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${STORY_POOL_CDN}meta/media-maps/tw/${ADV_ID}.json`) return Response.json(mm);
      if (url === `${STORY_POOL_CDN}meta/adv-field-map.json`) return Response.json(DEFAULT_ADV_FIELD_MAP);
      if (url === `${STORY_POOL_CDN}${builtPack.path}`) {
        return new Response(makeSlowStream(builtPack.bytes, packHold), {
          status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(builtPack.size) },
        });
      }
      if (url === `${STORY_POOL_CDN}${looseAsset}`) {
        return new Response(makeSlowStream(loosePayload, looseHold), {
          status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(loosePayload.byteLength) },
        });
      }
      if (url === `${STORY_POOL_CDN}${sceneDesc.asset}`) return new Response(sceneRaw);
      if (url === `${STORY_POOL_CDN}${uiDesc.asset}`) return new Response(uiRaw);
      if (url === `${STORY_POOL_CDN}${fontDesc.asset}`) return new Response(fontRaw);
      if (url === `${STORY_POOL_CDN}${epDesc.asset}`) return new Response(epWire, { headers: { "content-length": String(epWire.byteLength) } });
      throw new Error(`unexpected URL: ${url}`);
    }) as typeof fetch;

    const session = await resolveDirectStorySource({
      advId: ADV_ID, region: "tw", storyPoolCdn: STORY_POOL_CDN, releaseRoot: RELEASE_ROOT,
      language: "ja", baseFetch: customFetch, progressTracker: tracker, useWorker: false,
    });
    try {
      // The template pack is NOT in commonMediaFiles (only scene/ui came loose), so `builtPack` may not have started yet.
      tracker.markPlayerLoadStarted();
      const storePromise = loadStoryStore(session.src, {
        lang: "ja", fetch: session.fetch, manifest: { url: session.src, manifest: session.manifest },
      });

      // Let requests begin and first halves arrive; hold the second half of every remaining network body.
      await sleep(30);
      packRelease();
      await sleep(20);
      // While the loose `.m4a` second half is still held by the network, progress must never report total/total.
      const pendingSnapshot = [...events];
      expect(pendingSnapshot.some((e) => e.phase === "initializing")).toBe(false);
      for (const e of pendingSnapshot) {
        if (e.phase === "loading") expect(e.loaded).toBeLessThan(e.total);
      }

      looseRelease();
      await storePromise;
      await sleep(15);
      expect(events.at(-1)?.phase).toBe("initializing");
      const finalInit = events.at(-1) as { loaded: number; total: number };
      expect(finalInit.loaded).toBe(finalInit.total);
      for (const e of events) {
        if (e.phase === "loading") expect(e.loaded).toBeLessThan(e.total);
      }
      tracker.markPlayerReady();
    } finally {
      session.dispose();
      tracker.dispose();
    }
  }, 15_000);
});
