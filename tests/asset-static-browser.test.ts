import { expect, test } from "bun:test";
import { createStaticBrowser } from "../src/lib/assets/browser-client";
import { getAssetBrowserPreview } from "../src/lib/assets/preview";
import type { BundleBrowsePage } from "../src/types/asset-browser";

const root = `https://cdn.example.test/moenotes-assets/versions/${"d".repeat(64)}/versions/${"a".repeat(64)}`;
const source = { region: "jp", locale: "ja", language: "ja-jp", resource_version: "2026-1", snapshot: "jp:ja:1", path: "browser/ja-jp.json" };
const file = { name: "out #1.webp", path: "jp/ja/Art/Icon/out #1.webp", bytes: 8, sha256: "a".repeat(64), media_type: "image/webp" };
const entry = { key: "Art/Icon", type: "texture", dependencies: ["d/1", "d2"], files: [file] };
const signal = new AbortController().signal;

async function mockIndex(sources: unknown[], entries: unknown[], run: (requests: string[]) => Promise<void>) {
  const requests: string[] = [];
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      requests.push(url);
      expect(init.credentials).toBe("omit");
      expect(init.redirect).toBe("error");
      if (url === `${root}/browser/index.json`) return Response.json({ format: "moenotes.browser/1", sources });
      if (url === `${root}/browser/ja-jp.json`) return Response.json({ entries });
      throw new Error(`Unexpected request: ${url}`);
    }) as typeof fetch;
    await run(requests);
  } finally {
    globalThis.fetch = original;
  }
}

