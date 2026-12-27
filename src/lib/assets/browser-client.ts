import { assetConfig } from "@/config/assets";
import type { AssetArchive, ArchiveFile, ArchivePage, ArchiveFilePage, AssetBrowserPage, AssetCatalog } from "@/types/asset-browser";
import { AssetBrowserError, staticBrowserQueries } from "./static-browser";

export { AssetBrowserError };
export const ASSET_BROWSER_PAGE_SIZE = 50;
const MAX_OFFSET = 10_000_000;
const readBrowserJson = async <T>(url: string, signal: AbortSignal): Promise<T> => {
  const response = await fetch(url, { signal, credentials: "omit", redirect: "error", headers: { Accept: "application/json" } });
  if (!response.ok) throw new AssetBrowserError(response.status);
  const data = await response.json();
  signal.throwIfAborted();
  return data as T;
};

export function createStaticBrowser(root: string) {
  return staticBrowserQueries(root, readBrowserJson);
}

const staticBrowser = assetConfig.releaseRoot && createStaticBrowser(assetConfig.releaseRoot);

export function assetBrowserUrl(path: string, query: Record<string, string | number> = {}): string {
  const url = new URL(`${assetConfig.api}/${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  return url.toString();
}

export function archivePageUrl(snapshot: string, prefix: string, offset: number, archiveId?: string): string {
  const path = archiveId ? `bundles/${encodeURIComponent(archiveId)}/assets` : "bundles";
  return assetBrowserUrl(path, { snapshot, prefix, offset, limit: ASSET_BROWSER_PAGE_SIZE });
}

export async function fetchAssetBrowser<T>(url: string, signal: AbortSignal): Promise<T> {
  if (staticBrowser) return staticBrowser(url, signal) as Promise<T>;
  const response = await fetch(url, { signal, credentials: "omit", cache: "no-store", headers: { Accept: "application/json" } });
  if (!response.ok) throw new AssetBrowserError(response.status);
  return response.json() as Promise<T>;
}

export function defaultCatalog(catalogs: AssetCatalog[]): AssetCatalog | undefined {
  return [...catalogs].sort((a, b) => Number(b.current) - Number(a.current) || b.created - a.created)[0];
}

export function nextPageOffset(page: AssetBrowserPage): number | null {
  const next = page.offset + page.limit;
  return page.limit > 0 && next < page.total && next <= MAX_OFFSET ? next : null;
}

export async function fetchArchiveIndex(
  url: string,
  signal: AbortSignal,
  onProgress: (loaded: number, total: number) => void,
): Promise<AssetArchive[] | ArchiveFile[]> {
  const entries: (AssetArchive | ArchiveFile)[] = [];
  const request = new URL(url);
  const snapshot = request.searchParams.get("snapshot");
  let offset = 0;
  for (;;) {
    signal.throwIfAborted();
    request.searchParams.set("offset", String(offset));
    request.searchParams.set("limit", "1000");
    const page = await fetchAssetBrowser<ArchivePage | ArchiveFilePage>(request.toString(), signal);
    signal.throwIfAborted();
    const rows = "bundles" in page ? page.bundles : page.assets;
    if (page.snapshot !== snapshot || page.offset !== offset || !Array.isArray(rows)) throw new AssetBrowserError(502);
    entries.push(...rows);
    onProgress(entries.length, page.total);
    if (entries.length >= page.total) return entries as AssetArchive[] | ArchiveFile[];
    const next = nextPageOffset(page);
    if (!rows.length || next === null || next <= offset) throw new AssetBrowserError(502);
    offset = next;
  }
}

export function formatAssetBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${Number((bytes / 1024 ** unit).toFixed(2))} ${units[unit]}`;
}

/** Saves a remote asset under a readable name; opens it in a new tab when the browser blocks the blob download. */
export async function downloadAssetFile(url: string, filename: string): Promise<void> {
  try {
    const response = await fetch(url, staticBrowser ? { redirect: "error", credentials: "omit" } : undefined);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    // Read as bytes: some browsers fail a Blob read of a large body (TypeError: Failed to fetch) while the same
    // bytes as an ArrayBuffer arrive whole.
    const objectUrl = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: response.headers.get("content-type") ?? "" }));
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(objectUrl);
  } catch {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.target = "_blank";
    anchor.rel = "noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }
}

