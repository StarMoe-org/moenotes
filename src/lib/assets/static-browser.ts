import { ASSET_LOCALE_ROUTES, type AssetLocale } from "@/config/servers";
import type { ArchiveFile, AssetArchive, AssetCatalog, AssetRegion, BundleBrowsePage, BundleContent } from "@/types/asset-browser";

export class AssetBrowserError extends Error {
  constructor(public readonly status: number) {
    super(`Asset browser request failed (${status})`);
  }
}

interface CatalogV2 {
  format: string;
  tree: string;
  keys: string;
  shards: Record<string, string>;
  shas: Record<string, string>;
}

interface Source {
  region: string;
  locale: string;
  language: AssetLocale;
  resource_version: string;
  snapshot: string;
  path: string;
  catalogV2?: CatalogV2;
}

interface PublishedFile {
  name: string;
  bytes: number;
  sha256: string;
  media_type: string;
  path: string;
}

interface Entry {
  key: string;
  type: string;
  dependencies: string[];
  files: PublishedFile[];
}

function validPath(path: string): boolean {
  return typeof path === "string" && !/[\\:\x00-\x1f]/.test(path) && path.split("/").every(part => !!part && part !== "." && part !== "..");
}

function validCatalogPath(path: unknown): path is string {
  return typeof path === "string" && validPath(path) && /^[A-Za-z0-9_.\-/]+$/.test(path);
}

function validCatalogV2(value: unknown): value is CatalogV2 {
  if (!value || typeof value !== "object") return false;
  const catalog = value as CatalogV2;
  if (catalog.format !== "moenotes.browser-catalog/2" || !validCatalogPath(catalog.tree) || !validCatalogPath(catalog.keys)
      || !catalog.shards || typeof catalog.shards !== "object" || Array.isArray(catalog.shards)
      || !catalog.shas || typeof catalog.shas !== "object" || Array.isArray(catalog.shas)) return false;
  const shardIds = Object.keys(catalog.shards).sort();
  const shaIds = Object.keys(catalog.shas).sort();
  if (shardIds.length !== shaIds.length || !shardIds.every((id, i) => id === shaIds[i] && /^[A-Za-z0-9_-]+$/.test(id))) return false;
  return shardIds.every(id => validCatalogPath(catalog.shards[id]) && validCatalogPath(catalog.shas[id]));
}

const V2_MEDIA_TYPE_BY_EXT: Record<string, string> = {
  ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".json": "application/json", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".webm": "video/webm",
  ".flac": "audio/flac", ".txt": "text/plain; charset=utf-8", ".sus": "text/plain; charset=utf-8",
  ".glsl": "text/plain; charset=utf-8", ".acb": "application/x-cri-acb",
  ".bin": "application/octet-stream", ".wasm": "application/wasm",
};
const SHA256_RE = /^[0-9a-f]{64}$/;

function v2MediaType(name: string, explicit?: unknown): string {
  if (typeof explicit === "string" && explicit) return explicit;
  const dot = name.lastIndexOf(".");
  return V2_MEDIA_TYPE_BY_EXT[dot > 0 ? name.slice(dot).toLowerCase() : ""] ?? "application/octet-stream";
}