test("static browser reads one native source, lists its folders, previews exported files and reverses dependency IDs", async () => {
  const sources = [source, { ...source, region: "tw", locale: "zh-Hant", language: "zh-tw", snapshot: "tw:zh-Hant:1", path: "browser/zh-tw.json" },
    { ...source, region: "tw", locale: "zh-Hans", language: "zh-cn", snapshot: "tw:zh-Hans:1", path: "browser/zh-cn.json" }];
  const entries = [entry, { ...entry, key: "Audio/Cue", dependencies: ["d/1"], files: [
    { ...file, name: "music.m4a", path: "jp/ja/Cri/Sound/test/music.m4a", media_type: "audio/mp4" },
    { ...file, name: "voice.m4a", path: "jp/ja/Cri/Sound/test/voice.m4a", media_type: "audio/mp4" },
  ] }];
  await mockIndex(sources, entries, async (requests) => {
    const read = createStaticBrowser(root);
    const get = (path: string) => read(`${root}/${path}`, signal);
    const browse = (params = "") => get(`browse?snapshot=jp:ja:1&${params}`) as Promise<BundleBrowsePage>;
    expect(await get("regions")).toEqual([{ id: "jp", locales: ["ja"], default_locale: "ja" },
      { id: "tw", locales: ["zh-Hant", "zh-Hans"], default_locale: "zh-Hans" }]);
    expect(requests).toHaveLength(1);
    expect(await get("catalogs?region=jp&locale=ja")).toMatchObject([{ snapshot: source.snapshot, version: "2026-1", assets: 3, bundles: 2, declared_bytes: 24 }]);
    expect((await browse("limit=0")).folders).toEqual([{ name: "Art", path: "Art" }, { name: "Audio", path: "Audio" }]);
    expect((await browse("directory=Art")).folders).toEqual([{ name: "Icon", path: "Art/Icon" }]);
    const images = await browse("directory=Art%2FIcon");
    expect(images.total).toBe(1);
    expect(images.files[0]?.published?.dependencies).toEqual(["d/1", "d2"]);
    expect(getAssetBrowserPreview(images.files[0]!, "zh-CN", "tw")).toEqual({ type: "image", url: `${root}/jp/ja/Art/Icon/out%20%231.webp` });
    const audio = await browse("query=cue&limit=1&descending=true");
    expect(audio.total).toBe(2);
    expect(audio.files[0]?.path).toBe("Audio/Cue/voice.m4a");
    expect(getAssetBrowserPreview(audio.files[0]!, "ko-KR")?.type).toBe("audio");
    expect((await browse("query=d%2F1&offset=1&limit=1")).files[0]?.path).toBe("Audio/Cue/music.m4a");
    expect(await get("bundles?snapshot=jp:ja:1&prefix=d2")).toMatchObject({ total: 1, bundles: [{ id: "d2" }] });
    expect(await get("bundles/d%2F1/assets?snapshot=jp:ja:1&prefix=Audio")).toMatchObject({ total: 1, assets: [{ key: "Audio/Cue" }] });
    await expect(get("browse?snapshot=missing")).rejects.toMatchObject({ status: 404 });
    await expect(get("browse?snapshot=jp:ja:1&offset=-1")).rejects.toMatchObject({ status: 400 });
    await expect(read("https://old.invalid/regions", signal)).rejects.toMatchObject({ status: 400 });
    await expect(read(`${root}/regions`, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(requests).toEqual([`${root}/browser/index.json`, `${root}/browser/ja-jp.json`]);
  });
});

test("static browser rejects mixed or invalid identities and never follows unsafe paths outside the release", async () => {
  for (const sources of [[source, source], [{ ...source, region: "en" }], [{ ...source, path: "../old.json" }], [{ ...source, path: "https://old.invalid/index.json" }]]) {
    await mockIndex(sources, [], async requests => {
      await expect(createStaticBrowser(root)(`${root}/regions`, signal)).rejects.toMatchObject({ status: 502 });
      expect(requests).toEqual([`${root}/browser/index.json`]);
    });
  }
  for (const path of ["../test", "//test", "a/b/../../test", "https://old.invalid/image.png", "a\\b"]) {
    await mockIndex([source], [{ ...entry, files: [{ ...file, path }] }], async requests => {
      await expect(createStaticBrowser(root)(`${root}/browse?snapshot=jp:ja:1`, signal)).rejects.toMatchObject({ status: 502 });
      expect(requests).toHaveLength(2);
    });
  }
});

import fixture from "./fixtures/asset-browser-v2.json";
import { staticBrowserQueries } from "../src/lib/assets/static-browser";

const fixtureDocs = fixture.documents as Record<string, unknown>;
const fixtureIndex = fixtureDocs["browser/index.json"] as { sources: Record<string, unknown>[] };
const allSources = fixtureIndex.sources;

type CatalogV2Shape = {
  tree: string; keys: string;
  shards: Record<string, string>; shas: Record<string, string>;
};

function requestKind(url: string): string {
  const rel = url.slice(root.length + 1);
  if (rel === "browser/index.json") return "index";
  if (rel.endsWith("/tree.json")) return "tree";
  if (rel.endsWith("/keys.json")) return "keys";
  if (rel.includes("/shards/")) return "shard";
  if (rel.includes("/sha/")) return "sha";
  return "v1";
}

async function mockDocs(sources: unknown[], overrides: Record<string, unknown> | undefined, run: (requests: string[]) => Promise<void>) {
  const requests: string[] = [];
  const table = new Map<string, unknown>();
  for (const [path, body] of Object.entries(fixtureDocs)) table.set(`${root}/${path}`, body);
  if (overrides) {
    for (const [path, body] of Object.entries(overrides)) table.set(`${root}/${path}`, body);
  }
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      requests.push(url);
      expect(init.credentials).toBe("omit");
      expect(init.redirect).toBe("error");
      if (url === `${root}/browser/index.json`) return Response.json({ format: "moenotes.browser/1", sources });
      if (table.has(url)) return Response.json(table.get(url));
      throw new Error(`Unexpected request: ${url}`);
    }) as typeof fetch;
    await run(requests);
  } finally {
    globalThis.fetch = original;
  }
}

async function settle(run: () => Promise<unknown>): Promise<{ ok: true; value: unknown } | { ok: false; status: number }> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, status: (error as { status?: number })?.status ?? -1 };
  }
}

function queryFor(base: string, params: Record<string, string | number>): string {
  return `${base}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()}`;
}

