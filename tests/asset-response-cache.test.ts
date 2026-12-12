import { expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { IDBFactory } from "fake-indexeddb";
import { assetConfig } from "../src/config/assets";
import { buildFetch, setBuildFetchTransportForTests } from "../src/lib/build/fetch";
import { cachedFetch } from "../src/lib/cache/cached-fetch";
import { getAssetCache } from "../src/lib/cache/asset-cache";
import { CACHE_DB_NAME, requestToPromise } from "../src/lib/cache/indexed-db";

const image = `${assetConfig.api}/ja-jp/Adv/Stage/test/data/test/test.webp`;
function picture(extra: Record<string, string> = {}) {
  return new Response("image", { headers: { "content-type": "image/webp", etag: '"abc"', ...extra } });
}

test("a temporary image never replaces the real one in IndexedDB", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { indexedDB: new IDBFactory(), location: { href: image } } });
  // Bun reports include even for anonymous requests; exercise the browser's explicit omit branch.
  const NativeRequest = globalThis.Request;
  globalThis.Request = class extends NativeRequest {
    override get credentials() { return "omit" as const; }
  };
  try {
    const load = (response: Response) => cachedFetch(image, { cache: "reload", credentials: "omit" }, { fetcher: (async () => response) as typeof fetch });
    await load(picture());
    expect(await getAssetCache(image)).not.toBeNull();
    await load(picture({ "x-asset-fallback": "1" }));
    expect(await getAssetCache(image)).toBeNull();
    await load(picture({ "cache-control": "public, NO-STORE, max-age=0" }));
    expect(await getAssetCache(image)).toBeNull();
    await load(picture());
    expect(await getAssetCache(image)).not.toBeNull();
    await load(new Response(null, { status: 404, headers: { "cache-control": "no-store" } }));
    expect(await getAssetCache(image)).toBeNull();
  } finally {
    globalThis.Request = NativeRequest;
    const deleted = requestToPromise(window.indexedDB.deleteDatabase(CACHE_DB_NAME));
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
    await deleted;
  }
});

test("SSR does not persist fallback files even with validators or forced refresh", async () => {
  const old = process.env.MOENOTES_FETCH_CACHE_DIR;
  const dir = await mkdtemp(join(tmpdir(), "moenotes-asset-test-"));
  process.env.MOENOTES_FETCH_CACHE_DIR = dir;
  try {
    setBuildFetchTransportForTests(async () => picture({ "x-asset-fallback": "1" }));
    expect((await buildFetch(image)).headers.get("x-asset-fallback")).toBe("1");
    setBuildFetchTransportForTests(async () => picture({ "cache-control": "no-store" }));
    await buildFetch(image, { forceBypass: true });
    expect(await readdir(dir)).toEqual([]);
    setBuildFetchTransportForTests(async () => picture());
    await buildFetch(image);
    expect(await readdir(dir)).toHaveLength(1);
  } finally {
    if (old === undefined) delete process.env.MOENOTES_FETCH_CACHE_DIR;
    else process.env.MOENOTES_FETCH_CACHE_DIR = old;
    setBuildFetchTransportForTests(undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

test("the service worker fetches the recovered JP image after a fallback and skips negative caching", async () => {
  const files = new Map<string, Response>();
  let handle!: (event: { request: unknown; respondWith: (result: Promise<Response>) => void; waitUntil: (result: Promise<unknown>) => void }) => void;
  let hits = 0;
  const answers = [new Response(null, { status: 404 }), picture({ "x-asset-fallback": "1" }), picture({ "cache-control": "no-store" }), picture()];
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    URL, Response, Headers, setTimeout: () => 1,
    self: {
      location: { href: `https://test.example/sw.js?prefixes=${encodeURIComponent(assetConfig.api + "/")}` },
      addEventListener(name: string, listener: typeof handle) { if (name === "fetch") handle = listener; },
    },
    caches: { open: async () => ({ match: async (k: string) => files.get(k), put: async (k: string, v: Response) => files.set(k, v), delete: async (k: string) => files.delete(k) }) },
    fetch: async () => answers[hits++],
  });
  async function load() {
    let result!: Promise<Response>;
    const work: Promise<unknown>[] = [];
    handle({ request: { method: "GET", destination: "image", headers: new Headers(), url: image }, respondWith(p) { result = p; }, waitUntil(p) { work.push(p); } });
    const response = await result;
    await Promise.all(work);
    return response;
  }
  expect((await load()).status).toBe(404);
  expect((await load()).headers.get("x-asset-fallback")).toBe("1");
  expect((await load()).headers.get("cache-control")).toBe("no-store");
  expect(files.size).toBe(0);
  expect((await load()).status).toBe(200);
  expect(files.size).toBe(1);
  await load();
  expect(hits).toBe(4);
});
