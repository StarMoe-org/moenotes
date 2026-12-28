import { describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { PLAYER_FILE_KINDS, classifyManifestFiles, createPlayerFileFetch, getPlayerFileKey, selectPlayerFilesToEvict, storyFileKind } from "../src/lib/cache/player-files";
import { CACHE_CATEGORIES, PLAYER_KIND_CATEGORIES, assetCacheCategory } from "../src/lib/cache/usage";
import { formatBytes } from "../src/lib/format/bytes";

const hash = "3d6ceea9bb8c57f985156d6334d83eb78a8a36a936d0136a3bcc8e966a1448cb";

describe("player file cache keys", () => {
  test("content-addressed files of the story site and the chart site are kept", () => {
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/${hash}.m4a`)).toBe(`${assetConfig.storySite}/assets/${hash}.m4a`);
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/${hash}.glsl.gz`)).toBe(`${assetConfig.storySite}/assets/${hash}.glsl.gz`);
    expect(getPlayerFileKey(`${assetConfig.chartSite}/assets/${hash}.moc3`)).toBe(`${assetConfig.chartSite}/assets/${hash}.moc3`);
  });

  test("release-gated Live2D proxy assets are cacheable, not their manifests or arbitrary paths", () => {
    const base = "https://bdon.moe";
    const asset = `/api/v1/live2d/tw/chart/models/adv_live2d_anon_002_casual_spring_01/assets/${hash}.moc3.gz`;
    expect(getPlayerFileKey(asset, base)).toBe(`${base}${asset}`);
    expect(getPlayerFileKey(`/api/v1/live2d/tw/chart/models/adv_live2d_anon_002_casual_spring_01.json`, base)).toBeNull();
    expect(getPlayerFileKey(`/api/v1/live2d/tw/chart/models/adv_live2d_anon_002_casual_spring_01/assets/sub/${hash}.moc3`, base)).toBeNull();
    expect(getPlayerFileKey(`/api/v1/live2d/jp/story/models/adv_live2d_anon_002_casual_spring_01/assets/${hash}.moc3?v=1`, base)).toBeNull();
  });

  test("only verified player archives are cached under configured site roots", async () => {
    const body = "MNPK0001".repeat(12);
    const digest = new Bun.CryptoHasher("sha256").update(body).digest("hex");
    const path = `packs/${digest}.pack`;
    const url = `${assetConfig.chartSite}/${path}`;
    expect(getPlayerFileKey(url)).toBe(url);
    expect(getPlayerFileKey(`${assetConfig.chartSite}/packs/nested/${path}`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.chartSite}/packs.json`)).toBeNull();
    expect(getPlayerFileKey(`https://other.invalid/${path}`)).toBeNull();
    let requests = 0;
    const network = (async () => new Response(++requests === 1 ? "corrupt" : body)) as typeof fetch;
    const fetchFile = createPlayerFileFetch("live2d", { network });
    expect(await (await fetchFile(url)).text()).toBe("corrupt");
    expect(await (await fetchFile(url)).text()).toBe(body);
    expect((await fetchFile(url)).headers.get("x-moenotes-cache")).toBe("hit");
    expect(requests).toBe(2);
  });

  test("the key leaves out the hash", () => {
    expect(getPlayerFileKey(`${assetConfig.chartSite}/assets/${hash}.png#frame`)).toBe(`${assetConfig.chartSite}/assets/${hash}.png`);
  });

  test("a configured storyPoolCdn makes pool content-addressed assets cacheable", () => {
    const previous = assetConfig.storyPoolCdn;
    try {
      Object.assign(assetConfig, { storyPoolCdn: "https://cdn-pool.example.test/pool/story-pool/" });
      expect(getPlayerFileKey(`https://cdn-pool.example.test/pool/story-pool/assets/${hash}.m4a`))
        .toBe(`https://cdn-pool.example.test/pool/story-pool/assets/${hash}.m4a`);
      expect(getPlayerFileKey(`https://cdn-pool.example.test/pool/story-pool/assets/${hash}.json.gz`))
        .toBe(`https://cdn-pool.example.test/pool/story-pool/assets/${hash}.json.gz`);
      expect(getPlayerFileKey(`https://cdn-pool.example.test/pool/story-pool/models/m.json`)).toBeNull();
      const modelManifest = { format: 3, id: "m", files: { "m.moc3": { asset: `assets/${hash}.moc3.gz`, size: 2, stored: 1 } } };
      expect([...classifyManifestFiles(`https://cdn-pool.example.test/pool/story-pool/models/m.json`, modelManifest)])
        .toEqual([[`https://cdn-pool.example.test/pool/story-pool/assets/${hash}.moc3.gz`, "live2d"]]);
    } finally {
      Object.assign(assetConfig, { storyPoolCdn: previous });
    }
  });

  test("manifests, indexes and other hosts pass through", () => {
    expect(getPlayerFileKey(`${assetConfig.storySite}/stories.json`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.storySite}/stories/10000.json`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.chartSite}/models/adv_live2d_anon_002_casual_spring_01.json`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.chartSite}/charts/1_expert.json`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.api}/assets/${hash}.png`)).toBeNull();
  });

  test("names that are not a sha256, and queries, pass through", () => {
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/${hash.slice(1)}.m4a`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/${hash.toUpperCase()}.m4a`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/${hash}`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/sub/${hash}.m4a`)).toBeNull();
    expect(getPlayerFileKey(`${assetConfig.storySite}/assets/${hash}.m4a?v=2`)).toBeNull();
    expect(getPlayerFileKey("not a url")).toBeNull();
  });
});

