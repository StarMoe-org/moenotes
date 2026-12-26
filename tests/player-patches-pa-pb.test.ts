import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { buildAssembledStoryBundle } from "../src/lib/story/assembly/build-manifest";
import { resolveDirectAssemblyStorySource } from "../src/lib/story/assembly/client";
import { STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO } from "../src/lib/story/player-client";
import { applyDirectExternalVideoProtocol } from "../src/lib/story/pool-direct";
// Direct relative imports exercise the real patched package files installed by Bun.
// @ts-expect-error internal JS module has no standalone declaration file
import { Audio, MISSING_CUE } from "../node_modules/ournotes-player/src/engine/audio.js";
// @ts-expect-error internal JS module has no standalone declaration file
import { AssetStore } from "../node_modules/ournotes-player/src/data/assets.js";
// @ts-expect-error internal JS module has no standalone declaration file
import { loadStoryStore } from "../node_modules/ournotes-player/src/story/assets.js";
// @ts-expect-error internal JS module has no standalone declaration file
import { browserSource } from "../node_modules/ournotes-player/src/story/features/video.js";

const originalDocument = (globalThis as Record<string, unknown>).document;
const savedAssetConfig = { poolCdn: assetConfig.poolCdn, storyPoolCdn: assetConfig.storyPoolCdn };

afterEach(() => {
  mock.restore();
  Object.assign(assetConfig, savedAssetConfig);
  if (originalDocument === undefined) delete (globalThis as Record<string, unknown>).document;
  else (globalThis as Record<string, unknown>).document = originalDocument;
});

function fakeGain() {
  return {
    gain: { value: 1, setValueAtTime() {} },
    connect(target: unknown) { return target; },
    disconnect() {},
  };
}