test("static browser v2 deep-matches v1 on catalogs, browse, search, dependency and bundles endpoints across all locales", async () => {
  const v1Sources = allSources.map(({ catalogV2: _drop, ...rest }) => rest);
  await mockDocs(v1Sources, undefined, async () => {
    const v1 = createStaticBrowser(root);
    const v1Get = (q: string) => v1(`${root}/${q}`, signal);
    await mockDocs(allSources, undefined, async () => {
      const v2 = createStaticBrowser(root);
      const v2Get = (q: string) => v2(`${root}/${q}`, signal);

      expect(await v2Get("regions")).toEqual(await v1Get("regions"));
      for (const source of allSources) {
        const snapshot = source.snapshot as string;
        const region = source.region as string, locale = source.locale as string;
        const queries = [
          queryFor("catalogs", { region, locale }),
          queryFor("scan/status", { snapshot }),
          queryFor("browse", { snapshot, directory: "", limit: 0 }),
          queryFor("browse", { snapshot, directory: "Art", limit: 0 }),
          queryFor("browse", { snapshot, directory: "Art/Icon", limit: 0 }),
          queryFor("browse", { snapshot, directory: "Missing", limit: 0 }),
          queryFor("browse", { snapshot, directory: "Art", limit: 0, descending: "true" }),
          queryFor("browse", { snapshot, directory: "", limit: 7 }),
          queryFor("browse", { snapshot, directory: "Art", limit: 10 }),
          queryFor("browse", { snapshot, directory: "Art/Icon", limit: 5, offset: 1 }),
          queryFor("browse", { snapshot, directory: "Art/Icon/Sub", limit: 50 }),
          queryFor("browse", { snapshot, directory: "Audio/Cue", limit: 4, descending: "true" }),
          queryFor("browse", { snapshot, directory: "Extra3/Group3", limit: 10, offset: 2 }),
          queryFor("browse", { snapshot, directory: "Art", query: "cue", limit: 5 }),
          queryFor("browse", { snapshot, query: "ART", limit: 12, offset: 3 }),
          queryFor("browse", { snapshot, query: "art", limit: 12, offset: 3, descending: "true" }),
          queryFor("browse", { snapshot, query: "# 1", limit: 15 }), // filename-only text not in keys
          queryFor("browse", { snapshot, query: "odd", limit: 20 }), // unusual 3-tuple media_type
          queryFor("browse", { snapshot, query: "track", limit: 4 }),
          queryFor("browse", { snapshot, query: "track", limit: 0 }),
          queryFor("browse", { snapshot, query: "bundle/common", limit: 25, offset: 2 }),
          queryFor("browse", { snapshot, query: "bundle/group/0", limit: 100 }),
          queryFor("browse", { snapshot, query: "nonexistent-query-xyz", limit: 10 }),
          queryFor("bundles", { snapshot, prefix: "bundle", offset: 1, limit: 5 }),
          queryFor("bundles", { snapshot, prefix: "bundle/group/1", offset: 0, limit: 100 }),
          queryFor("bundles", { snapshot, prefix: "missing", offset: 0, limit: 100 }),
          `bundles/${encodeURIComponent("bundle/common")}/assets?` + new URLSearchParams({ snapshot, limit: "200" }),
          `bundles/${encodeURIComponent("bundle/common")}/assets?` + new URLSearchParams({ snapshot, prefix: "Art", offset: "2", limit: "5" }),
          `bundles/${encodeURIComponent("bundle/group/3")}/assets?` + new URLSearchParams({ snapshot, prefix: "Audio", limit: "50" }),
          `bundles/${encodeURIComponent("missing/dep")}/assets?` + new URLSearchParams({ snapshot }),
        ];
        for (const q of queries) {
          const expected = await settle(() => v1Get(q));
          const actual = await settle(() => v2Get(q));
          expect(actual, `v2 mismatch for ${q}`).toEqual(expected);
          if (expected.ok && q.startsWith("browse") && (expected.value as BundleBrowsePage).files.length) {
            const files = (expected.value as BundleBrowsePage).files;
            const v2Files = (actual.ok ? actual.value as BundleBrowsePage : { files: [] }).files;
            for (let i = 0; i < files.length; i++) {
              expect(v2Files[i]?.published?.sha256).toMatch(/^[0-9a-f]{64}$/);
              expect(v2Files[i]?.published?.media_type).toBe(files[i]?.published?.media_type);
              expect(getAssetBrowserPreview(v2Files[i]!, "zh-CN", "jp")).toEqual(getAssetBrowserPreview(files[i]!, "zh-CN", "jp"));
            }
          }
        }
        // Path derivation uses source.locale (zh-Hans / zh-Hant / ja / ko / en) and region prefix, never `language`.
        const sample = await v2Get(queryFor("browse", { snapshot, directory: "Audio/Cue", limit: 2 })) as BundleBrowsePage;
        if (sample.files.length) {
          const expectedPrefix = `${root}/${region === "tw" ? "" : `${region}/`}${locale}/`;
          expect(sample.files[0]!.published!.url.startsWith(expectedPrefix)).toBe(true);
        }
      }
    });
  });
});