describe("player file kinds", () => {
  // A content-addressed name ending in `id` (hex digits): assets/<sha256>.<ext>.
  const file = (name: string) => {
    const [id = "", ...ext] = name.split(".");
    return `assets/${hash.slice(0, 64 - id.length)}${id}.${ext.join(".")}`;
  };
  const key = (site: string, name: string) => `${site}/${file(name)}`;

  test("a story file's kind goes by its path", () => {
    expect(storyFileKind("audio/adv_voice_mygo_001_1_01/adv_voice_mygo_001_1_01_001.m4a")).toBe("voice");
    expect(storyFileKind("audio/VoiceSystem_13/BandTop_Ritsu_Autumn_01.m4a")).toBe("voice");
    expect(storyFileKind("audio/spot_03_01_02/spot_03_01_02_arale_01_tap.m4a")).toBe("voice");
    expect(storyFileKind("audio/sound_bgm_adv_liminal/sound_bgm_adv_liminal.m4a")).toBe("sound");
    expect(storyFileKind("audio/sound_se_adv_walk/cues.json")).toBe("sound");
    expect(storyFileKind("textures/adv_bkg_stage_000021-d29d7375.png")).toBe("background");
    expect(storyFileKind("textures/adv_still_anime_000001-4f378e15.png")).toBe("background");
    expect(storyFileKind("host/spot/room.glb")).toBe("background");
    expect(storyFileKind("live2d/adv_live2d_anon_002_casual_spring_01/model.json")).toBe("live2d");
    expect(storyFileKind("textures/Thin01-da21b8b2.png")).toBe("story");
    expect(storyFileKind("host/ui/ui.json")).toBe("story");
    expect(storyFileKind("shaders/Adv_AlphaBlend.json")).toBe("story");
    expect(storyFileKind("episode.json")).toBe("story");
  });

  test("a story manifest names the kinds of its files, every language's included", () => {
    const manifest = {
      format: "ournotes.story-manifest/2",
      root: "../",
      files: {
        "audio/adv_voice_x/adv_voice_x_001.m4a": { asset: file("0a.m4a"), size: 1 },
        "textures/adv_bkg_room-00.png": { asset: file("0b.png"), size: 1 },
        "ui/ui.json": { parts: [["key", file("0c.json.gz"), 1, 1], ["nodes", file("0d.json.gz"), 1, 1]], size: 2 },
      },
      languages: { ja: { files: { "ui/fonts/font.png": { asset: file("0e.png"), size: 1 } } } },
    };
    const kinds = classifyManifestFiles(`${assetConfig.storySite}/stories/10000.json`, manifest);
    expect([...kinds]).toEqual([
      [key(assetConfig.storySite, "0a.m4a"), "voice"],
      [key(assetConfig.storySite, "0b.png"), "background"],
      [key(assetConfig.storySite, "0c.json.gz"), "story"],
      [key(assetConfig.storySite, "0d.json.gz"), "story"],
      [key(assetConfig.storySite, "0e.png"), "story"],
    ]);
  });

  test("a model manifest's files are Live2D, on either site", () => {
    const manifest = { format: 3, id: "m", files: { "m.moc3": { asset: file("0f.moc3.gz"), size: 2, stored: 1 } } };
    expect([...classifyManifestFiles(`${assetConfig.storySite}/models/m.json`, manifest)]).toEqual([[key(assetConfig.storySite, "0f.moc3.gz"), "live2d"]]);
    expect([...classifyManifestFiles(`${assetConfig.chartSite}/models/m.json`, manifest)]).toEqual([[key(assetConfig.chartSite, "0f.moc3.gz"), "live2d"]]);
  });

  test("charts, indexes and assets of other hosts name no kind", () => {
    const chart = { files: { "music/song.m4a": { asset: file("1a.m4a"), size: 1 } } };
    expect(classifyManifestFiles(`${assetConfig.chartSite}/charts/1_expert.json`, chart).size).toBe(0);
    expect(classifyManifestFiles(`${assetConfig.storySite}/stories.json`, { stories: [] }).size).toBe(0);
    const elsewhere = { format: "ournotes.story-manifest/2", root: "https://example.com/", files: { "episode.json": { asset: file("1b.json"), size: 1 } } };
    expect(classifyManifestFiles(`${assetConfig.storySite}/stories/1.json`, elsewhere).size).toBe(0);
  });
});

