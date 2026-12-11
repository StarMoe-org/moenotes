import type { AssetRequest } from "@/types/assets";
import { cachedFetch, type CachedFetchInit } from "@/lib/cache/cached-fetch";
import { getAssetUrl } from "@/lib/assets/url";

export interface CachedAssetObjectUrl {
  url: string;
  contentType: string;
  revoke: () => void;
}

export async function fetchCachedAsset(request: AssetRequest, init?: CachedFetchInit): Promise<Response> {
  const url = getAssetUrl(request);
  if (!url) throw new Error(`Asset is not in the release index: ${request.path}`);
  const response = await cachedFetch(url, init);
  if (!response.ok) throw new Error(`Asset request failed: ${response.status}`);
  return response;
}

export async function createCachedAssetObjectUrl(request: AssetRequest, init?: CachedFetchInit): Promise<CachedAssetObjectUrl> {
  const response = await fetchCachedAsset(request, init);
  // Read as bytes: some browsers fail a Blob read of a large body (TypeError: Failed to fetch) while the same
  // bytes as an ArrayBuffer arrive whole.
  const contentType = response.headers.get("content-type") ?? "";
  const objectUrl = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: contentType }));

  return {
    url: objectUrl,
    contentType,
    revoke: () => URL.revokeObjectURL(objectUrl),
  };
}
