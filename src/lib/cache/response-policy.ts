export function preventsAssetStorage(response: Response): boolean {
  return response.headers.has("x-asset-fallback")
    || /(?:^|,)\s*no-store\s*(?:,|$)/i.test(response.headers.get("cache-control") ?? "");
}