describe("M10 P-A player patch", () => {
  test("Audio.preload decodes with bounded 4-way concurrency, in-flight dedup, missing-cue silence and sync play", async () => {
    const cueSheet: Record<string, { file: string; sampleRate: number; channels: number; samples: number }> = {};
    const soundRows: Record<string, { _cueName: string; _soundCueSheetID: number; _category: number; _isRandomPitch: boolean }> = {};
    for (let i = 1; i <= 12; i++) {
      const cue = i === 12 ? "cue_missing" : `cue_${i}`;
      soundRows[String(i)] = { _cueName: cue, _soundCueSheetID: 1, _category: i % 3, _isRandomPitch: false };
      if (i !== 12) cueSheet[cue] = { file: `${i}.m4a`, sampleRate: 48000, channels: 1, samples: 480 };
    }

    const binaryByPath = new Map<string, Uint8Array>();
    for (let i = 1; i <= 11; i++) binaryByPath.set(`audio/sheet_a/${i}.m4a`, new Uint8Array([i]));

    let active = 0;
    let maxActive = 0;
    let decodeCalls = 0;
    const ctx = {
      sampleRate: 44100,
      currentTime: 0,
      state: "running",
      destination: {},
      createGain: () => fakeGain(),
      createBuffer: (channels: number, length: number, sampleRate: number) => ({
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => new Float32Array(length),
      }),
      createBufferSource: () => ({
        buffer: null as unknown,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        onended: null as null | (() => void),
        connect(target: unknown) { return target; },
        start() {},
        stop() {},
      }),
      decodeAudioData: async (bytes: ArrayBuffer) => {
        decodeCalls += 1;
        active += 1;
        maxActive = Math.max(maxActive, active);
        const tag = new Uint8Array(bytes)[0];
        await new Promise((resolve) => setTimeout(resolve, 10 + (tag % 4)));
        active -= 1;
        return {
          numberOfChannels: 1,
          length: 480,
          sampleRate: 44100,
          duration: 480 / 44100,
          tag,
          getChannelData: () => new Float32Array(480),
        };
      },
    };
    const assets = {
      json: (path: string) => {
        expect(path).toBe("audio/sheet_a/cues.json");
        return cueSheet;
      },
      arrayBuffer: (path: string) => {
        const u = binaryByPath.get(path);
        if (!u) throw new Error(`unexpected path ${path}`);
        return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
      },
    };
    const audio = new Audio((id: number | string) => {
      const r = soundRows[String(id)];
      return { sheet: "sheet_a", cue: r!._cueName, category: r!._category, row: r };
    }, { time: 0 }, { context: ctx, assets });
    const ids = [...Array.from({ length: 12 }, (_, i) => i + 1), 1, 2, 3, 12, 12];

    // Overlapping preload calls must also share per-key in-flight work.
    const first = audio.preload(ids);
    const second = audio.preload([1, 2, 5, 12]);
    await Promise.all([first, second]);

    expect(maxActive).toBeGreaterThan(1);
    expect(maxActive).toBeLessThanOrEqual(4);
    expect(active).toBe(0);
    expect(decodeCalls).toBe(11); // 11 real unique cues, missing cue is synthesized, duplicates coalesce
    expect(audio.buffers.size).toBe(12);

    for (let i = 1; i <= 12; i++) {
      const key = `sheet_a/${i === 12 ? "cue_missing" : `cue_${i}`}`;
      expect(audio.buffers.has(key)).toBe(true);
      const uniqueId = audio.play(i); // synchronous: must never throw "cue ... not preloaded"
      expect(typeof uniqueId).toBe("number");
      expect(audio.get(uniqueId)?.soundId).toBe(i);
    }
    const missing = audio.buffers.get("sheet_a/cue_missing");
    expect(missing.buf.length).toBe(1);
    expect(missing.buf.sampleRate).toBe(44100);
    expect(missing.meta).toEqual({ ...MISSING_CUE, sampleRate: 44100 });
    expect(audio._preloadInFlight.size).toBe(0);

    // cueOf still rejects _isRandomPitch rows before decoding.
    const badAudio = new Audio(() => ({ sheet: "sheet_a", cue: "rand", category: 1, row: { _isRandomPitch: true } }),
      { time: 0 }, { context: ctx, assets });
    await expect(badAudio.preload([1])).rejects.toThrow("random pitch");
  });

  test("AssetStore.arrayBuffer matches exact bytes while zeroing/detaching it leaves store.bytes isolated", () => {
    const store = new AssetStore({ bytes: { "voice/test.m4a": new Uint8Array([10, 20, 30, 40, 50]) } });
    const ab = store.arrayBuffer("voice/test.m4a");
    expect(ab).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(ab))).toEqual([10, 20, 30, 40, 50]);

    new Uint8Array(ab).fill(0);
    expect(Array.from(store.bytes("voice/test.m4a"))).toEqual([10, 20, 30, 40, 50]);

    const ab2 = store.arrayBuffer("voice/test.m4a");
    structuredClone(ab2, { transfer: [ab2] });
    expect(ab2.byteLength).toBe(0); // detached like decodeAudioData
    expect(Array.from(store.bytes("voice/test.m4a"))).toEqual([10, 20, 30, 40, 50]);

    const mutatedCopy = store.bytes("voice/test.m4a");
    mutatedCopy[0] = 99;
    expect(store.bytes("voice/test.m4a")[0]).toBe(10);
  });
});

