import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { assetConfig } from "../src/config/assets";
import { fetchLive2DModels, getLive2DModelAssetBase } from "../src/lib/live2d/client";
import { findRequestedLive2DModel } from "../src/lib/live2d/models";

const savedConfig = {
  releaseRoot: assetConfig.releaseRoot,
  chartSite: assetConfig.chartSite,
  storySite: assetConfig.storySite,
  storySiteJp: assetConfig.storySiteJp,
};

afterEach(() => {
  Object.assign(assetConfig, savedConfig);
});

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

describe("Live2D viewer direct static CDN client", () => {
  test("proxy route files and helper route constants are retired", () => {
    const root = resolve(import.meta.dir, "..");
    expect(existsSync(`${root}/src/app/api/v1/live2d/index/route.ts`)).toBe(false);
    expect(existsSync(`${root}/src/app/api/v1/live2d/[server]/[source]/[...path]/route.ts`)).toBe(false);
  });

  test("fetchLive2DModels reads chartSite/models.json directly, filters blocked base ids + variants, and pins CDN manifestUrls", async () => {
    Object.assign(assetConfig, { releaseRoot: "https://cdn.example.test/moenotes-assets/current" });
    const chartRoot = `${assetConfig.chartSite}/`;
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const metadataFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input);
      seen.push({ url, ...(init ? { init } : {}) });
      if (url === `${assetConfig.chartSite}/models.json`) {
        return Response.json({
          format: "moenotes.live2d-models/1",
          models: [
            { id: "adv_live2d_anon_002_future_01", manifest: "models/adv_live2d_anon_002_future_01.json", group: "002_adv", character: 2 },
            { id: "adv_live2d_anon_002_future_01_glasses", group: "002_adv", character: 2 },
            { id: "adv_live2d_anon_002_casual_spring_01", manifest: "models/adv_live2d_anon_002_casual_spring_01.json", group: "002_adv", character: 2 },
            { id: "../evil", manifest: "models/evil.json" },
            { id: "adv_live2d_bad_manifest", manifest: "https://evil.example/model.json" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const controller = new AbortController();
    const models = await fetchLive2DModels(controller.signal, "tw", {
      metadataFetch,
      blockedModelIds: ["adv_live2d_anon_002_future_01"],
    });

    expect(models.map((model) => model.id)).toEqual(["adv_live2d_anon_002_casual_spring_01"]);
    expect(models[0]).toMatchObject({
      kind: "story",
      characterId: 2,
      manifestUrl: `${assetConfig.chartSite}/models/adv_live2d_anon_002_casual_spring_01.json`,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url.startsWith(chartRoot)).toBe(true);
    expect(seen[0]?.url.includes("/api/")).toBe(false);
    expect(seen[0]?.init?.credentials).toBe("omit");
    expect(seen[0]?.init?.redirect).toBe("error");
    expect(seen[0]?.init?.signal).toBe(controller.signal);
    expect(findRequestedLive2DModel(`?model=${models[0]!.id}`, models)?.id).toBe(models[0]!.id);
    expect(findRequestedLive2DModel("?model=adv_live2d_anon_002_future_01", models)).toBeNull();
  });

  test("Strict Mode double mount: mount 1 aborts its own request, mount 2 succeeds with zero shared aborted promise", async () => {
    Object.assign(assetConfig, { releaseRoot: "https://cdn.example.test/moenotes-assets/current" });
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input);
      calls.push(url);
      const signal = init?.signal;
      return new Promise<Response>((res, rej) => {
        if (signal?.aborted) return rej(signal.reason ?? new DOMException("Aborted", "AbortError"));
        const onAbort = () => {
          clearTimeout(timer);
          rej(signal?.reason ?? new DOMException("Aborted", "AbortError"));
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          res(Response.json({ models: [{ id: "live2d_tomori_001_live_01", group: "001_live", character: 1 }] }));
        }, 20);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }) as typeof fetch;

    const c1 = new AbortController();
    const p1 = fetchLive2DModels(c1.signal, "jp", { metadataFetch: fetcher });
    const settled1 = p1.catch((error: unknown) => error);
    c1.abort();
    expect((await settled1 as { name?: string }).name).toBe("AbortError");

    const models = await fetchLive2DModels(new AbortController().signal, "jp", { metadataFetch: fetcher });
    expect(models.map((m) => m.id)).toEqual(["live2d_tomori_001_live_01"]);
    expect(calls).toEqual([`${assetConfig.chartSite}/models.json`, `${assetConfig.chartSite}/models.json`]);
    expect(calls.every((url) => !url.includes("/api/"))).toBe(true);
  });

  test("without releaseRoot, storySite fallback supplies overlapping and story-only models directly from storySite", async () => {
    Object.assign(assetConfig, {
      releaseRoot: undefined,
      storySite: "https://legacy-story.example.test/moenotes",
      storySiteJp: "https://legacy-jp.example.test/moenotes/jp",
    });
    const requested: string[] = [];
    const metadataFetch = (async (input: RequestInfo | URL) => {
      const url = urlOf(input);
      requested.push(url);
      if (url === `${assetConfig.chartSite}/models.json`) {
        return Response.json({ models: [
          { id: "shared_model", group: "002_adv" },
          { id: "chart_only_model", group: "001_live" },
        ] });
      }
      if (url === "https://legacy-jp.example.test/moenotes/jp/models.json") {
        return Response.json({ models: [{ id: "shared_model", group: "002_adv" }, { id: "story_only_model", group: "001_adv" }] });
      }
      return new Response("unexpected", { status: 404 });
    }) as typeof fetch;

    const models = await fetchLive2DModels(new AbortController().signal, "jp", { metadataFetch });
    expect(models.map(({ id, manifestUrl }) => [id, manifestUrl])).toEqual([
      ["shared_model", "https://legacy-jp.example.test/moenotes/jp/models/shared_model.json"],
      ["chart_only_model", `${assetConfig.chartSite}/models/chart_only_model.json`],
      ["story_only_model", "https://legacy-jp.example.test/moenotes/jp/models/story_only_model.json"],
    ]);
    expect(requested.every((url) => url.startsWith("https://") && !url.includes("/api/"))).toBe(true);
  });

  test("getLive2DModelAssetBase resolves direct CDN root and rejects non-CDN, proxy, query and foreign URLs", () => {
    const chartRoot = `${assetConfig.chartSite}/`;
    const manifest = `${assetConfig.chartSite}/models/adv_live2d_anon_002_casual_spring_01.json`;
    expect(getLive2DModelAssetBase(manifest)).toBe(chartRoot);
    expect(getLive2DModelAssetBase(`${assetConfig.storySite}/models/m_1.json`, "https://moenotes.test/tools/live2d"))
      .toBe(`${assetConfig.storySite}/`);

    for (const bad of [
      "https://evil.example/chart-site/models/model_a.json",
      `https://moenotes.test/api/v1/live2d/jp/chart/models/model_a.json`,
      `${assetConfig.chartSite}/models/model_a.json?x=1`,
      `${assetConfig.chartSite}/models/model_a.json#hash`,
      `${assetConfig.chartSite}/assets/${"a".repeat(64)}.moc3`,
      "https://user:pass@" + assetConfig.chartSite.slice("https://".length) + "/models/model_a.json",
    ]) {
      expect(() => getLive2DModelAssetBase(bad, "https://moenotes.test/tools/live2d")).toThrow();
    }
  });

  test("AssetStore loads manifest and content-addressed assets directly from chart-site CDN base", async () => {
    const modelId = "adv_live2d_anon_002_casual_spring_01";
    const hash = "a".repeat(64);
    const manifestUrl = `${assetConfig.chartSite}/models/${modelId}.json`;
    const expectedAssetUrl = `${assetConfig.chartSite}/assets/${hash}.moc3`;
    const base = getLive2DModelAssetBase(manifestUrl);
    const calls: string[] = [];
    const { AssetStore } = await import("ournotes-player/live2d");
    const store = await AssetStore.fromManifest(manifestUrl, {
      base,
      fetch: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === manifestUrl) {
          return Response.json({
            format: 3,
            id: modelId,
            root: "../",
            files: { "model.moc3": { asset: `assets/${hash}.moc3`, size: 3 } },
          });
        }
        if (url === expectedAssetUrl) return new Response(new Uint8Array([1, 2, 3]));
        return new Response("not found", { status: 404 });
      },
    });

    expect(base).toBe(`${assetConfig.chartSite}/`);
    expect(calls).toEqual([manifestUrl, expectedAssetUrl]);
    expect(store.has("model.moc3")).toBe(true);
  });

  test("story manifests, model manifests and assets resolve directly on the static story CDN", async () => {
    const advId = 24680;
    const modelId = "adv_live2d_anon_002_casual_spring_01";
    const moc3Bytes = new Uint8Array([4, 5, 6]);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", moc3Bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
    const root = assetConfig.storySiteJp || assetConfig.storySite;
    const manifestUrl = `${root}/stories/${advId}.json`;
    const modelUrl = `${root}/models/${modelId}.json`;
    const assetUrl = `${root}/assets/${hash}.moc3`;
    const episodeBody = new TextEncoder().encode(JSON.stringify({ advId, master: { _playbackMode: 0 }, commands: [], text: {} }));
    const storyBody = new TextEncoder().encode(JSON.stringify({ advId, playbackMode: 0, episode: "episode.json", models: {}, audio: {} }));
    const digest = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
    const episodeHash = await digest(episodeBody);
    const storyHash = await digest(storyBody);
    const calls: string[] = [];
    const { loadStoryStore } = await import("ournotes-player/story");
    const store = await loadStoryStore(manifestUrl, {
      lang: "ja",
      fetch: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url === manifestUrl) {
          return Response.json({
            format: "ournotes.story-manifest/2",
            advId,
            language: "ja",
            root: "../",
            files: {
              "episode.json": { asset: `assets/${episodeHash}.json`, size: episodeBody.byteLength },
              "story.json": { asset: `assets/${storyHash}.json`, size: storyBody.byteLength },
            },
            languages: { ja: { files: {} } },
            models: { [modelId]: `models/${modelId}.json` },
            story: { advId, playbackMode: 0, titles: {} },
          });
        }
        if (url.endsWith(`assets/${episodeHash}.json`)) return new Response(episodeBody);
        if (url.endsWith(`assets/${storyHash}.json`)) return new Response(storyBody);
        if (url === modelUrl) {
          return Response.json({
            format: 3,
            id: modelId,
            files: { "model.moc3": { asset: `assets/${hash}.moc3`, size: 3 } },
          });
        }
        if (url === assetUrl) return new Response(moc3Bytes);
        return new Response("not found", { status: 404 });
      },
    });

    expect(calls).toEqual([manifestUrl, expect.stringMatching(/\.json$/), expect.stringMatching(/\.json$/), modelUrl, assetUrl]);
    expect(calls.some((url) => url.includes("/api/"))).toBe(false);
    expect(store.has(`live2d/${modelId}/model.moc3`)).toBe(true);
  });
});
