/**
 * The player sites' CDN (`storage.bdon.moe`, Tencent EdgeOne) caches one copy per URL and compression variant but
 * keeps no `Origin` in the cache key and ignores `Vary`: a copy filled by a request without an `Origin` (an upload
 * check, a direct visit) has no `Access-Control-Allow-Origin`, so every later cross-origin read of it is refused
 * although the status is 200. The origin answers every `Origin` correctly, so the same address with a query the edge
 * has not cached yet gets fresh headers. These helpers make that second attempt; callers keep the plain URL for cache
 * keys and normal reads. A CDN that sends `Access-Control-Allow-Origin: *` makes the retry unnecessary, not wrong.
 */

/** A query value the edge cannot have cached: two readers retrying the same address never share a cache entry. */
const readToken = (): string => typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
  ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

/** `url` addressed past the CDN cache: a query the edge has not seen, so the next read goes to the origin. */
export function pastEdgeCache(url: string | URL, token: string | number = readToken()): string {
  // The page's address, or a Worker's own: a relative address is completed against it.
  const base = (typeof window === "undefined"
    ? (globalThis as { location?: { href?: string } }).location
    : window.location)?.href;
  const target = new URL(String(url), base);
  target.searchParams.set("_read", String(token));
  return target.href;
}

/** A 5xx is the edge's answer, not the file's: the origin may still serve the same address. */
export function isEdgeFailure(response: Response): boolean {
  return response.status >= 500;
}

/**
 * `fetch` with one retry past the edge cache after a network/CORS failure or a 5xx. A 4xx is the address's own
 * answer and is returned as is. The caller's `signal` still aborts both attempts.
 */
export async function fetchPastEdgeCache(
  input: string | URL,
  init?: RequestInit,
  network: typeof globalThis.fetch = globalThis.fetch,
): Promise<Response> {
  try {
    const response = await network(input, init);
    if (!isEdgeFailure(response)) return response;
    // The edge's answer, not the file's: drop the body before the origin is asked again.
    void response.body?.cancel().catch(() => undefined);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
  }
  return network(pastEdgeCache(input), init);
}