function v2BucketId(index: number): string {
  return String(index).padStart(2, "0");
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function cachedLru<T>(map: Map<string, Promise<T>>, key: string, maxSize: number, load: () => Promise<T>): Promise<T> {
  const existing = map.get(key);
  if (existing) {
    map.delete(key);
    map.set(key, existing);
    return existing;
  }
  const pending = load().catch(error => {
    if (map.get(key) === pending) map.delete(key);
    throw error;
  });
  map.set(key, pending);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  return pending;
}

function fileUrl(root: string, path: string): string {
  if (!validPath(path)) throw new AssetBrowserError(502);
  return `${root}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

type ReadJson = <T>(url: string, signal: AbortSignal) => Promise<T>;

async function loadSources(root: string, signal: AbortSignal, readJson: ReadJson) {
  const index = await readJson<{ format: string; sources: Source[] }>(`${root}/browser/index.json`, signal);
  if (index?.format !== "moenotes.browser/1" || !Array.isArray(index.sources)) throw new AssetBrowserError(502);
  const regions = new Map<string, AssetRegion>();
  const sources = new Map<string, Source>();
  for (const source of index.sources) {
    const route = source && Object.hasOwn(ASSET_LOCALE_ROUTES, source.language) && ASSET_LOCALE_ROUTES[source.language];
    if (!route || typeof source.language !== "string" || route.server !== source.region || route.language !== source.locale || typeof source.resource_version !== "string"
        || !source.snapshot || typeof source.snapshot !== "string" || sources.has(source.snapshot) || !validPath(source.path)
        || (source.catalogV2 !== undefined && !validCatalogV2(source.catalogV2))) throw new AssetBrowserError(502);
    const region: AssetRegion = regions.get(source.region) ?? { id: source.region, locales: [], default_locale: source.locale };
    if (region.locales.includes(source.locale)) throw new AssetBrowserError(502);
    region.locales.push(source.locale);
    if (source.language === "zh-cn") region.default_locale = source.locale;
    regions.set(source.region, region);
    sources.set(source.snapshot, source);
  }
  return { regions: [...regions.values()], sources };
}

async function loadCatalog(root: string, source: Source, signal: AbortSignal, readJson: ReadJson) {
  const index = await readJson<{ entries: Entry[] }>(fileUrl(root, source.path), signal);
  if (!Array.isArray(index?.entries)) throw new AssetBrowserError(502);
  const dependencies = new Map<string, Entry[]>();
  const files: { path: string; entry: Entry; file: PublishedFile }[] = [];
  let bytes = 0;
  for (const entry of index.entries) {
    if (!validPath(entry?.key) || typeof entry.type !== "string" || !Array.isArray(entry.dependencies) || !Array.isArray(entry.files)) throw new AssetBrowserError(502);
    entry.dependencies = [...new Set(entry.dependencies)];
    for (const id of entry.dependencies) {
      if (typeof id !== "string" || !id) throw new AssetBrowserError(502);
      const entries = dependencies.get(id) ?? [];
      entries.push(entry);
      dependencies.set(id, entries);
    }
    for (const file of entry.files) {
      if (!validPath(file?.path) || !validPath(file.name) || typeof file.media_type !== "string" || !Number.isSafeInteger(file.bytes)
          || file.bytes < 0 || typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256)) throw new AssetBrowserError(502);
      files.push({ path: `${entry.key}/${file.name}`, entry, file });
      bytes += file.bytes;
    }
  }
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const catalog: AssetCatalog = {
    region: source.region, locale: source.locale, version: source.resource_version, snapshot: source.snapshot, current: true,
    created: 0, content_sha256: "", bundles: dependencies.size, assets: files.length, declared_bytes: bytes, remote_bundles: 0, verified_bundles: 0,
  };
  return { catalog, files, dependencies };
}

type Catalog = Awaited<ReturnType<typeof loadCatalog>>;

function browse(root: string, { files, catalog, dependencies }: Catalog, params: URLSearchParams, offset: number, limit: number): BundleBrowsePage {
  const directory = params.get("directory") ?? "";
  const prefix = directory ? `${directory}/` : "";
  const query = params.get("query")?.trim() ?? "";
  const needle = query.toLowerCase();
  const dependency = dependencies.has(query);
  const descending = params.get("descending") === "true";
  const folders = new Set<string>();
  const results: BundleContent[] = [];
  let total = 0;
  for (let i = 0; i < files.length; i++) {
    const { path, entry, file } = files[descending ? files.length - 1 - i : i]!;
    if (!path.startsWith(prefix)) continue;
    if (needle) {
      if (dependency ? !entry.dependencies.includes(query) : !path.toLowerCase().includes(needle)) continue;
    } else {
      const slash = path.indexOf("/", prefix.length);
      if (slash >= 0) { folders.add(path.slice(prefix.length, slash)); continue; }
    }
    if (total++ < offset || results.length >= limit) continue;
    results.push({
      path, kind: "asset", source: entry.type, path_id: null, bundle_key: entry.key, bundle_id: entry.dependencies[0] ?? "",
      published: { url: fileUrl(root, file.path), bytes: file.bytes, sha256: file.sha256, media_type: file.media_type, dependencies: entry.dependencies },
    });
  }
  return { snapshot: catalog.snapshot, directory, query, offset, limit, total, folders: [...folders].map(name => ({ name, path: prefix + name })), files: results };
}

const MAX_V2_SHARD_CACHE = 16;

interface V2Entry {
  key: string;
  type: string;
  dependencies: string[];
}

interface V2File {
  browsePath: string;
  fullPath: string;
  bytes: number;
  mediaType: string;
  bucketId: string;
  rowIndex: number;
  fileIndex: number;
  entry: V2Entry;
}

interface V2Shard {
  entries: V2Entry[];
  files: V2File[];
  rowFileCounts: number[];
}

interface V2Tree {
  catalog: AssetCatalog;
  dirs: Map<string, { direct: number; total: number; shardIds: string[] }>;
}

interface V2Keys {
  entries: [string, number][];
  bundles: Map<string, number[]>;
}

function v2ShardPath(root: string, catalog: CatalogV2, table: "shards" | "shas", bucketId: string): string {
  const tableMap = table === "shards" ? catalog.shards : catalog.shas;
  if (!Object.hasOwn(tableMap, bucketId)) throw new AssetBrowserError(502);
  return fileUrl(root, tableMap[bucketId]!);
}

function decodeV2Shard(source: Source, bucketId: string, doc: unknown): V2Shard {
  const data = doc as { format?: string; types?: unknown; dependencies?: unknown; entries?: unknown } | null;
  if (!data || data.format !== "moenotes.browser-shard/2" || !Array.isArray(data.types) || !Array.isArray(data.dependencies) || !Array.isArray(data.entries)) {
    throw new AssetBrowserError(502);
  }
  const types = data.types as unknown[], depTable = data.dependencies as unknown[];
  if (!types.every(t => typeof t === "string") || !depTable.every(d => typeof d === "string" && d)) throw new AssetBrowserError(502);
  const prefix = (source.region === "tw" ? "" : `${source.region}/`) + `${source.locale}/`;
  const entries: V2Entry[] = [];
  const files: V2File[] = [];
  const rowFileCounts: number[] = [];
  for (let rowIndex = 0; rowIndex < data.entries.length; rowIndex++) {
    const row = data.entries[rowIndex] as unknown[];
    if (!Array.isArray(row) || row.length !== 4) throw new AssetBrowserError(502);
    const [key, typeIdx, depIdxs, fileRows] = row as [unknown, unknown, unknown, unknown];
    if (!validPath(key as string) || !Number.isSafeInteger(typeIdx) || (typeIdx as number) < 0 || (typeIdx as number) >= types.length
        || !Array.isArray(depIdxs) || !Array.isArray(fileRows)) throw new AssetBrowserError(502);
    const depSet = new Set<string>();
    for (const depIdx of depIdxs) {
      if (!Number.isSafeInteger(depIdx) || (depIdx as number) < 0 || (depIdx as number) >= depTable.length) throw new AssetBrowserError(502);
      depSet.add(depTable[depIdx as number] as string);
    }
    const entry: V2Entry = { key: key as string, type: types[typeIdx as number] as string, dependencies: [...depSet] };
    entries.push(entry);
    rowFileCounts.push(fileRows.length);
    for (let fileIndex = 0; fileIndex < fileRows.length; fileIndex++) {
      const ft = fileRows[fileIndex] as unknown[];
      if (!Array.isArray(ft) || ft.length < 2 || ft.length > 4) throw new AssetBrowserError(502);
      const name = ft[0], bytes = ft[1];
      if (!validPath(name as string) || !isNonNegativeInt(bytes)) throw new AssetBrowserError(502);
      if (ft.length >= 3 && ft[2] !== null && typeof ft[2] !== "string") throw new AssetBrowserError(502);
      if (ft.length === 4 && (typeof ft[3] !== "string" || !validPath(ft[3]))) throw new AssetBrowserError(502);
      const fullPath = ft.length === 4 ? ft[3] as string : `${prefix}${key as string}/${name as string}`;
      if (!validPath(fullPath)) throw new AssetBrowserError(502);
      files.push({
        browsePath: `${key as string}/${name as string}`, fullPath, bytes, mediaType: v2MediaType(name as string, ft[2]),
        bucketId, rowIndex, fileIndex, entry,
      });
    }
  }
  return { entries, files, rowFileCounts };
}

function archiveItem(id: string): AssetArchive {
  return {
    id, key: id, bundle_name: id, internal: "", provider: "", resource_type: "", catalog_hash: "", crc: 0, bytes: 0,
    candidate_id: null, remote: false, download_sha256: null, plain_sha256: null,
  };
}

/** The dynamic API's URL is a local query key. Only the published source directory and selected catalog are fetched. */
export function staticBrowserQueries(root: string, readJson: ReadJson, options?: { v2?: boolean }) {
  const base = new URL(`${root}/`).href;
  const v2Enabled = options?.v2 ?? (process.env.PUBLIC_ASSET_BROWSER_V2 !== "0" && process.env.NEXT_PUBLIC_ASSET_BROWSER_V2 !== "0");
  // Shared catalog/tree/shard loads are cached and must never be cancelled or poisoned by one caller's abort
  // (React Strict Mode unmounts the first effect immediately). Callers race their own signal on the outer result.
  const internalSignal = new AbortController().signal;
  // browser-client.ts holds one module-level staticBrowser instance: a valid index.json is fetched once per session.
  let indexPromise: Promise<Awaited<ReturnType<typeof loadSources>>> | null = null;
  let activePromise: { snapshot: string; promise: Promise<Catalog> } | undefined;
  const treeCache = new Map<string, Promise<V2Tree>>();
  const keysCache = new Map<string, Promise<V2Keys>>();
  const shardCache = new Map<string, Promise<V2Shard>>();
  const shaCache = new Map<string, Promise<string[][]>>();

  const ensureIndex = (): Promise<Awaited<ReturnType<typeof loadSources>>> => {
    indexPromise ??= loadSources(root, internalSignal, readJson).catch((error: unknown) => {
      indexPromise = null;
      throw error;
    });
    return indexPromise;
  };

  const loadTree = (source: Source): Promise<V2Tree> => cachedLru(treeCache, source.snapshot, 64, async () => {
    const doc = await readJson<{
      format: string; stats: { bundles: number; assets: number; files: number; declared_bytes: number };
      dirs: [string, number, number, string[]][];
    }>(fileUrl(root, source.catalogV2!.tree), internalSignal);
    const stats = doc?.stats;
    if (doc?.format !== "moenotes.browser-tree/2" || !stats || ![stats.bundles, stats.assets, stats.files, stats.declared_bytes].every(isNonNegativeInt)
        || !Array.isArray(doc.dirs)) throw new AssetBrowserError(502);
    const dirs = new Map<string, { direct: number; total: number; shardIds: string[] }>();
    for (const row of doc.dirs) {
      if (!Array.isArray(row) || row.length !== 4 || typeof row[0] !== "string" || (row[0] !== "" && !validPath(row[0]))
          || !isNonNegativeInt(row[1]) || !isNonNegativeInt(row[2]) || !Array.isArray(row[3])
          || !row[3].every(id => typeof id === "string" && Object.hasOwn(source.catalogV2!.shards, id))) throw new AssetBrowserError(502);
      dirs.set(row[0], { direct: row[1], total: row[2], shardIds: row[3] });
    }
    const catalog: AssetCatalog = {
      region: source.region, locale: source.locale, version: source.resource_version, snapshot: source.snapshot, current: true,
      created: 0, content_sha256: "", bundles: stats.bundles, assets: stats.assets, declared_bytes: stats.declared_bytes,
      remote_bundles: 0, verified_bundles: 0,
    };
    return { catalog, dirs };
  });

  const loadKeys = (source: Source): Promise<V2Keys> => cachedLru(keysCache, source.snapshot, 64, async () => {
    const doc = await readJson<{ format: string; entries: [string, number][]; bundles: Record<string, number[]> }>(
      fileUrl(root, source.catalogV2!.keys), internalSignal);
    if (doc?.format !== "moenotes.browser-keys/2" || !Array.isArray(doc.entries) || !doc.bundles || typeof doc.bundles !== "object" || Array.isArray(doc.bundles)) {
      throw new AssetBrowserError(502);
    }
    const catalog = source.catalogV2!;
    const validBucketIdx = (n: unknown): n is number => isNonNegativeInt(n) && Object.hasOwn(catalog.shards, v2BucketId(n));
    const entries: [string, number][] = [];
    for (const row of doc.entries) {
      if (!Array.isArray(row) || row.length !== 2 || !validPath(row[0]) || !validBucketIdx(row[1])) throw new AssetBrowserError(502);
      entries.push([row[0], row[1]]);
    }
    const bundles = new Map<string, number[]>();
    for (const [dep, list] of Object.entries(doc.bundles)) {
      if (!dep || !Array.isArray(list) || !list.every(validBucketIdx)) throw new AssetBrowserError(502);
      bundles.set(dep, [...new Set(list)].sort((a, b) => a - b));
    }
    return { entries, bundles };
  });

  const loadShard = (source: Source, bucketId: string): Promise<V2Shard> =>
    cachedLru(shardCache, `${source.snapshot}:${bucketId}`, MAX_V2_SHARD_CACHE, async () => {
      const url = v2ShardPath(root, source.catalogV2!, "shards", bucketId);
      return decodeV2Shard(source, bucketId, await readJson(url, internalSignal));
    });

  const loadSha = (source: Source, bucketId: string, shard: V2Shard): Promise<string[][]> =>
    cachedLru(shaCache, `${source.snapshot}:${bucketId}`, MAX_V2_SHARD_CACHE, async () => {
      const url = v2ShardPath(root, source.catalogV2!, "shas", bucketId);
      const doc = await readJson<unknown>(url, internalSignal);
      if (!Array.isArray(doc) || doc.length !== shard.rowFileCounts.length) throw new AssetBrowserError(502);
      for (let i = 0; i < doc.length; i++) {
        const row = doc[i] as unknown;
        if (!Array.isArray(row) || row.length !== shard.rowFileCounts[i] || !row.every(s => typeof s === "string" && SHA256_RE.test(s))) {
          throw new AssetBrowserError(502);
        }
      }
      return doc as string[][];
    });

  const materialize = (items: V2File[], tables: Map<string, string[][]>): BundleContent[] => items.map(file => ({
    path: file.browsePath, kind: "asset", source: file.entry.type, path_id: null,
    bundle_key: file.entry.key, bundle_id: file.entry.dependencies[0] ?? "",
    published: {
      url: fileUrl(root, file.fullPath), bytes: file.bytes, sha256: tables.get(file.bucketId)![file.rowIndex]![file.fileIndex]!,
      media_type: file.mediaType, dependencies: file.entry.dependencies,
    },
  }));

  const fetchPageShas = async (source: Source, pageItems: V2File[]) => {
    const tables = new Map<string, string[][]>();
    const shardIds = [...new Set(pageItems.map(item => item.bucketId))].sort();
    await Promise.all(shardIds.map(async id => {
      const shard = await loadShard(source, id);
      tables.set(id, await loadSha(source, id, shard));
    }));
    return tables;
  };

  const browseV2 = async (source: Source, params: URLSearchParams, offset: number, limit: number): Promise<BundleBrowsePage> => {
    const snapshot = source.snapshot;
    const directory = params.get("directory") ?? "";
    const prefix = directory ? `${directory}/` : "";
    const query = params.get("query")?.trim() ?? "";
    const needle = query.toLowerCase();
    const descending = params.get("descending") === "true";

    if (!query) {
      const tree = await loadTree(source);
      const children: { name: string; path: string }[] = [];
      for (const dirPath of tree.dirs.keys()) {
        if (!dirPath || !(directory ? dirPath.startsWith(prefix) : true)) continue;
        const rest = directory ? dirPath.slice(prefix.length) : dirPath;
        if (rest && !rest.includes("/")) children.push({ name: rest, path: dirPath });
      }
      children.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      if (descending) children.reverse();
      if (limit === 0) {
        return { snapshot, directory, query, offset, limit, total: tree.dirs.get(directory)?.direct ?? 0, folders: children, files: [] };
      }
      const dirInfo = tree.dirs.get(directory);
      const shardIds = dirInfo?.shardIds ?? [];
      const shards = await Promise.all(shardIds.map(id => loadShard(source, id)));
      const matching: V2File[] = [];
      for (const shard of shards) {
        for (const file of shard.files) {
          if (!file.browsePath.startsWith(prefix) || file.browsePath.indexOf("/", prefix.length) >= 0) continue;
          matching.push(file);
        }
      }
      matching.sort((a, b) => a.browsePath < b.browsePath ? -1 : a.browsePath > b.browsePath ? 1 : 0);
      if (descending) matching.reverse();
      const pageItems = matching.slice(offset, offset + limit);
      const tables = await fetchPageShas(source, pageItems);
      return { snapshot, directory, query, offset, limit, total: matching.length, folders: children, files: materialize(pageItems, tables) };
    }

    const keys = await loadKeys(source);
    const dependency = keys.bundles.has(query);
    const bucketIndexes = new Set<number>();
    let bucketIds: string[] = [];
    if (dependency) {
      for (const idx of keys.bundles.get(query)!) bucketIndexes.add(idx);
      bucketIds = [...bucketIndexes].sort((a, b) => a - b).map(v2BucketId);
    } else {
      for (const [key, idx] of keys.entries) {
        if (key.toLowerCase().includes(needle)) bucketIndexes.add(idx);
      }
      // Filename-only queries may match file names rather than entry keys: fall back to all buckets to stay exact.
      bucketIds = bucketIndexes.size > 0
        ? [...bucketIndexes].sort((a, b) => a - b).map(v2BucketId)
        : Object.keys(source.catalogV2!.shards).sort((a, b) => Number(a) - Number(b));
    }
    const shards = await Promise.all(bucketIds.map(id => loadShard(source, id)));
    const matching: V2File[] = [];
    for (const shard of shards) {
      for (const file of shard.files) {
        if (!file.browsePath.startsWith(prefix)) continue;
        if (dependency ? !file.entry.dependencies.includes(query) : !file.browsePath.toLowerCase().includes(needle)) continue;
        matching.push(file);
      }
    }
    matching.sort((a, b) => a.browsePath < b.browsePath ? -1 : a.browsePath > b.browsePath ? 1 : 0);
    if (descending) matching.reverse();
    const pageItems = matching.slice(offset, offset + limit);
    const tables = await fetchPageShas(source, pageItems);
    return { snapshot, directory, query, offset, limit, total: matching.length, folders: [], files: materialize(pageItems, tables) };
  };

  const runQuery = async (address: string): Promise<unknown> => {
    const url = new URL(address);
    if (!url.href.startsWith(base)) throw new AssetBrowserError(400);
    const path = url.href.slice(base.length).split(/[?#]/)[0]!;
    const params = url.searchParams;
    const index = await ensureIndex();
    if (path === "regions") return index.regions;
    const source = path === "catalogs"
      ? [...index.sources.values()].find(item => item.region === params.get("region") && item.locale === params.get("locale"))
      : index.sources.get(params.get("snapshot") ?? "");
    if (!source) {
      if (path === "catalogs") return [];
      throw new AssetBrowserError(404);
    }

    if (source.catalogV2 && v2Enabled) {
      if (path === "catalogs") return [(await loadTree(source)).catalog];
      if (path === "scan/status") {
        const { catalog } = await loadTree(source);
        const snapshot = source.snapshot;
        return { snapshot, total: catalog.bundles, scanned: catalog.bundles, entries: catalog.assets, local_bundles: 0, failed: 0 };
      }
      const offset = Number(params.get("offset") ?? 0), limit = Number(params.get("limit") ?? 50);
      if (![limit, offset].every(value => Number.isSafeInteger(value) && value >= 0)) throw new AssetBrowserError(400);
      if (path === "browse") return browseV2(source, params, offset, limit);
      const prefix = params.get("prefix") ?? "";
      if (path === "bundles") {
        const keys = await loadKeys(source);
        const ids = [...keys.bundles.keys()].filter(id => id.startsWith(prefix)).sort();
        const bundles = ids.slice(offset, offset + limit).map(archiveItem);
        return { snapshot: source.snapshot, limit, offset, total: ids.length, bundles };
      }
      const archive = /^bundles\/([^/]+)\/assets$/.exec(path);
      if (!archive) throw new AssetBrowserError(404);
      const keys = await loadKeys(source);
      const archiveId = decodeURIComponent(archive[1]!);
      const bucketIndexes = keys.bundles.get(archiveId);
      if (!bucketIndexes) throw new AssetBrowserError(404);
      const shards = await Promise.all([...bucketIndexes].sort((a, b) => a - b).map(idx => loadShard(source, v2BucketId(idx))));
      const matching: V2Entry[] = [];
      for (const shard of shards) {
        for (const entry of shard.entries) {
          if (entry.dependencies.includes(archiveId) && entry.key.startsWith(prefix)) matching.push(entry);
        }
      }
      const assets = matching.slice(offset, offset + limit).map((entry): ArchiveFile => ({
        key: entry.key, resource_type: entry.type, internal: entry.key, ambiguous: false,
      }));
      return { snapshot: source.snapshot, limit, offset, total: matching.length, assets };
    }

    if (activePromise?.snapshot !== source.snapshot) {
      const promise = loadCatalog(root, source, internalSignal, readJson).catch((error: unknown) => {
        if (activePromise?.promise === promise) activePromise = undefined;
        throw error;
      });
      activePromise = { snapshot: source.snapshot, promise };
    }
    const active = await activePromise.promise;
    const { catalog, dependencies } = active;
    if (path === "catalogs") return [catalog];
    const snapshot = source.snapshot;
    if (path === "scan/status") return { snapshot, total: catalog.bundles, scanned: catalog.bundles, entries: catalog.assets, local_bundles: 0, failed: 0 };
    const offset = Number(params.get("offset") ?? 0), limit = Number(params.get("limit") ?? 50);
    if (![limit, offset].every(value => Number.isSafeInteger(value) && value >= 0)) throw new AssetBrowserError(400);
    if (path === "browse") return browse(root, active, params, offset, limit);
    const prefix = params.get("prefix") ?? "";
    if (path === "bundles") {
      const ids = [...dependencies.keys()].filter(id => id.startsWith(prefix)).sort();
      const bundles = ids.slice(offset, offset + limit).map(archiveItem);
      return { snapshot, limit, offset, total: ids.length, bundles };
    }
    const archive = /^bundles\/([^/]+)\/assets$/.exec(path);
    if (!archive) throw new AssetBrowserError(404);
    const entries = dependencies.get(decodeURIComponent(archive[1]!));
    if (!entries) throw new AssetBrowserError(404);
    const matching = entries.filter(entry => entry.key.startsWith(prefix));
    const assets = matching.slice(offset, offset + limit).map((entry): ArchiveFile => ({
      key: entry.key, resource_type: entry.type, internal: entry.key, ambiguous: false,
    }));
    return { snapshot, limit, offset, total: matching.length, assets };
  };

  return (address: string, signal: AbortSignal): Promise<unknown> => {
    if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    const pending = runQuery(address);
    return new Promise<unknown>((resolve, reject) => {
      const cleanup = () => signal.removeEventListener("abort", onAbort);
      const onAbort = () => {
        cleanup();
        reject(signal.reason ?? new DOMException("The operation was aborted.", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      pending.then(
        (value) => { cleanup(); resolve(value); },
        (error: unknown) => { cleanup(); reject(error); },
      );
    });
  };
}
