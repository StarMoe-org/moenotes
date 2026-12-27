import { describe, expect, test } from "bun:test";
import {
  formatStoryLoadingByteLabels,
  PACK_SERVED_HEADER,
  planInitialStoryBytes,
  StoryLoadProgress,
  type StoryLoadProgressUpdate,
} from "../src/lib/story/load-progress";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function makeStreamChunks() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  return {
    stream,
    push(bytes: number) { controller.enqueue(new Uint8Array(bytes).fill(1)); },
    close() { controller.close(); },
  };
}

describe("StoryLoadProgress unified pack + loose byte accounting", () => {
  test("never reports loaded === total while loose network fetches remain pending, then emits initializing", async () => {
    const events: StoryLoadProgressUpdate[] = [];
    const packUrl = "https://pool.test/story-pool/packs/a.pack";
    const looseUrl = "https://pool.test/story-pool/assets/loose.m4a";
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });
    const chunks = makeStreamChunks();

    // Simulate `storyPlayerFetch`: inner network body streamed, outer buffered Blob response tagged cache=miss.
    const innerNetwork = tracker.wrapNetworkFetch((async () => new Response(chunks.stream, {
      status: 200,
      headers: { "content-length": "400" },
    })) as typeof fetch);
    const playerFileFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = await innerNetwork(input, init);
      const buf = await r.arrayBuffer();
      return new Response(buf, { status: 200, headers: { "content-length": String(buf.byteLength), "x-moenotes-cache": "miss" } });
    }) as typeof fetch;
    const trackedFetch = tracker.wrapPlayerFetch(playerFileFetch);

    tracker.applyPlan({
      packs: new Map([[packUrl, 1000]]),
      loose: new Map([[looseUrl, 400]]),
      assetPackByUrl: new Map(),
    });
    tracker.updatePackProgress(packUrl, 500, 1000);
    tracker.markPlayerLoadStarted();

    const consuming = (async () => {
      const res = await trackedFetch(looseUrl);
      return res.arrayBuffer();
    })();

    chunks.push(150);
    await sleep(2);
    chunks.push(150);
    await sleep(2);
    tracker.updatePackProgress(packUrl, 1000, 1000); // pack finished; 100 loose bytes still pending
    await sleep(5);

    const loadingBeforeLast = events.filter((e) => e.phase === "loading");
    expect(loadingBeforeLast.length).toBeGreaterThan(0);
    for (const e of loadingBeforeLast) expect(e.loaded).toBeLessThan(e.total);
    const lastBeforeEnd = events.at(-1)!;
    expect(lastBeforeEnd.phase).toBe("loading");
    expect((lastBeforeEnd as { loaded: number }).loaded).toBeLessThan(1400);
    expect(events.some((e) => e.phase === "initializing")).toBe(false);

    chunks.push(100);
    chunks.close();
    await consuming;
    await sleep(10);

    const last = events.at(-1)!;
    expect(last).toEqual({ phase: "initializing", loaded: 1400, total: 1400 });
    for (let i = 1; i < loadingBeforeLast.length; i += 1) {
      const a = loadingBeforeLast[i - 1] as { loaded: number; total: number };
      const b = loadingBeforeLast[i] as { loaded: number; total: number };
      expect(b.loaded).toBeGreaterThanOrEqual(a.loaded);
      expect(b.total).toBeGreaterThanOrEqual(a.total);
    }

    const countAtReady = events.length;
    tracker.markPlayerReady();
    tracker.updatePackProgress(packUrl, 1000, 1000);
    expect(events.length).toBe(countAtReady);
    tracker.dispose();
  });

  test("pack-served slices and IDB hits do not double-count or reach 100% while an unpackaged loose file is open", async () => {
    const packUrl = "https://pool.test/pack.pack";
    const packedAssetUrl = "https://pool.test/assets/packed.json";
    const looseAssetUrl = "https://pool.test/assets/loose.png";
    const events: StoryLoadProgressUpdate[] = [];
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });
    const looseChunks = makeStreamChunks();

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === packedAssetUrl) {
        return new Response(new Uint8Array(800), {
          status: 200,
          headers: { "content-length": "800", [PACK_SERVED_HEADER]: packUrl },
        });
      }
      return new Response(looseChunks.stream, { status: 200, headers: { "content-length": "200" } });
    }) as typeof fetch;
    const trackedFetch = tracker.wrapPlayerFetch(mockFetch);

    tracker.applyPlan({
      packs: new Map([[packUrl, 1000]]),
      loose: new Map([[looseAssetUrl, 200]]),
      assetPackByUrl: new Map([[packedAssetUrl, packUrl]]),
    });
    tracker.markPlayerLoadStarted();

    const p1 = trackedFetch(packedAssetUrl).then((r) => r.arrayBuffer());
    await p1;
    const p2 = trackedFetch(looseAssetUrl).then((r) => r.arrayBuffer());
    looseChunks.push(50);
    await sleep(5);

    for (const e of events) {
      if (e.phase === "loading") {
        expect(e.total).toBe(1200); // packedAssetUrl (800 bytes) never added on top of the 1000-byte pack
        expect(e.loaded).toBeLessThan(e.total);
      }
    }
    expect(events.some((e) => e.phase === "initializing")).toBe(false);

    looseChunks.push(150);
    looseChunks.close();
    await p2;
    await sleep(10);
    expect(events.at(-1)).toEqual({ phase: "initializing", loaded: 1200, total: 1200 });
    tracker.dispose();
  });

  test("a late model-manifest / model-file fetch prevents premature initialization until its stream completes", async () => {
    const packUrl = "https://pool.test/p.pack";
    const lateModelUrl = "https://pool.test/assets/model-late.json";
    const events: StoryLoadProgressUpdate[] = [];
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });
    const chunks = makeStreamChunks();
    const trackedFetch = tracker.wrapPlayerFetch((async () => new Response(chunks.stream, {
      status: 200, headers: { "content-length": "60" },
    })) as typeof fetch);

    tracker.applyPlan({ packs: new Map([[packUrl, 100]]), loose: new Map(), assetPackByUrl: new Map() });
    tracker.updatePackProgress(packUrl, 100, 100);
    tracker.markPlayerLoadStarted();
    // Synchronously issue the late model request before the initializing timer can fire.
    const req = trackedFetch(lateModelUrl).then((r) => r.arrayBuffer());
    chunks.push(30);
    await sleep(10);
    expect(events.some((e) => e.phase === "initializing")).toBe(false);
    const loadings = events.filter((e) => e.phase === "loading") as Array<{ loaded: number; total: number }>;
    for (const e of loadings) expect(e.loaded).toBeLessThan(e.total);

    chunks.push(30);
    chunks.close();
    await req;
    await sleep(10);
    expect(events.at(-1)).toEqual({ phase: "initializing", loaded: 160, total: 160 });
    for (let i = 1; i < loadings.length; i += 1) {
      expect(loadings[i]!.loaded).toBeGreaterThanOrEqual(loadings[i - 1]!.loaded);
    }
    tracker.dispose();
  });

  test("cached pack and cached loose files settle via cache events and format labels never show N / N while incomplete", async () => {
    const packUrl = "https://pool.test/cached.pack";
    const looseUrl = "https://pool.test/cached-loose.m4a";
    const events: StoryLoadProgressUpdate[] = [];
    const tracker = new StoryLoadProgress({ onUpdate: (u) => events.push(u) });
    const trackedFetch = tracker.wrapPlayerFetch((async () => new Response(new Uint8Array(200), {
      status: 200, headers: { "content-length": "200", "x-moenotes-cache": "hit" },
    })) as typeof fetch);

    tracker.applyPlan({ packs: new Map([[packUrl, 500]]), loose: new Map([[looseUrl, 200]]), assetPackByUrl: new Map() });
    tracker.markPlayerLoadStarted();
    tracker.updatePackProgress(packUrl, 500, 500); // pack cache hit reports full expectedSize without network bytes
    await sleep(5);
    expect(events.some((e) => e.phase === "initializing")).toBe(false); // loose cache response not fetched yet

    await trackedFetch(looseUrl).then((r) => r.arrayBuffer());
    await sleep(10);
    expect(events.at(-1)).toEqual({ phase: "initializing", loaded: 700, total: 700 });
    tracker.dispose();

    for (const total of [180 * 1048576, 81.6 * 1048576, 5000]) {
      const [loadedLabel, totalLabel] = formatStoryLoadingByteLabels(total - 1, total);
      expect(loadedLabel).not.toBe(totalLabel);
      expect(formatStoryLoadingByteLabels(total, total)).toEqual([totalLabel, totalLabel]);
    }
  });

  test("planInitialStoryBytes partitions packs vs loose files without double-counting external or virtual assets", () => {
    const assetA = `assets/${"a".repeat(64)}.png`;
    const assetB = `assets/${"b".repeat(64)}.png`;
    const assetV = `assets/${"c".repeat(64)}.webm`;
    const virtualJ = `assets/${"d".repeat(64)}.json`;
    const manifest = {
      root: "../",
      files: {
        "a.png": { asset: assetA, size: 1000 },
        [virtualJ]: { asset: virtualJ, size: 50 },
        "v.webm": { asset: assetV, size: 9999 },
        "episode.json": { asset: virtualJ, size: 50 },
      },
      languages: { "zh-Hans": { files: { "b.png": { asset: assetB, size: 300, stored: 120 } } } },
      externalFiles: { "v.webm": `https://pool.test/${assetV}` },
      models: { m1: "models/m1.json" },
    };
    const packPath = `packs/${"1".repeat(64)}.pack`;
    const modelPackPath = `packs/${"2".repeat(64)}.pack`;
    const plan = planInitialStoryBytes({
      manifest,
      language: "zh-Hans",
      poolRoot: "https://pool.test/story-pool/",
      packItems: [
        { kind: "story", path: packPath, size: 4000, provides: [assetA, assetV] },
        { kind: "model", path: modelPackPath, size: 7000, modelId: "m1", provides: [`models/m1.json`] },
      ],
      isVirtualAsset: (rel) => rel === virtualJ,
    });
    expect([...plan.packs.entries()].sort()).toEqual([
      [`https://pool.test/story-pool/${packPath}`, 4000],
      [`https://pool.test/story-pool/${modelPackPath}`, 7000],
    ]);
    expect([...plan.loose.entries()]).toEqual([["https://pool.test/story-pool/" + assetB, 120]]);
  });
});