describe("cache categories", () => {
  test("the release asset cache counts by content type", () => {
    expect(assetCacheCategory("image/webp")).toBe("images");
    expect(assetCacheCategory("audio/mpeg")).toBe("audio");
    expect(assetCacheCategory("application/json")).toBe("data");
  });

  test("a story's backgrounds count as images, its voices and sounds as audio, the rest as data", () => {
    expect(PLAYER_KIND_CATEGORIES).toEqual({ live2d: "live2d", background: "images", voice: "audio", sound: "audio", chart: "chart", story: "data" });
    for (const kind of PLAYER_FILE_KINDS) expect(CACHE_CATEGORIES).toContain(PLAYER_KIND_CATEGORIES[kind]);
  });

  test("every category has a color token, a label and a hint in the core locales", async () => {
    // One value per theme: light in :root, dark under html[data-theme="dark"].
    const css = await Bun.file("src/styles/tokens.css").text();
    for (const category of CACHE_CATEGORIES) expect(css.match(new RegExp(`--mn-cache-${category}:`, "g"))?.length).toBe(2);
    const { enUS } = await import("../src/i18n/messages/en-US");
    for (const category of CACHE_CATEGORIES) {
      expect(enUS.settings.data.categories[category]).toBeTruthy();
      expect(enUS.settings.data.categoryHints[category]).toBeTruthy();
    }
  });
});

describe("player file eviction", () => {
  const file = (key: string, size: number, lastAccessedAt: number) => ({ key, size, lastAccessedAt });

  test("nothing goes while the store is within budget", () => {
    expect(selectPlayerFilesToEvict([file("a", 40, 1), file("b", 60, 2)], 100)).toEqual([]);
  });

  test("the least recently used go first, down to the target share of the budget", () => {
    const files = [file("new", 50, 30), file("old", 50, 10), file("mid", 50, 20)];
    expect(selectPlayerFilesToEvict(files, 100, 0.9)).toEqual(["old", "mid"]);
    expect(selectPlayerFilesToEvict(files, 120, 0.9)).toEqual(["old"]);
  });

  test("an empty store evicts nothing", () => {
    expect(selectPlayerFilesToEvict([], 0)).toEqual([]);
  });
});

describe("byte counts", () => {
  test("each unit", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(38 * 1024 + 100)).toBe("38 KB");
    expect(formatBytes(15.3 * 1024 ** 2)).toBe("15.3 MB");
    expect(formatBytes(2 * 1024 ** 3)).toBe("2 GB");
    expect(formatBytes(1.25 * 1024 ** 3)).toBe("1.25 GB");
  });
});

