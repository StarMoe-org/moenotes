/* One read past the CDN cache, shared by the recognition Worker and its runtime loader. The recognition site's CDN
 * caches one answer per URL and compression variant without `Origin` in the key: a copy cached for another origin (a
 * preview deployment, a crawler) refuses a cross-origin read although the origin answers every origin. The same
 * address with a query the edge has not seen reaches the origin, so a failed read is tried there once more; a 4xx is
 * the address's own answer and stays. The bytes still face the manifest's SHA-256, so a second read cannot substitute
 * other content. */
(function (scope) {
  'use strict';
  const token = () => (typeof scope.crypto?.randomUUID === 'function'
    ? scope.crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);
  /** `url` addressed past the edge cache: a query the edge has not seen, so the read goes to the origin. */
  scope.moenotesPastEdgeCache = url => {
    const target = new URL(url, scope.location?.href);
    target.searchParams.set('_read', token());
    return target.href;
  };
  /** A 4xx is the address's own answer; a refusal, a cut-short body or a 5xx may pass at the origin. */
  const worthRetrying = error => !(typeof error?.status === 'number' && error.status >= 400 && error.status < 500);
  /** `read(url, signal)` returns the bytes and throws an error carrying the answer's `status` for a non-ok answer. */
  scope.moenotesFetchPastCache = async (url, signal, read) => {
    try { return await read(url, signal); }
    catch (error) {
      if (signal?.aborted || !worthRetrying(error)) throw error;
      return read(scope.moenotesPastEdgeCache(url), signal);
    }
  };
})(globalThis);