describe("M10 P-B player patch: loadStoryStore + browserSource", () => {
  const shaPng = "a".repeat(64);
  const shaWebm = "b".repeat(64);
  const shaWebm2 = "c".repeat(64);
  const poolWebmUrl = `https://cdn.example.test/story-pool/assets/${shaWebm}.webm`;

  function makeStoryManifest(withExternal: boolean) {
    const storyText = JSON.stringify({ commands: [] });
    return {
      format: "ournotes.story-manifest/2",
      root: "../",
      advId: 10004,
      story: { playbackMode: 0 },
      language: "ja",
      models: {},
      requires: { commands: [], cubismCore: false, motionSync: false },
      files: {
        "story.json": { asset: `assets/${"d".repeat(64)}.json`, size: new TextEncoder().encode(storyText).byteLength },
        "image.png": { asset: `assets/${shaPng}.png`, size: 3 },
        "video/movie.webm": { asset: `assets/${shaWebm}.webm`, size: withExternal ? 50_000_000 : 4 },
      },
      languages: {
        ja: { files: {} },
      },
      ...(withExternal ? { externalFiles: { "video/movie.webm": poolWebmUrl, "video/ignored.webm": 123 } } : {}),
    };
  }

  test("loadStoryStore keeps externalFiles URLs out of RAM (0 upfront webm fetch) and attaches store.externalFiles", async () => {
    const manifest = makeStoryManifest(true);
    const manifestUrl = "https://site.example.test/stories/10004.json";
    const fetched: string[] = [];
    const fetchMock = (async (input: unknown) => {
      const url = String(input);
      fetched.push(url);
      if (url === manifestUrl) return Response.json(manifest);
      if (url.endsWith(`assets/${shaPng}.png`)) return new Response(new Uint8Array([1, 2, 3]));
      if (url.includes(`${"d".repeat(64)}.json`)) return new Response(JSON.stringify({ commands: [] }));
      throw new Error(`unexpected fetch (especially a .webm download!): ${url}`);
    }) as typeof fetch;

    const store = await loadStoryStore(manifestUrl, { fetch: fetchMock });
    expect(fetched.some((u) => u.includes(".webm"))).toBe(false);
    expect(fetched.some((u) => u.includes(`${shaPng}.png`))).toBe(true);
    expect(store.externalFiles).toEqual({ "video/movie.webm": poolWebmUrl });
    expect(store.has("video/movie.webm")).toBe(false);
    expect(Array.from(store.bytes("image.png"))).toEqual([1, 2, 3]);
    expect(store.json("story.json")).toEqual({ commands: [] });
  });

  test("loadStoryStore without externalFiles preloads inline webm into files as before", async () => {
    const manifest = makeStoryManifest(false);
    const manifestUrl = "https://site.example.test/stories/10004.json";
    const fetched: string[] = [];
    const fetchMock = (async (input: unknown) => {
      const url = String(input);
      fetched.push(url);
      if (url === manifestUrl) return Response.json(manifest);
      if (url.endsWith(`assets/${shaPng}.png`)) return new Response(new Uint8Array([1, 2, 3]));
      if (url.endsWith(`assets/${shaWebm}.webm`)) return new Response(new Uint8Array([9, 8, 7, 6]));
      if (url.includes(`${"d".repeat(64)}.json`)) return new Response(JSON.stringify({ commands: [] }));
      throw new Error(`unexpected fetch: ${url}`);
    }) as typeof fetch;

    const store = await loadStoryStore(manifestUrl, { fetch: fetchMock });
    expect(fetched.some((u) => u.endsWith(`assets/${shaWebm}.webm`))).toBe(true);
    expect(store.externalFiles).toBeUndefined();
    expect(Array.from(store.bytes("video/movie.webm"))).toEqual([9, 8, 7, 6]);
  });

  function runBrowserSourceCase(external: boolean) {
    const assignmentOrder: string[] = [];
    let createdBlobs = 0;
    const revoked: string[] = [];
    let removedSrc = false;

    const el: Record<string, any> = {
      playsInline: false,
      preload: "",
      muted: false,
      paused: true,
      readyState: 0,
      currentTime: 0,
      playbackRate: 1,
      error: null,
      _crossOrigin: undefined,
      _src: "",
      addEventListener() {},
      play() { return Promise.resolve(); },
      pause() {},
      load() {},
      removeAttribute(name: string) { if (name === "src") { removedSrc = true; this._src = ""; } },
    };
    Object.defineProperty(el, "crossOrigin", {
      get() { return this._crossOrigin; },
      set(v: string) { assignmentOrder.push(`crossOrigin=${v}`); this._crossOrigin = v; },
    });
    Object.defineProperty(el, "src", {
      get() { return this._src; },
      set(v: string) { assignmentOrder.push(`src=${v}`); this._src = v; },
    });

    (globalThis as Record<string, unknown>).document = { createElement: (tag: string) => (tag === "video" ? el : {}) };
    spyOn(URL, "createObjectURL").mockImplementation(() => {
      createdBlobs += 1;
      return "blob:mock-inline-video";
    });
    spyOn(URL, "revokeObjectURL").mockImplementation((u: string) => { revoked.push(String(u)); });

    const gl = {
      TEXTURE_2D: 1, RGBA8: 2, RGBA: 3, UNSIGNED_BYTE: 4,
      TEXTURE_MIN_FILTER: 5, TEXTURE_MAG_FILTER: 6, TEXTURE_WRAP_S: 7, TEXTURE_WRAP_T: 8,
      LINEAR: 9, CLAMP_TO_EDGE: 10, UNPACK_FLIP_Y_WEBGL: 11,
      createTexture: () => ({}), bindTexture() {}, texImage2D() {}, texParameteri() {},
      pixelStorei() {}, deleteTexture() {},
    };
    const bytesCalls: string[] = [];
    const assets: Record<string, any> = {
      bytes(file: string) { bytesCalls.push(file); return new Uint8Array([1, 2, 3]); },
    };
    if (external) assets.externalFiles = { "video/movie.webm": poolWebmUrl };

    const source = browserSource({ gl, assets, audio: null }, "video/movie.webm");
    const snapshot = { assignmentOrder: [...assignmentOrder], createdBlobs, crossOrigin: el._crossOrigin, src: el.src };
    source.release();
    return { snapshot, createdBlobs, revoked, removedSrc, bytesCalls };
  }

  test("browserSource sets crossOrigin='anonymous' BEFORE external src and release never revokes non-blob URL", () => {
    const r = runBrowserSourceCase(true);
    expect(r.snapshot.assignmentOrder).toEqual(["crossOrigin=anonymous", `src=${poolWebmUrl}`]);
    expect(r.snapshot.crossOrigin).toBe("anonymous");
    expect(r.snapshot.src).toBe(poolWebmUrl);
    expect(r.snapshot.createdBlobs).toBe(0);
    expect(r.createdBlobs).toBe(0);
    expect(r.revoked).toEqual([]);
    expect(r.bytesCalls).toEqual([]);
    expect(r.removedSrc).toBe(true);
  });

  test("legacy browserSource uses blob URL and release revokes it", () => {
    const r = runBrowserSourceCase(false);
    expect(r.snapshot.assignmentOrder).toEqual(["src=blob:mock-inline-video"]);
    expect(r.snapshot.crossOrigin).toBeUndefined();
    expect(r.snapshot.createdBlobs).toBe(1);
    expect(r.revoked).toEqual(["blob:mock-inline-video"]);
    expect(r.bytesCalls).toEqual(["video/movie.webm"]);
  });
});