test("static browser v2 serves catalogs, scan/status and limit=0 tree expansion with zero shard and sha fetches", async () => {
  await mockDocs(allSources, undefined, async requests => {
    const read = createStaticBrowser(root);
    const get = (q: string) => read(`${root}/${q}`, signal);
    const snapshot = "zh-cn:snap:1";
    await get("regions");
    await get(queryFor("catalogs", { region: "tw", locale: "zh-Hans" }));
    await get(queryFor("scan/status", { snapshot }));
    await get(queryFor("browse", { snapshot, directory: "", limit: 0 }));
    await get(queryFor("browse", { snapshot, directory: "Art", limit: 0 }));
    await get(queryFor("browse", { snapshot, directory: "Art/Icon", limit: 0 }));
    expect(requests.filter(url => requestKind(url) === "index")).toHaveLength(1);
    expect(requests.filter(url => requestKind(url) === "tree")).toEqual([`${root}/browser/zh-cn/tree.json`]);
    expect(requests.filter(url => ["shard", "sha", "keys", "v1"].includes(requestKind(url)))).toEqual([]);
  });
});

test("static browser v2 directory browse fetches only covering shards and current page sha tables and reuses LRU cache", async () => {
  await mockDocs(allSources, undefined, async requests => {
    const read = createStaticBrowser(root);
    const get = (q: string) => read(`${root}/${q}`, signal);
    const snapshot = "zh-cn:snap:1";
    const cv2 = allSources.find(s => s.language === "zh-cn")!.catalogV2 as unknown as CatalogV2Shape;
    const tree = fixtureDocs[cv2.tree] as { dirs: [string, number, number, string[]][] };
    const dirRow = tree.dirs.find(row => row[0].startsWith("Extra4/Group4/Deep") && row[3].length > 0)!;
    expect(dirRow[3].length).toBeGreaterThan(0);

    const page1 = await get(queryFor("browse", { snapshot, directory: dirRow[0], limit: 3, offset: 1 })) as BundleBrowsePage;
    const shardRequests = requests.filter(url => requestKind(url) === "shard");
    expect(shardRequests.slice().sort()).toEqual(dirRow[3].map(id => `${root}/${cv2.shards[id]}`).sort());
    expect(requests.filter(url => requestKind(url) === "keys")).toEqual([]);

    // sha fetches are strictly the buckets that own files on the current returned page.
    const expectedShaBuckets = new Set<string>();
    for (const item of page1.files) {
      for (const [bid, rel] of Object.entries(cv2.shards)) {
        const shard = fixtureDocs[rel] as { entries: [string, number, number[], [string, number][]][] };
        if (shard.entries.some(row => row[3].some(f => `${row[0]}/${f[0]}` === item.path))) expectedShaBuckets.add(bid);
      }
    }
    const shaRequests = requests.filter(url => requestKind(url) === "sha");
    expect(shaRequests.slice().sort()).toEqual([...expectedShaBuckets].map(id => `${root}/${cv2.shas[id]}`).sort());

    // Browsing another page of the same directory hits cached shards and sha tables (zero new fetches).
    const before = requests.length;
    await get(queryFor("browse", { snapshot, directory: dirRow[0], limit: 3, offset: 1 }));
    expect(requests.length).toBe(before);
  });
});

test("static browser v2 text search loads keys.json and pulls only matching shards plus page sha tables", async () => {
  await mockDocs(allSources, undefined, async requests => {
    const read = createStaticBrowser(root);
    const get = (q: string) => read(`${root}/${q}`, signal);
    const snapshot = "zh-cn:snap:1";
    const cv2 = allSources.find(s => s.language === "zh-cn")!.catalogV2 as unknown as CatalogV2Shape;
    const keysDoc = fixtureDocs[cv2.keys] as { entries: [string, number][] };
    const needle = "key_15";
    const matchedIndices = new Set<number>();
    for (const [key, idx] of keysDoc.entries) if (key.toLowerCase().includes(needle)) matchedIndices.add(idx);
    expect(matchedIndices.size).toBeGreaterThan(0);
    expect(matchedIndices.size).toBeLessThan(Object.keys(cv2.shards).length);

    const result = await get(queryFor("browse", { snapshot, query: needle, limit: 4 })) as BundleBrowsePage;
    expect(result.total).toBeGreaterThan(0);
    expect(requests.filter(url => requestKind(url) === "keys")).toEqual([`${root}/${cv2.keys}`]);
    const shardRequests = requests.filter(url => requestKind(url) === "shard");
    const expectedShardUrls = [...matchedIndices].map(i => `${root}/${cv2.shards[String(i).padStart(2, "0")!]}`).sort();
    expect(shardRequests.slice().sort()).toEqual(expectedShardUrls);
    expect(requests.filter(url => requestKind(url) === "sha").length).toBeLessThanOrEqual(4);
  });
});

