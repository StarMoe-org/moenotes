import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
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

afterEach(() => {
  mock.restore();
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
      if (i !== 12) cueSheet[cue] = { file: `assets/file_${i}.m4a`, sampleRate: 48000, channels: 1, samples: 480 };
    }

    const binaryByPath = new Map<string, Uint8Array>();
    for (let i = 1; i <= 11; i++) binaryByPath.set(`assets/file_${i}.m4a`, new Uint8Array([i]));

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
      json: () => cueSheet,
      arrayBuffer: (path: string) => {
        const u = binaryByPath.get(path);
        if (!u) throw new Error(`unexpected path ${path}`);
        return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
      },
    };
    const audio = new Audio((id: number | string) => {
      const r = soundRows[String(id)];
      return { sheet: "sheet_a", cue: r!._cueName, category: r!._category, meta: cueSheet[r!._cueName], row: r };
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
      expect(typeof audio.get(uniqueId)?.soundId).toBe("number");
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
  const poolWebmUrl = "https://cdn.example.test/story-pool/assets/ext.webm";
  const poolWebmAsset = "b".repeat(64);

  async function makeManifest(withExternal: boolean) {
    const enc = new TextEncoder();
    const sha = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (c) => c.toString(16).padStart(2, "0")).join("");
    const episodeBytes = enc.encode(JSON.stringify({ advId: 10004, master: { _playbackMode: 0 }, commands: [], text: {} }));
    const storyBytes = enc.encode(JSON.stringify({ advId: 10004, playbackMode: 0, episode: "episode.json", scene: null, ui: null, models: {}, audio: {} }));
    const pngBytes = new Uint8Array([1, 2, 3]);
    const webmBytes = new Uint8Array([9, 8, 7, 6]);
    const [epSha, stSha, pngSha, webmSha] = await Promise.all([episodeBytes, storyBytes, pngBytes, webmBytes].map(sha));
    const poolWebmUrl = `https://cdn.example.test/story-pool/assets/${webmSha}.webm`;
    return {
      manifest: {
        format: "ournotes.story-manifest/2",
        root: "../",
        advId: 10004,
        story: { advId: 10004, playbackMode: 0, titles: {} },
        language: "ja",
        models: {},
        requires: { commands: [], cubismCore: false, motionSync: false },
        files: {
          "episode.json": { asset: `assets/${epSha}.json`, size: episodeBytes.byteLength },
          "story.json": { asset: `assets/${stSha}.json`, size: storyBytes.byteLength },
          "image.png": { asset: `assets/${pngSha}.png`, size: pngBytes.byteLength },
          "video/movie.webm": { asset: `assets/${webmSha}.webm`, size: webmBytes.byteLength },
        },
        languages: { ja: { files: {} } },
        ...(withExternal ? { externalFiles: { "video/movie.webm": poolWebmUrl } } : {}),
      },
      bodies: new Map<string, Uint8Array>([
        [`assets/${epSha}.json`, episodeBytes],
        [`assets/${stSha}.json`, storyBytes],
        [`assets/${pngSha}.png`, pngBytes],
        [`assets/${webmSha}.webm`, webmBytes],
      ]),
      pngSha,
      poolWebmUrl,
    };
  }

  test("loadStoryStore keeps externalFiles URLs out of RAM (0 upfront webm fetch) and attaches store.externalFiles", async () => {
    const { manifest, bodies, pngSha, poolWebmUrl } = await makeManifest(true);
    const manifestUrl = "https://cdn.example.test/story-pool/stories/10004.json";
    const fetched: string[] = [];
    const fetchMock = (async (input: unknown) => {
      const url = String(input);
      fetched.push(url);
      if (url === manifestUrl) return Response.json(manifest);
      for (const [rel, bytes] of bodies) if (url.endsWith(rel)) return new Response(bytes.slice());
      throw new Error(`unexpected fetch (especially a .webm download!): ${url}`);
    }) as typeof fetch;

    const store = await loadStoryStore(manifestUrl, { fetch: fetchMock });
    expect(fetched.some((u) => u.includes(".webm"))).toBe(false);
    expect(fetched.some((u) => u.includes(`${pngSha}.png`))).toBe(true);
    expect(store.externalFiles).toEqual({ "video/movie.webm": poolWebmUrl });
    expect(store.has("video/movie.webm")).toBe(false);
    expect(Array.from(store.bytes("image.png"))).toEqual([1, 2, 3]);
    expect(store.json("story.json").advId).toBe(10004);
  });

  test("loadStoryStore without externalFiles preloads inline webm into files", async () => {
    const { manifest, bodies } = await makeManifest(false);
    const manifestUrl = "https://cdn.example.test/story-pool/stories/10004.json";
    const fetched: string[] = [];
    const fetchMock = (async (input: unknown) => {
      const url = String(input);
      fetched.push(url);
      if (url === manifestUrl) return Response.json(manifest);
      for (const [rel, bytes] of bodies) if (url.endsWith(rel)) return new Response(bytes.slice());
      throw new Error(`unexpected fetch: ${url}`);
    }) as typeof fetch;

    const store = await loadStoryStore(manifestUrl, { fetch: fetchMock });
    expect(fetched.some((u) => u.endsWith(".webm"))).toBe(true);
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