describe("M10 direct external-video protocol matrix (no backend routes)", () => {
  const poolCdn = "https://pool-cdn.example.test/";
  const storyPoolCdn = `${poolCdn}story-pool/`;
  const shaWebmCommon = "e".repeat(64);
  const shaWebmLang = "f".repeat(64);
  const shaJson = "1".repeat(64);
  const shaUi = "2".repeat(64);
  const desc = (asset: string, size = 10) => ({ asset, size });
  const commonWebmAsset = `assets/${shaWebmCommon}.webm`;
  const langWebmAsset = `assets/${shaWebmLang}.webm`;

  test("compile-time flag is on and applyDirectExternalVideoProtocol only moves bare pool webm/mp4 under storyPoolCdn", () => {
    expect(STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO).toBe(true);
    Object.assign(assetConfig, { poolCdn, storyPoolCdn });
    const input = {
      files: {
        "video/a.webm": desc(commonWebmAsset),
        "video/movie.mp4": desc(`assets/${shaUi}.mp4`, 50),
        "video/gz.webm": desc(`assets/${shaWebmCommon}.webm.gz`, 5),
        "story.json": desc(`assets/${shaJson}.json`),
      },
      languages: { ja: { files: { "video/b.webm": desc(langWebmAsset) } } },
    };
    const inline = applyDirectExternalVideoProtocol(input, storyPoolCdn, false);
    expect("externalFiles" in inline).toBe(false);
    expect(Object.keys(inline.files as object)).toHaveLength(4);

    const external = applyDirectExternalVideoProtocol(input, storyPoolCdn, true);
    const files = external.files as Record<string, unknown>;
    expect(files["video/a.webm"]).toBeUndefined();
    expect(files["video/movie.mp4"]).toBeUndefined();
    expect(files["video/gz.webm"]).toBeDefined();
    expect(files["story.json"]).toBeDefined();
    expect((external.languages as any).ja.files["video/b.webm"]).toBeUndefined();
    expect(external.externalFiles).toEqual({
      "video/a.webm": new URL(commonWebmAsset, storyPoolCdn).href,
      "video/movie.mp4": new URL(`assets/${shaUi}.mp4`, storyPoolCdn).href,
      "video/b.webm": new URL(langWebmAsset, storyPoolCdn).href,
    });
    expect(input.files["video/a.webm"]).toBeDefined();
  });

  test("direct Stage 2 assembly produces inline or external video manifests without backend envelope requests", async () => {
    Object.assign(assetConfig, { poolCdn, storyPoolCdn });
    const mediaMap = {
      format: "moenotes.story-media-map/1",
      advId: 101,
      asset: "adv_101",
      playbackMode: 0,
      master: { _playbackMode: 0, _titleTextId: "t1" },
      resources: [],
      models: {},
      storyModels: {},
      audioIndex: {},
      media: {},
      stages: {},
      baseTemplates: {
        sceneBase: desc(`assets/${shaJson}.json`, 2),
        uiBase: desc(`assets/${shaUi}.json`, 2),
        fontsByLang: {},
      },
      commonMediaFiles: {
        "video/common.webm": desc(commonWebmAsset, 50_000_000),
        "textures/bg.png": desc(`assets/${shaJson}.png`, 4),
      },
      requires: { cubismCore: false, motionSync: false, baseCommands: [] },
      titlesByLang: { ja: "T101" },
      chatStatusTextsByLang: {},
      audio: false,
      audioFormat: null,
    } as never;
    const tableNames = ["Episode", "Text", "Sound", "SoundCueSheet", "Video"] as const;
    const scriptTableUrls = Object.fromEntries(
      tableNames.map((name) => [name, `https://tables.test/${name}.json`]),
    );
    const clientFetch = (async (input: unknown) => {
      const url = String(input);
      if (url.includes("/api/")) throw new Error(`backend must not be called: ${url}`);
      if (url.startsWith("https://tables.test/")) return Response.json([]);
      if (url === `${storyPoolCdn}assets/${shaJson}.json`) return Response.json({ stages: {} });
      if (url === `${storyPoolCdn}assets/${shaUi}.json`) return Response.json({ nodes: [] });
      throw new Error(`unexpected assembly fetch: ${url}`);
    }) as typeof fetch;

    const pv2Session = await resolveDirectAssemblyStorySource({
      advId: 101,
      server: "tw",
      mediaMap,
      assetBase: storyPoolCdn,
      releaseRoot: "https://release.example.test/unused-when-scriptTableUrls-set",
      scriptTableUrls: scriptTableUrls as never,
      baseFetch: clientFetch,
      playerFetch: clientFetch,
      useWorker: false,
      externalVideo: true,
    });
    expect(pv2Session.src).toBe(`${storyPoolCdn}stories/101.json`);
    expect(pv2Session.manifest.files["video/common.webm"]).toBeUndefined();
    expect(pv2Session.manifest.externalFiles).toEqual({
      "video/common.webm": new URL(commonWebmAsset, storyPoolCdn).href,
    });
    pv2Session.dispose();

    const pv1Session = await resolveDirectAssemblyStorySource({
      advId: 101,
      server: "tw",
      mediaMap,
      assetBase: storyPoolCdn,
      releaseRoot: "https://release.example.test/unused-when-scriptTableUrls-set",
      scriptTableUrls: scriptTableUrls as never,
      baseFetch: clientFetch,
      playerFetch: clientFetch,
      useWorker: false,
      externalVideo: false,
    });
    expect(pv1Session.manifest.files["video/common.webm"]).toBeDefined();
    expect("externalFiles" in pv1Session.manifest).toBe(false);
    pv1Session.dispose();

    // Pure builder also keeps malformed/non-bare webm descriptors inline when externalVideo=true.
    const pure = await buildAssembledStoryBundle({
      tables: { episode: [], text: [], sound: [], soundCueSheet: [], video: [] },
      mediaMap: { ...(mediaMap as object), commonMediaFiles: { "video/gz.webm": desc(`assets/${shaWebmCommon}.webm.gz`) } } as never,
      sceneBase: { stages: {} },
      uiBase: { nodes: [] },
      assetBase: storyPoolCdn,
      externalVideo: true,
    });
    expect(pure.manifest.files["video/gz.webm"]).toBeDefined();
  });
});