test("static browser v2 serves bundles list and bundle assets from keys.json and only dependency shards without sha fetches", async () => {
  await mockDocs(allSources, undefined, async requests => {
    const read = createStaticBrowser(root);
    const get = (q: string) => read(`${root}/${q}`, signal);
    const snapshot = "zh-cn:snap:1";
    const cv2 = allSources.find(s => s.language === "zh-cn")!.catalogV2 as unknown as CatalogV2Shape;
    const keysDoc = fixtureDocs[cv2.keys] as { bundles: Record<string, number[]> };

    const list = await get(queryFor("bundles", { snapshot, prefix: "bundle", limit: 100 })) as { total: number };
    expect(list.total).toBeGreaterThan(0);
    expect(requests.filter(url => requestKind(url) === "shard")).toEqual([]);
    expect(requests.filter(url => requestKind(url) === "sha")).toEqual([]);

    requests.length = 0;
    const fresh = createStaticBrowser(root);
    const assets = await fresh(`${root}/bundles/${encodeURIComponent("bundle/common")}/assets?` + new URLSearchParams({ snapshot, limit: "500" }), signal);
    expect(assets).toMatchObject({ snapshot });
    expect(requests.filter(url => requestKind(url) === "sha")).toEqual([]);
    expect(requests.filter(url => requestKind(url) === "keys")).toHaveLength(1);
    const expectedBuckets = keysDoc.bundles["bundle/common"]!.map(i => `${root}/${cv2.shards[String(i).padStart(2, "0")!]}`);
    expect(requests.filter(url => requestKind(url) === "shard").slice().sort()).toEqual(expectedBuckets.slice().sort());
  });
});

test("static browser falls back to v1 catalog when catalogV2 is missing, disabled by env, or disabled by option", async () => {
  const v1Sources = allSources.map(({ catalogV2: _drop, ...rest }) => rest);
  const snapshot = "ja-jp:snap:1";
  const q = queryFor("browse", { snapshot, directory: "Audio/Cue/item0", limit: 10 });

  await mockDocs(v1Sources, undefined, async requests => {
    const v1Read = createStaticBrowser(root);
    const expected = await v1Read(`${root}/${q}`, signal) as BundleBrowsePage;
    expect(expected.files.length).toBeGreaterThan(0);
    expect(requests.filter(url => requestKind(url) === "v1")).toEqual([`${root}/browser/ja-jp.json`]);
  });

  process.env.PUBLIC_ASSET_BROWSER_V2 = "0";
  try {
    await mockDocs(allSources, undefined, async requests => {
      const v1Read = createStaticBrowser(root);
      const actual = await v1Read(`${root}/${q}`, signal) as BundleBrowsePage;
      expect(actual.files.length).toBeGreaterThan(0);
      expect(requests.filter(url => requestKind(url) === "v1")).toEqual([`${root}/browser/ja-jp.json`]);
      expect(requests.filter(url => ["tree", "shard", "sha", "keys"].includes(requestKind(url)))).toEqual([]);
    });
  } finally {
    delete process.env.PUBLIC_ASSET_BROWSER_V2;
  }

  const seenUrls: string[] = [];
  const readJson = async <T>(url: string): Promise<T> => {
    seenUrls.push(url);
    const body = url === `${root}/browser/index.json`
      ? { format: "moenotes.browser/1", sources: allSources }
      : fixtureDocs[url.slice(root.length + 1)];
    return body as T;
  };
  const queries = staticBrowserQueries(root, readJson, { v2: false });
  const page = await queries(`${root}/${q}`, signal) as BundleBrowsePage;
  expect(page.files.length).toBeGreaterThan(0);
  expect(seenUrls).toEqual([`${root}/browser/index.json`, `${root}/browser/ja-jp.json`]);
});

