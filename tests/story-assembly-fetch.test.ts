import { afterEach, describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { assetConfig } from "../src/config/assets";
import { buildAssembledStoryBundle, computeSha256Hex } from "../src/lib/story/assembly/build-manifest";
import { createStoryAssemblyFetch } from "../src/lib/story/assembly/fetch";
import { resolveDirectAssemblyStorySource } from "../src/lib/story/assembly/client";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import { STORY_LANGUAGE_CODES } from "../src/lib/story/assembly/constants";
import type {
  PoolFileDescriptor,
  ScriptTablesBundle,
  StoryLanguageCode,
  StoryMediaMap,
} from "../src/lib/story/assembly/types";
// Load the player's real story loader directly (package exports only expose the package root entry).
// @ts-expect-error - internal JS module of ournotes-player
import { loadStoryStore } from "../node_modules/ournotes-player/src/story/assets.js";

const POOL_CDN = "https://pool-cdn.example.test/";
const STORY_POOL_CDN = `${POOL_CDN}story-pool/`;
const savedPoolCdn = assetConfig.poolCdn;
const savedStoryPoolCdn = assetConfig.storyPoolCdn;

afterEach(() => {
  Object.assign(assetConfig, { poolCdn: savedPoolCdn, storyPoolCdn: savedStoryPoolCdn });
});

function enablePool() {
  Object.assign(assetConfig, { poolCdn: POOL_CDN, storyPoolCdn: STORY_POOL_CDN });
}

async function makeContentAsset(payload: Uint8Array, ext: string) {
  const sha = await computeSha256Hex(payload);
  const asset = `assets/${sha}.${ext}`;
  return { asset, sha, bytes: payload, descriptor: { asset, size: payload.byteLength } as PoolFileDescriptor };
}

async function makeGzipAsset(doc: unknown) {
  const raw = new TextEncoder().encode(JSON.stringify(doc));
  const wire = gzipSync(raw, { mtime: 0 });
  const a = await makeContentAsset(raw, "json.gz");
  const descriptor: PoolFileDescriptor = { asset: a.asset, size: raw.byteLength, stored: wire.byteLength };
  return { ...a, wire, descriptor };
}

function sampleTables(): ScriptTablesBundle {
  return {
    episode: [
      { _index: 0, _command: 36, _targetChatID: 5, _advTextID: "c1" },
      { _index: 1, _command: 37, _targetChatID: 5, _advTextID: "c2", _voiceIDs: [21] },
    ],
    text: [{ _id: "c1", _japanese: "あ", _english: "A", _traditionalChinese: "甲", _simplifiedChinese: "甲", _korean: "가" }],
    sound: [{ _id: 21, _cueName: "cue_21" }],
    soundCueSheet: [{ _id: 1, _cueSheetName: "vs" }],
    video: [],
  };
}

async function buildFixtureMediaMap() {
  const m4a = await makeContentAsset(new TextEncoder().encode("fake-m4a-audio-bytes"), "m4a");
  const png = await makeContentAsset(new TextEncoder().encode("fake-png-image-bytes"), "png");
  const moc3 = await makeContentAsset(new TextEncoder().encode("fake-moc3-model-bytes"), "moc3");

  const fontsByLang: Record<string, PoolFileDescriptor> = {};
  const fontAssets = new Map<string, Uint8Array>();
  for (const lang of STORY_LANGUAGE_CODES) {
    const f = await makeGzipAsset({ texts: { main: { id: lang } }, lang });
    fontsByLang[lang] = f.descriptor;
    fontAssets.set(f.descriptor.asset!, f.wire);
  }

  const mm: StoryMediaMap = {
    format: "moenotes.story-media-map/1",
    advId: 20001,
    asset: "20001",
    playbackMode: 0,
    master: { _id: 20001, _advEpisodeAsset: "20001", _titleTextId: "0", _playbackMode: 0 },
    resources: [],
    models: { model_a: "models/model_a.json" },
    storyModels: { "Character/Live2D/g/m/model/m": "model_a" },
    audioIndex: { vs: "audio/vs" },
    media: { frames: null, effects: null, postEffects: null, stills: null, talkWindows: null, chat: "chat.json", videos: null, crilips: null },
    stages: {},
    baseTemplates: { sceneBase: { asset: `assets/${"1".repeat(64)}.json`, size: 2 }, uiBase: { asset: `assets/${"2".repeat(64)}.json`, size: 2 }, fontsByLang },
    commonMediaFiles: {
      "audio/vs/cue_21.m4a": m4a.descriptor,
      "textures/bg.png": png.descriptor,
    },
    requires: { cubismCore: true, motionSync: false, baseCommands: ["In", "Talk"] },
    titlesByLang: { ja: "題", en: "Title" },
    chatStatusTextsByLang: {
      ja: { incoming: "JA-in" },
      en: { incoming: "EN-in" },
      "zh-Hant": { incoming: "ZT-in" },
      "zh-Hans": { incoming: "ZS-in" },
      ko: { incoming: "KO-in" },
    },
    audio: true,
    audioFormat: "aac",
  };
  return { mm, m4a, png, moc3, fontAssets };
}

describe("story assembly virtual fetch and setLanguage (M8)", () => {
  test("real SHA virtual assets and real loadStoryStore setLanguage keep shared SHAs and 0 media re-downloads", async () => {
    enablePool();
    const { mm, m4a, png, moc3, fontAssets } = await buildFixtureMediaMap();
    const bundle = await buildAssembledStoryBundle({
      tables: sampleTables(),
      mediaMap: mm,
      sceneBase: { settings: {}, stages: {} },
      uiBase: { nodes: [], chatStatusTexts: {} },
    });

    const { manifest, virtualAssets } = bundle;
    const virtualDescriptors: Array<{ asset: string; size: number; stored?: number }> = [];
    for (const files of [manifest.files, ...Object.values(manifest.languages).map((g) => g.files)]) {
      for (const desc of Object.values(files) as Array<{ asset: string; size: number; stored?: number }>) {
        if (virtualAssets.has(desc.asset)) virtualDescriptors.push(desc);
      }
    }
    expect(virtualDescriptors.length).toBeGreaterThan(5);
    for (const desc of virtualDescriptors) {
      expect(desc.asset).toMatch(/^assets\/[0-9a-f]{64}\.json$/);
      expect("stored" in desc).toBe(false);
      const bytes = virtualAssets.get(desc.asset)!;
      expect(desc.size).toBe(bytes.byteLength);
      expect(await computeSha256Hex(bytes)).toBe(desc.asset.slice("assets/".length, -".json".length));
    }

    const upstreamCalls: string[] = [];
    const modelManifestUrl = `${STORY_POOL_CDN}models/model_a.json`;
    const blobByAsset = new Map<string, Uint8Array>([
      [m4a.asset, m4a.bytes],
      [png.asset, png.bytes],
      [moc3.asset, moc3.bytes],
      ...fontAssets.entries(),
    ]);

    // Simulate storyPlayerFetch: IndexedDB hit avoids upstream CDN network downloads.
    const indexedDb = new Map<string, Uint8Array>();
    const cachedBaseFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const cached = indexedDb.get(url);
      if (cached) return new Response(cached.slice(), { status: 200 });
      upstreamCalls.push(url);
      let bytes: Uint8Array | undefined;
      if (url === modelManifestUrl) {
        bytes = new TextEncoder().encode(JSON.stringify({
          format: 3,
          id: "model_a",
          files: { "model.moc3": { asset: moc3.descriptor.asset, size: moc3.bytes.byteLength } },
        }));
      } else {
        const assetKey = new URL(url).pathname.replace(/^\/story-pool\//, "");
        bytes = blobByAsset.get(assetKey);
      }
      if (!bytes) return new Response("missing", { status: 404 });
      indexedDb.set(url, bytes);
      return new Response(bytes.slice(), { status: 200 });
    }) as typeof fetch;

    const virtualUrl = `${STORY_POOL_CDN}stories/${mm.advId}.json`;
    const assemblyFetch = createStoryAssemblyFetch({
      virtualManifestUrl: virtualUrl,
      manifest: manifest as unknown as Record<string, unknown>,
      assetBase: STORY_POOL_CDN,
      virtualAssets,
      baseFetch: cachedBaseFetch,
    });

    const manifestInfo = { url: virtualUrl, manifest };
    const sharedShas = {
      "episode.json": (manifest.files["episode.json"] as { asset: string }).asset,
      "story.json": (manifest.files["story.json"] as { asset: string }).asset,
      "scene.json": (manifest.files["scene.json"] as { asset: string }).asset,
    };

    const jaStore = await loadStoryStore(virtualUrl, { lang: "ja", fetch: assemblyFetch, manifest: manifestInfo });
    expect(jaStore.json("ui/languages.json").language).toBe("ja");
    expect(jaStore.json("ui/ui.json").chatStatusTexts).toEqual({ incoming: "JA-in" });
    expect(jaStore.text("episode.json").length).toBeGreaterThan(10);

    // Direct manifest read returns a fresh, unconsumed Response body on every call.
    const m1 = await assemblyFetch(virtualUrl);
    const m2 = await assemblyFetch(virtualUrl);
    expect((await m1.json()).advId).toBe(20001);
    expect((await m2.json()).advId).toBe(20001);

    const realMediaExtensions = [".m4a", ".png", ".moc3"];
    const realMediaUpstreamBefore = upstreamCalls.filter((u) => realMediaExtensions.some((ext) => u.includes(ext))).length;
    expect(realMediaUpstreamBefore).toBeGreaterThanOrEqual(3); // m4a, png and model moc3 all loaded initially.

    for (const lang of [...STORY_LANGUAGE_CODES, "ja"] as StoryLanguageCode[]) {
      // Exact StoryPlayer._loadStore(lang) call: cached _manifest, no manifest network re-fetch.
      const store = await loadStoryStore(virtualUrl, { lang, fetch: assemblyFetch, manifest: manifestInfo });
      const langFiles = manifest.languages[lang]!.files;
      expect((manifest.files["episode.json"] as { asset: string }).asset).toBe(sharedShas["episode.json"]);
      expect((manifest.files["story.json"] as { asset: string }).asset).toBe(sharedShas["story.json"]);
      expect((manifest.files["scene.json"] as { asset: string }).asset).toBe(sharedShas["scene.json"]);
      expect(store.json("ui/languages.json").language).toBe(lang);
      expect(store.json("ui/ui.json").chatStatusTexts).toEqual(mm.chatStatusTextsByLang[lang]);
      expect(langFiles["ui/languages.json"]).toBeDefined();

      // Virtual assets never touch network, and real media never hit upstream CDN again after first fetch.
      expect(upstreamCalls.some((u) => u.includes(".json") && virtualAssets.has(new URL(u).pathname.replace(/^\/story-pool\//, "")))).toBe(false);
    }
    const realMediaUpstreamAfter = upstreamCalls.filter((u) => realMediaExtensions.some((ext) => u.includes(ext))).length;
    expect(realMediaUpstreamAfter).toBe(realMediaUpstreamBefore);

    await expect(assemblyFetch("https://evil.example.test/story-pool/assets/x.png")).rejects.toThrow();
    await expect(assemblyFetch(`${assetConfig.api}/Adv/Episode/x.json`)).rejects.toThrow();
  });

  test("resolveDirectAssemblyStorySource assembles from media-map, static release tables and pool templates with no envelope", async () => {
    enablePool();
    const { mm, m4a, png, fontAssets } = await buildFixtureMediaMap();
    const advId = mm.advId;
    const releaseRoot = `https://release.example.test/moenotes/versions/${"d".repeat(64)}`;

    const sceneDoc = { settings: { playerSettings: {} }, marker: "scene-from-gz" };
    const sceneGz = await makeGzipAsset(sceneDoc);
    const stageDoc = { stageName: "extra_stage", nodes: [] };
    const stageBlob = await makeContentAsset(new TextEncoder().encode(JSON.stringify(stageDoc)), "json");

    // uiBase via split parts descriptor (two top-level keys).
    const partNodesBytes = new TextEncoder().encode("[{\"id\":1}]");
    const partNodes = await makeContentAsset(partNodesBytes, "json");
    const partMetaBytes = new TextEncoder().encode("{\"theme\":\"night\"}");
    const partMeta = await makeContentAsset(partMetaBytes, "json");

    mm.baseTemplates.sceneBase = sceneGz.descriptor;
    mm.baseTemplates.uiBase = {
      parts: [
        ["nodes", partNodes.descriptor.asset!, partNodesBytes.byteLength],
        ["meta", partMeta.descriptor.asset!, partMetaBytes.byteLength],
      ],
      size: partNodesBytes.byteLength + partMetaBytes.byteLength,
    } as unknown as PoolFileDescriptor;
    mm.stages = { extra_stage: stageBlob.descriptor };

    const chatStatusByLang = { ...mm.chatStatusTextsByLang };
    const tableCalls: string[] = [];
    const networkCalls: string[] = [];
    const blobBodies = new Map<string, Uint8Array>([
      [sceneGz.asset, sceneGz.wire],
      [stageBlob.asset, stageBlob.bytes],
      [partNodes.asset, partNodes.bytes],
      [partMeta.asset, partMeta.bytes],
      [m4a.asset, m4a.bytes],
      [png.asset, png.bytes],
      ...fontAssets.entries(),
    ]);

    const baseFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith(`${releaseRoot}/`)) tableCalls.push(url);
      if (url.includes("?") || url.includes("/api/")) throw new Error(`backend envelope must never be fetched: ${url}`);
      if (url.endsWith("-Video.json")) return new Response("not found", { status: 404 });
      const rel = url.startsWith(STORY_POOL_CDN) ? url.slice(STORY_POOL_CDN.length) : "";
      if (rel && blobBodies.has(rel)) {
        return new Response(blobBodies.get(rel)!.slice(), { status: 200 });
      }
      networkCalls.push(url);
      if (url.endsWith("-Episode.json")) return Response.json({ _allData: sampleTables().episode });
      if (url.endsWith("-Text.json")) return Response.json({ _allData: sampleTables().text });
      if (url.endsWith("-SoundCueSheet.json")) return Response.json({ _allData: sampleTables().soundCueSheet });
      if (url.endsWith("-Sound.json")) return Response.json({ _allData: sampleTables().sound });
      return new Response("unhandled " + url, { status: 404 });
    }) as typeof fetch;

    const playerFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      networkCalls.push(url);
      if (url.endsWith("/models/model_a.json")) {
        return Response.json({ format: 3, id: "model_a", files: {} });
      }
      const rel = url.startsWith(STORY_POOL_CDN) ? url.slice(STORY_POOL_CDN.length) : "";
      if (rel && blobBodies.has(rel)) return new Response(blobBodies.get(rel)!.slice(), { status: 200 });
      return new Response("asset-bytes", { status: 200 });
    }) as typeof fetch;

    const session = await resolveDirectAssemblyStorySource({
      advId,
      server: "tw",
      mediaMap: mm,
      assetBase: STORY_POOL_CDN,
      releaseRoot,
      advFieldMap: DEFAULT_ADV_FIELD_MAP,
      baseFetch,
      playerFetch,
      useWorker: false,
    });
    expect(session.src).toBe(`${STORY_POOL_CDN}stories/${advId}.json`);
    expect(tableCalls).toHaveLength(5);
    expect(tableCalls.every((url) => url.startsWith(`${releaseRoot}/zh-Hant/Adv/Episode/`))).toBe(true);

    const manifestStore = await loadStoryStore(session.src, { lang: "zh-Hant", fetch: session.fetch, manifest: { url: session.src, manifest: session.manifest } });
    expect(manifestStore.json("scene.json").marker).toBe("scene-from-gz");
    expect(manifestStore.json("scene.json").stages.extra_stage.stageName).toBe("extra_stage");
    expect(manifestStore.json("ui/ui.json").meta).toEqual({ theme: "night" });
    expect(manifestStore.json("ui/ui.json").chatStatusTexts).toEqual(chatStatusByLang["zh-Hant"]);
    expect(manifestStore.json("episode.json").commandCount).toBe(2);

    const someVirtualAsset = session.manifest.files["episode.json"] as { asset: string };
    const virtualAssetUrl = `${STORY_POOL_CDN}${someVirtualAsset.asset}`;
    expect(session.virtualAssets?.size).toBeGreaterThan(0);
    const beforeDisposePlayerCalls = networkCalls.filter((u) => u === virtualAssetUrl).length;
    await session.fetch(virtualAssetUrl);
    expect(networkCalls.filter((u) => u === virtualAssetUrl).length).toBe(beforeDisposePlayerCalls); // memory hit

    session.dispose();
    expect(session.virtualAssets?.size).toBe(0);
    // After dispose, virtual map no longer serves this asset in memory; delegation reaches playerFetch once.
    await session.fetch(virtualAssetUrl);
    expect(networkCalls.filter((u) => u === virtualAssetUrl).length).toBe(beforeDisposePlayerCalls + 1);

    // Reject spoofed non-pool assetBase directly, without any server round-trip.
    await expect(resolveDirectAssemblyStorySource({
      advId,
      server: "tw",
      mediaMap: mm,
      assetBase: "https://evil.example.test/pool/",
      releaseRoot,
      baseFetch,
      playerFetch,
      useWorker: false,
    })).rejects.toThrow();

    // A pool manifest under a different pool sibling path than storyPoolCdn is refused by the custom fetcher.
    await expect(session.fetch(`${POOL_CDN}other/assets/${"a".repeat(64)}.json`)).rejects.toThrow();
  });
});