describe("player file fetch", () => {
  const url = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const body = (text: string) => new Response(new TextEncoder().encode(text), { status: 200, headers: { "content-type": "application/json" } });

  test("a failed read of a kept file is tried once more past the CDN cache", async () => {
    // The kept-file path only runs where the browser has IndexedDB; without a store, every read falls back to it.
    const scope = globalThis as { window?: unknown };
    const original = scope.window;
    scope.window = { indexedDB: {}, location: { href: "https://bdon.moe/" } };
    try {
      const urls: string[] = [];
      const network = (async (input: RequestInfo | URL) => {
        urls.push(url(input));
        if (urls.length === 1) throw new TypeError("Failed to fetch");
        return body("file");
      }) as typeof globalThis.fetch;
      const response = await createPlayerFileFetch("chart", { network })(`${assetConfig.chartSite}/assets/${hash}.json`);
      expect(await response.text()).toBe("file");
      expect(urls).toHaveLength(2);
      expect(urls[1]).toStartWith(`${assetConfig.chartSite}/assets/${hash}.json?`);
      expect(urls[1]).toContain("_read=");
    } finally {
      scope.window = original;
    }
  });

  test("a body the edge cut short is read again, and a second failure reaches the player", async () => {
    const scope = globalThis as { window?: unknown };
    const original = scope.window;
    scope.window = { indexedDB: {}, location: { href: "https://bdon.moe/" } };
    try {
      // A body the edge cut short rejects when it is read, not when the response arrives.
      const cut = () => ({ status: 200, type: "cors", headers: new Headers(), arrayBuffer: async () => { throw new TypeError("Failed to fetch"); } }) as unknown as Response;
      const attempts: string[] = [];
      const failing = (async (input: RequestInfo | URL) => { attempts.push(url(input)); return cut(); }) as typeof globalThis.fetch;
      await expect(createPlayerFileFetch("chart", { network: failing })(`${assetConfig.chartSite}/assets/${hash}.json`)).rejects.toThrow("Failed to fetch");
      expect(attempts).toHaveLength(2);
    } finally {
      scope.window = original;
    }
  });

  test("a manifest is read again too, and its query keeps the plain address", async () => {
    const urls: string[] = [];
    const network = (async (input: RequestInfo | URL) => {
      urls.push(url(input));
      if (urls.length === 1) throw new TypeError("Failed to fetch");
      return body(JSON.stringify({ files: {} }));
    }) as typeof globalThis.fetch;
    const response = await createPlayerFileFetch("chart", { network })(`${assetConfig.chartSite}/charts/1_expert.json`);
    expect(await response.json()).toEqual({ files: {} });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain("_read=");
  });

  test("a 5xx answer is tried again, a 4xx is the file's own answer", async () => {
    // The edge's own failures may pass at the origin; a missing file stays missing.
    const scope = globalThis as { window?: unknown };
    const original = scope.window;
    scope.window = { indexedDB: {}, location: { href: "https://bdon.moe/" } };
    try {
      const served = async (status: number) => {
        const urls: string[] = [];
        const network = (async (input: RequestInfo | URL) => {
          urls.push(url(input));
          return urls.length === 1 ? new Response("unavailable", { status }) : body("file");
        }) as typeof globalThis.fetch;
        const response = await createPlayerFileFetch("chart", { network })(`${assetConfig.chartSite}/assets/${hash}.json`);
        return { urls, status: response.status, text: await response.text() };
      };
      expect(await served(502)).toMatchObject({ text: "file" });
      expect((await served(502)).urls).toHaveLength(2);
      expect((await served(404)).urls).toHaveLength(1);
      expect((await served(404)).status).toBe(404);
    } finally {
      scope.window = original;
    }
  });

  test("a manifest whose body the edge cut short is read once more past the cache", async () => {
    // The player reads a manifest itself, so the wrapper has to notice the cut body before handing it on.
    const cut = () => ({ ok: true, status: 200, type: "cors", headers: new Headers(),
      text: async () => { throw new TypeError("Failed to fetch"); } }) as unknown as Response;
    const urls: string[] = [];
    const network = (async (input: RequestInfo | URL) => {
      urls.push(url(input));
      return urls.length === 1 ? cut() : body(JSON.stringify({ files: {} }));
    }) as typeof globalThis.fetch;
    const response = await createPlayerFileFetch("chart", { network })(`${assetConfig.chartSite}/charts/1_expert.json`);
    expect(await response.json()).toEqual({ files: {} });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain("_read=");
  });

  test("a Request's own signal stops the second attempt", async () => {
    const scope = globalThis as { window?: unknown };
    const original = scope.window;
    scope.window = { indexedDB: {}, location: { href: "https://bdon.moe/" } };
    try {
      const controller = new AbortController(), urls: string[] = [];
      const network = (async (input: RequestInfo | URL) => {
        urls.push(url(input));
        controller.abort();
        throw new TypeError("Failed to fetch");
      }) as typeof globalThis.fetch;
      const request = new Request(`${assetConfig.chartSite}/assets/${hash}.json`, { signal: controller.signal });
      await expect(createPlayerFileFetch("chart", { network })(request)).rejects.toThrow("Failed to fetch");
      expect(urls).toHaveLength(1);
    } finally {
      scope.window = original;
    }
  });

  test("a request with a method or body that cannot be replayed is not tried again", async () => {
    const urls: string[] = [];
    const network = (async (input: RequestInfo | URL) => {
      urls.push(url(input));
      return new Response("unavailable", { status: 503 });
    }) as typeof globalThis.fetch;
    const response = await createPlayerFileFetch("chart", { network })(`${assetConfig.chartSite}/charts/1_expert.json`,
      { method: "POST", body: "chart" });
    expect(response.status).toBe(503);
    expect(urls).toHaveLength(1);
  });

  test("an abort during the manifest retry reaches the caller", async () => {
    // The first read's body was cut short; the retry is aborted, which must cancel the read rather than hand the
    // broken response back to the player.
    const controller = new AbortController(), urls: string[] = [];
    const cut = () => ({ ok: true, status: 200, type: "cors", headers: new Headers(),
      text: async () => { throw new TypeError("Failed to fetch"); } }) as unknown as Response;
    const network = (async (input: RequestInfo | URL) => {
      urls.push(url(input));
      if (urls.length === 1) return cut();
      controller.abort();
      throw new DOMException("The operation was aborted.", "AbortError");
    }) as typeof globalThis.fetch;
    const request = new Request(`${assetConfig.chartSite}/charts/1_expert.json`, { signal: controller.signal });
    await expect(createPlayerFileFetch("chart", { network })(request)).rejects.toBeInstanceOf(DOMException);
    expect(urls).toHaveLength(2);
  });
});