test("static browser rejects unsafe or inconsistent catalogV2 descriptors fail-closed without fetching unsafe URLs", async () => {
  const baseV2 = allSources.find(s => s.language === "zh-cn")!.catalogV2 as unknown as CatalogV2Shape;
  const invalidCatalogs: unknown[] = [
    { ...baseV2, tree: "../outside.json" },
    { ...baseV2, tree: "/absolute/tree.json" },
    { ...baseV2, keys: "https://evil.invalid/keys.json" },
    { ...baseV2, tree: "browser\\tree.json" },
    { ...baseV2, format: "moenotes.browser-catalog/1" },
    { ...baseV2, shards: { ...baseV2.shards, "00": "browser/../escape.json" } },
    { ...baseV2, shas: { ...baseV2.shas, extra: "browser/zh-cn/sha/extra.json" } },
    { ...baseV2, shards: { "../bad": "browser/zh-cn/shards/00.json" } },
  ];
  for (const catalogV2 of invalidCatalogs) {
    const sources = allSources.map(s => s.language === "zh-cn" ? { ...s, catalogV2 } : s);
    await mockDocs(sources, undefined, async requests => {
      const read = createStaticBrowser(root);
      await expect(read(`${root}/regions`, signal)).rejects.toMatchObject({ status: 502 });
      await expect(read(`${root}/${queryFor("catalogs", { region: "tw", locale: "zh-Hans" })}`, signal)).rejects.toMatchObject({ status: 502 });
      expect(requests.every(url => url === `${root}/browser/index.json`)).toBe(true);
      expect(requests.length).toBe(2);
    });
  }

  // Misaligned sha table length is rejected with 502 rather than mispairing hashes to files.
  const brokenShas: Record<string, unknown> = {};
  for (const path of Object.values(baseV2.shas)) brokenShas[path] = [];
  await mockDocs(allSources, brokenShas, async () => {
    const read = createStaticBrowser(root);
    const snapshot = "zh-cn:snap:1";
    const tree = fixtureDocs[baseV2.tree] as { dirs: [string, number, number, string[]][] };
    const dir = tree.dirs.find(row => row[0] && row[3].length > 0)!;
    await expect(read(`${root}/${queryFor("browse", { snapshot, directory: dir[0], limit: 50 })}`, signal)).rejects.toMatchObject({ status: 502 });
  });
});

test("static browser v2 shard cache is a bounded LRU that evicts cold buckets and retains hot ones", async () => {
  await mockDocs(allSources, undefined, async requests => {
    const read = createStaticBrowser(root);
    const get = (q: string) => read(`${root}/${q}`, signal);
    const snapshot = "zh-cn:snap:1";
    const cv2 = allSources.find(s => s.language === "zh-cn")!.catalogV2 as unknown as CatalogV2Shape;
    const tree = fixtureDocs[cv2.tree] as { dirs: [string, number, number, string[]][] };

    // Pick one seed directory and a chain of other directories that avoid its shards while touching > 16 shards total.
    const target = tree.dirs.find(row => row[0].startsWith("Extra") && row[3].length === 1)!;
    const targetShard = target[3][0]!;
    const chain = [target[0]];
    const touched = new Set(target[3]);
    for (const row of tree.dirs) {
      if (row[0] === target[0] || !row[0]) continue;
      if (row[3].includes(targetShard)) continue;
      chain.push(row[0]);
      for (const id of row[3]) touched.add(id);
      if (touched.size > 18) break;
    }
    expect(touched.size).toBeGreaterThan(16);

    await get(queryFor("browse", { snapshot, directory: chain[0]!, limit: 1 }));
    for (const dir of chain.slice(1)) {
      await get(queryFor("browse", { snapshot, directory: dir, limit: 1 }));
    }
    const shardFetchesBefore = requests.filter(url => url === `${root}/${cv2.shards[targetShard]}`).length;
    expect(shardFetchesBefore).toBe(1); // evicted along the chain after >16 newer buckets

    requests.length = 0;
    await get(queryFor("browse", { snapshot, directory: chain[0]!, limit: 1 }));
    expect(requests.filter(url => url === `${root}/${cv2.shards[targetShard]}`)).toHaveLength(1); // refetched once after eviction

    requests.length = 0;
    await get(queryFor("browse", { snapshot, directory: chain[0]!, limit: 1 }));
    expect(requests.filter(url => requestKind(url) === "shard")).toHaveLength(0); // now cached again
  });
});
