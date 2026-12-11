import { describe, expect, test } from "bun:test";
import { fetchPastEdgeCache, isEdgeFailure, pastEdgeCache } from "../src/lib/cache/edge-retry";

const base = "https://storage.bdon.moe/moenotes/models/adv_live2d_anon_002_casual_winter_01.json";

function recordingNetwork(responses: Array<Response | Error>): { network: typeof globalThis.fetch; urls: string[] } {
  const urls: string[] = [];
  const network = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    const next = responses.shift();
    if (!next) throw new Error("unexpected request");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof globalThis.fetch;
  return { network, urls };
}

describe("pastEdgeCache", () => {
  test("adds a read query the edge has not cached and keeps the address's own query", () => {
    expect(pastEdgeCache(`${base}?v=2`, 1234)).toBe(`${base}?v=2&_read=1234`);
    expect(pastEdgeCache(base, 1234)).toBe(`${base}?_read=1234`);
  });

  test("a fragment stays at the end, after the read query", () => {
    expect(pastEdgeCache(`${base}?v=2#section`, 1234)).toBe(`${base}?v=2&_read=1234#section`);
  });

  test("a relative address is completed against the page or the Worker", () => {
    const scope = globalThis as { window?: unknown; location?: unknown };
    const window = scope.window, location = scope.location;
    try {
      scope.window = { location: { href: "https://bdon.moe/tools/chart-data" } };
      expect(pastEdgeCache("/api/v1/meta", 1234)).toBe("https://bdon.moe/api/v1/meta?_read=1234");
      expect(pastEdgeCache("./manifest.json", 1234)).toBe("https://bdon.moe/tools/manifest.json?_read=1234");
      // A Worker has no window; its own location is the base.
      scope.window = undefined;
      scope.location = { href: "https://bdon.moe/recognition/" };
      expect(pastEdgeCache("assets/a.json", 1234)).toBe("https://bdon.moe/recognition/assets/a.json?_read=1234");
    } finally {
      scope.window = window;
      if (location === undefined) delete scope.location;
      else scope.location = location;
    }
  });

  test("every read gets a query of its own, so no two readers share an edge entry", () => {
    expect(pastEdgeCache(base)).not.toBe(pastEdgeCache(base));
  });
});

describe("fetchPastEdgeCache", () => {
  test("returns a served response without a second request", async () => {
    const { network, urls } = recordingNetwork([new Response("ok", { status: 200 })]);
    const response = await fetchPastEdgeCache(base, undefined, network);
    expect(response.status).toBe(200);
    expect(urls).toEqual([base]);
  });

  test("a CORS/network failure is read once more past the cache", async () => {
    const { network, urls } = recordingNetwork([new TypeError("NetworkError"), new Response("ok", { status: 200 })]);
    const response = await fetchPastEdgeCache(base, undefined, network);
    expect(response.status).toBe(200);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toMatch(/[?&]_read=[\w-]+/);
    expect(urls[1]!.startsWith(`${base}?`)).toBe(true);
  });

  test("a 5xx is read once more, a 4xx is the address's own answer", async () => {
    const retried = recordingNetwork([new Response("busy", { status: 503 }), new Response("ok", { status: 200 })]);
    expect((await fetchPastEdgeCache(base, undefined, retried.network)).status).toBe(200);
    expect(retried.urls).toHaveLength(2);

    const refused = recordingNetwork([new Response("missing", { status: 404 })]);
    expect((await fetchPastEdgeCache(base, undefined, refused.network)).status).toBe(404);
    expect(refused.urls).toHaveLength(1);
  });

  test("the edge's failed answer is dropped before the origin is asked again", async () => {
    let cancelled = false;
    const body = new ReadableStream({ cancel() { cancelled = true; } });
    const { network } = recordingNetwork([new Response(body, { status: 503 }), new Response("ok", { status: 200 })]);
    expect((await fetchPastEdgeCache(base, undefined, network)).status).toBe(200);
    expect(cancelled).toBe(true);
  });

  test("an aborted caller is not retried", async () => {
    const controller = new AbortController();
    controller.abort();
    const { network, urls } = recordingNetwork([new DOMException("The operation was aborted.", "AbortError")]);
    await expect(fetchPastEdgeCache(base, { signal: controller.signal }, network)).rejects.toThrow();
    expect(urls).toHaveLength(1);
  });

  test("isEdgeFailure names 5xx only", () => {
    expect(isEdgeFailure(new Response(null, { status: 500 }))).toBe(true);
    expect(isEdgeFailure(new Response(null, { status: 499 }))).toBe(false);
  });
});
