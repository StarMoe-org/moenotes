import { isPoolResource } from "@/config/assets";
import { learnPlayerManifestAssets } from "@/lib/cache/player-files";
import { storyPlayerFetch } from "@/lib/story/player-client";
import { assemblePrefabWithMotionPacks } from "./motion-pack";
import type { ModelPrefabMotionConfig, PoolFileDescriptor } from "./types";

export interface CreateStoryAssemblyFetchOptions {
  virtualManifestUrl: string;
  manifest: Record<string, unknown>;
  assetBase: string;
  virtualAssets: Map<string, Uint8Array>;
  baseFetch?: typeof fetch;
  /** S3: story's neededMotions (from mediaMap or episode) prefetched and merged before AssetStore reads prefabs. */
  neededMotions?: readonly string[];
  /** S3: optional per-model core prefab / motionIndex overrides. */
  modelPrefabs?: Record<string, ModelPrefabMotionConfig>;
  /** Fetch used to download core prefabs and motion packs (defaults to baseFetch). */
  packFetch?: typeof fetch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inputHref(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function sameHref(left: string, right: string): boolean {
  if (left === right) return true;
  try {
    return new URL(left).href === new URL(right).href;
  } catch {
    return false;
  }
}

function lookupModelConfig(
  modelPrefabs: Record<string, ModelPrefabMotionConfig> | undefined,
  modelId: string,
  mm: Record<string, unknown>,
): ModelPrefabMotionConfig | undefined {
  if (!modelPrefabs) return undefined;
  if (modelId && isRecord(modelPrefabs[modelId])) return modelPrefabs[modelId];
  if (typeof mm.id === "string" && isRecord(modelPrefabs[mm.id])) return modelPrefabs[mm.id];
  for (const key of Object.keys(modelPrefabs)) {
    if (key.endsWith(`/${modelId}.json`) || key === `${modelId}.json`) return modelPrefabs[key];
  }
  return undefined;
}

function absoluteDescriptor(descriptor: PoolFileDescriptor, rootBase: string): PoolFileDescriptor {
  const copy: PoolFileDescriptor = { ...descriptor };
  if (typeof copy.asset === "string") copy.asset = new URL(copy.asset, rootBase).href;
  return copy;
}

/**
 * Story assembly fetch. Standard non-S3 manifests and assets pass straight through. When a model
 * manifest (or modelPrefabs option) references a core prefab plus a motionIndex, the model manifest
 * is rewritten to point the prefab entry at an assembled, full standard prefab virtual asset whose
 * byte length and SHA-256 match exactly what AssetStore.fromManifest verifies. Story playMotion is
 * never touched and remains synchronous.
 */
export function createStoryAssemblyFetch({
  virtualManifestUrl,
  manifest,
  assetBase,
  virtualAssets,
  baseFetch = storyPlayerFetch,
  neededMotions,
  modelPrefabs,
  packFetch,
}: CreateStoryAssemblyFetchOptions): typeof fetch {
  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const motionFetch = packFetch ?? baseFetch;
  const manifestRootRaw = typeof manifest.root === "string" && manifest.root ? manifest.root : "../";
  let rootBase = base;
  try {
    rootBase = new URL(manifestRootRaw, virtualManifestUrl).href;
  } catch {
    rootBase = base;
  }

  const modelManifestUrls = new Map<string, string>();
  const manifestModels = isRecord(manifest.models) ? manifest.models : {};
  for (const [id, rel] of Object.entries(manifestModels)) {
    if (typeof rel === "string" && rel) {
      try {
        modelManifestUrls.set(new URL(rel, rootBase).href, id);
      } catch {
        // Ignore malformed model manifest paths here; AssetStore will report them.
      }
    }
  }

  const s3VirtualByUrl = new Map<string, Uint8Array>();
  const assemblyPromises = new Map<string, Promise<{
    prefabPath: string;
    assetRef: string;
    bytes: Uint8Array;
    size: number;
  }>>();

  const buildAssembledForEntry = async (
    cacheKey: string,
    prefabPath: string,
    entry: PoolFileDescriptor,
    coreSpec: Record<string, unknown> | undefined,
    motionIndex: Record<string, PoolFileDescriptor>,
    extraNeeded: readonly string[],
    signal: AbortSignal | null,
  ) => {
    let promise = assemblyPromises.get(cacheKey);
    if (!promise) {
      promise = (async () => {
        const coreInput = coreSpec ?? (absoluteDescriptor(entry, rootBase) as unknown as Record<string, unknown>);
        const merged = await assemblePrefabWithMotionPacks({
          corePrefab: coreInput,
          motionIndex,
          neededMotions: [...(neededMotions ?? []), ...extraNeeded],
          assetBase: base,
          fetchFn: motionFetch,
          ...(signal ? { signal } : {}),
        });
        const relAsset = `assets/${merged.sha256}.json`;
        const assetRef = rootBase === base ? relAsset : new URL(relAsset, base).href;
        virtualAssets.set(relAsset, merged.bytes);
        s3VirtualByUrl.set(new URL(relAsset, base).href, merged.bytes);
        if (typeof entry.asset === "string") {
          const originalCoreUrl = new URL(entry.asset, rootBase).href;
          s3VirtualByUrl.set(originalCoreUrl, merged.bytes);
        }
        s3VirtualByUrl.set(new URL(assetRef, rootBase).href, merged.bytes);
        return { prefabPath, assetRef, bytes: merged.bytes, size: merged.size };
      })().catch((error) => {
        assemblyPromises.delete(cacheKey);
        throw error;
      });
      assemblyPromises.set(cacheKey, promise);
    }
    return promise;
  };

  const maybeRewriteModelManifest = async (
    url: string,
    modelId: string,
    mm: Record<string, unknown>,
    signal: AbortSignal | null,
  ): Promise<Record<string, unknown>> => {
    if (!isRecord(mm.files)) return mm;
    if (mm.format !== 2 && mm.format !== 3) return mm;
    const config = lookupModelConfig(modelPrefabs, modelId, mm);
    const modelMotionIndex = (config?.motionIndex && isRecord(config.motionIndex) ? config.motionIndex : undefined)
      ?? (isRecord(mm.motionIndex) ? (mm.motionIndex as Record<string, PoolFileDescriptor>) : undefined)
      ?? (isRecord(mm.model) && isRecord(mm.model.motionIndex)
        ? (mm.model.motionIndex as Record<string, PoolFileDescriptor>)
        : undefined);

    const files = mm.files as Record<string, unknown>;
    const candidatePaths: string[] = [];
    if (config?.prefabPath && files[config.prefabPath]) candidatePaths.push(config.prefabPath);
    for (const [path, desc] of Object.entries(files)) {
      if (candidatePaths.includes(path) || !isRecord(desc)) continue;
      const isPrefabName = path.endsWith(".prefab.json");
      const hasOwnIndex = isRecord(desc.motionIndex);
      const coreAsset = config?.corePrefab && isRecord(config.corePrefab) && typeof config.corePrefab.asset === "string"
        ? new URL(config.corePrefab.asset, rootBase).href
        : null;
      const matchesCoreAsset = coreAsset !== null && typeof desc.asset === "string"
        && new URL(desc.asset, rootBase).href === coreAsset;
      const hasCoreSource = typeof desc.asset === "string" || Boolean(config?.corePrefab);
      if (hasCoreSource && (hasOwnIndex || matchesCoreAsset || (isPrefabName && modelMotionIndex))) {
        candidatePaths.push(path);
      }
    }

    if (!candidatePaths.length) return mm;
    const extraNeeded: string[] = Array.isArray(mm.neededMotions)
      ? (mm.neededMotions.filter((n): n is string => typeof n === "string" && n.length > 0))
      : [];

    const results = await Promise.all(candidatePaths.map(async (prefabPath) => {
      const entry = files[prefabPath] as PoolFileDescriptor;
      const entryMotionIndex = isRecord(entry.motionIndex)
        ? (entry.motionIndex as Record<string, PoolFileDescriptor>)
        : undefined;
      const motionIndex = entryMotionIndex ?? modelMotionIndex;
      if (!motionIndex) return null;
      const coreSpec = config?.corePrefab && isRecord(config.corePrefab)
        ? (typeof (config.corePrefab as PoolFileDescriptor).asset === "string"
            ? (absoluteDescriptor(config.corePrefab as PoolFileDescriptor, rootBase) as unknown as Record<string, unknown>)
            : config.corePrefab)
        : undefined;
      const cacheKey = `${url}#${prefabPath}#${entry.asset}`;
      return buildAssembledForEntry(cacheKey, prefabPath, entry, coreSpec, motionIndex, extraNeeded, signal);
    }));

    const newFiles: Record<string, unknown> = { ...files };
    let changed = false;
    for (const res of results) {
      if (!res) continue;
      newFiles[res.prefabPath] = { asset: res.assetRef, size: res.size };
      changed = true;
    }
    return changed ? { ...mm, files: newFiles } : mm;
  };

  const jsonResponse = (doc: unknown, status = 200): Response =>
    new Response(JSON.stringify(doc), { status, headers: { "content-type": "application/json" } });

  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = inputHref(input);
    if (!isPoolResource(url)) {
      throw new Error(`[story-assembly] refused non-pool resource URL: ${url}`);
    }
    try {
      const parsed = new URL(url);
      const poolRoot = new URL(base);
      if (parsed.origin !== poolRoot.origin || !parsed.pathname.startsWith(poolRoot.pathname)) {
        throw new Error(`[story-assembly] refused resource outside story pool root: ${url}`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("outside story pool root")) throw error;
      throw new Error(`[story-assembly] refused unparseable resource URL: ${url}`);
    }

    if (sameHref(url, virtualManifestUrl)) {
      return new Response(manifestBytes.slice(), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    const directMerged = s3VirtualByUrl.get(url);
    if (directMerged) {
      return new Response(directMerged.slice(), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    let isModelManifestCandidate = modelManifestUrls.has(url);
    if (!isModelManifestCandidate && (modelPrefabs || neededMotions?.length)) {
      try {
        const u = new URL(url);
        const b = new URL(base);
        if (u.origin === b.origin && u.pathname.startsWith(b.pathname)
            && u.pathname.split("/").includes("models") && u.pathname.endsWith(".json")) {
          isModelManifestCandidate = true;
        }
      } catch {
        // Ignore non-parseable URLs; handled below.
      }
    }

    if (isModelManifestCandidate) {
      const res = await baseFetch(input, init);
      if (!res.ok) return res;
      const mm: unknown = await res.json();
      if (!isRecord(mm)) return jsonResponse(mm, res.status);
      // Learn `size`/`stored` and Live2D kinds before any model files are requested (even when pack-served).
      learnPlayerManifestAssets(url, mm);
      const modelId = modelManifestUrls.get(url)
        ?? (typeof mm.id === "string" ? mm.id : "");
      const rewritten = await maybeRewriteModelManifest(url, modelId, mm, init?.signal ?? null);
      return jsonResponse(rewritten, res.status);
    }

    try {
      const parsed = new URL(url);
      const baseUrl = new URL(base);
      if (parsed.origin === baseUrl.origin && parsed.pathname.startsWith(baseUrl.pathname)) {
        const relative = decodeURIComponent(parsed.pathname.slice(baseUrl.pathname.length));
        const bytes = virtualAssets.get(relative) ?? virtualAssets.get(`assets/${relative}`);
        if (bytes) {
          return new Response(bytes.slice(), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
      }
    } catch {
      // Non-parseable relative keys simply fall through to baseFetch after isPoolResource passed.
    }

    return baseFetch(input, init);
  }) as typeof fetch;
}
