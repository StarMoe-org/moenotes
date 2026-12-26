import { isPoolResource } from "@/config/assets";
import { computeSha256Hex } from "./build-manifest";

/** S3 Live2D motion pack format shared with updater/story_motion_packs.py. */
export const MOTION_PACK_FORMAT = "moenotes.live2d-motion-pack/1";

export interface MotionPackDescriptor {
  format?: string;
  name?: string;
  motionName?: string;
  order?: number;
  instanceId?: number | string | null;
  /** The original Live2DCharacter._motionList clip entry (object with `clip` name). */
  clip?: Record<string, unknown> | string;
  fade?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export type MotionPackAssetEntry = {
  asset?: string;
  url?: string;
  size?: number;
  stored?: number;
};

export type MotionPackAssetDescriptor = MotionPackAssetEntry | string;

export interface AssemblePrefabWithMotionPacksOptions {
  /** Inline core prefab object, or a pool file descriptor pointing to the core prefab JSON. */
  corePrefab: Record<string, unknown>;
  motionIndex: Record<string, MotionPackAssetDescriptor> | Map<string, MotionPackAssetDescriptor>;
  neededMotions: readonly string[];
  assetBase: string;
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}

export interface AssembledMotionPrefab {
  prefab: Record<string, unknown>;
  bytes: Uint8Array;
  sha256: string;
  size: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTruthyValue(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === "string") return value.length > 0;
  if (typeof value === "number") return value !== 0;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return Boolean(value);
}

function findComponent(prefab: Record<string, unknown>, cls: string): Record<string, unknown> | undefined {
  if (!Array.isArray(prefab.nodes)) return undefined;
  const nodes = prefab.nodes.filter(isRecord);
  const root = nodes.find((n) => typeof n.path === "string" && !n.path.includes("/")) ?? nodes[0];
  const ordered = root ? [root, ...nodes.filter((n) => n !== root)] : nodes;
  for (const node of ordered) {
    if (!Array.isArray(node.components)) continue;
    for (const comp of node.components) {
      if (isRecord(comp) && (comp.class === cls || comp.type === cls)) return comp;
    }
  }
  return undefined;
}

interface MotionListRef {
  container: Record<string, unknown>;
  key: string;
  items?: unknown[] | undefined;
}

function motionListRef(prefab: Record<string, unknown>): MotionListRef {
  const comp = findComponent(prefab, "Live2DCharacter");
  const container = comp ?? prefab;
  if (Array.isArray(container._motionList) || (!("_motionList" in container) && !("motions" in container))) {
    return { container, key: "_motionList", items: Array.isArray(container._motionList) ? container._motionList : undefined };
  }
  if (Array.isArray(container.motions)) return { container, key: "motions", items: container.motions };
  return { container, key: "_motionList", items: undefined };
}

interface FadeListsRef {
  container: Record<string, unknown>;
  idsKey: string;
  objsKey: string;
  ids?: unknown[] | undefined;
  objs?: unknown[] | undefined;
}

function fadeListsRef(prefab: Record<string, unknown>): FadeListsRef {
  const comp = findComponent(prefab, "CubismFadeController") ?? prefab;
  if (isRecord(comp.CubismFadeMotionList)) {
    const fl = comp.CubismFadeMotionList;
    const idsKey = "MotionInstanceIds" in fl || !("motionInstanceIds" in fl) ? "MotionInstanceIds" : "motionInstanceIds";
    const objsKey = "CubismFadeMotionObjects" in fl || !("fades" in fl) ? "CubismFadeMotionObjects" : "fades";
    return {
      container: fl,
      idsKey,
      objsKey,
      ids: Array.isArray(fl[idsKey]) ? (fl[idsKey] as unknown[]) : undefined,
      objs: Array.isArray(fl[objsKey]) ? (fl[objsKey] as unknown[]) : undefined,
    };
  }
  if (isRecord(prefab.CubismFadeMotionList)) {
    const fl = prefab.CubismFadeMotionList;
    return {
      container: fl,
      idsKey: "MotionInstanceIds",
      objsKey: "CubismFadeMotionObjects",
      ids: Array.isArray(fl.MotionInstanceIds) ? fl.MotionInstanceIds : undefined,
      objs: Array.isArray(fl.CubismFadeMotionObjects) ? fl.CubismFadeMotionObjects : undefined,
    };
  }
  // Fallback: attach CubismFadeMotionList to the fade controller when present, else prefab root.
  return { container: comp, idsKey: "MotionInstanceIds", objsKey: "CubismFadeMotionObjects", ids: undefined, objs: undefined };
}

function clipInstanceId(clip: Record<string, unknown>): number | string | null | undefined {
  if (Array.isArray(clip.events)) {
    for (let i = clip.events.length - 1; i >= 0; i--) {
      const ev = clip.events[i];
      if (isRecord(ev) && ev.functionName === "InstanceId" && ("intParameter" in ev)) {
        return ev.intParameter as number | string | null;
      }
    }
  }
  if ("instanceId" in clip) return clip.instanceId as number | string | null;
  return undefined;
}

function clipNameOf(clip: unknown, pack?: MotionPackDescriptor): string {
  if (isRecord(clip) && typeof clip.clip === "string" && clip.clip) return clip.clip;
  if (pack) {
    if (typeof pack.name === "string" && pack.name) return pack.name;
    if (typeof pack.motionName === "string" && pack.motionName) return pack.motionName;
  }
  return "";
}

function packOrder(pack: MotionPackDescriptor): number {
  return typeof pack.order === "number" && Number.isFinite(pack.order) ? pack.order : 0x7fffffff;
}

function comparePacks(a: MotionPackDescriptor, b: MotionPackDescriptor): number {
  const ao = packOrder(a), bo = packOrder(b);
  if (ao !== bo) return ao < bo ? -1 : 1;
  const an = clipNameOf(isRecord(a.clip) ? a.clip : undefined, a);
  const bn = clipNameOf(isRecord(b.clip) ? b.clip : undefined, b);
  return an < bn ? -1 : an > bn ? 1 : 0;
}

/** Clip names in a prefab's Live2DCharacter._motionList (or fallback motion list). */
export function prefabClipNames(prefab: Record<string, unknown>): string[] {
  const ref = motionListRef(prefab);
  const names: string[] = [];
  for (const item of ref.items ?? []) {
    if (isRecord(item) && typeof item.clip === "string" && item.clip) names.push(item.clip);
  }
  return names;
}

function packListFrom(packs: readonly MotionPackDescriptor[] | Record<string, MotionPackDescriptor>): MotionPackDescriptor[] {
  const list = Array.isArray(packs)
    ? [...packs]
    : isRecord(packs) ? Object.values(packs) : [];
  return list.filter((p): p is MotionPackDescriptor => isRecord(p)).sort(comparePacks);
}

/**
 * Pure merge of `{ clip, fade, instanceId }` packs into a complete standard Live2D prefab.
 * Never mutates or aliases the input corePrefab or pack objects. Clip names and fade instance
 * ids are deduplicated, and MotionInstanceIds / CubismFadeMotionObjects stay index-aligned.
 */
export function mergeMotionPacksIntoPrefab(
  corePrefab: Record<string, unknown>,
  motionPacks: readonly MotionPackDescriptor[] | Record<string, MotionPackDescriptor> = [],
): Record<string, unknown> {
  const merged = structuredClone(corePrefab);
  const packList = packListFrom(motionPacks);
  if (!packList.length) return merged;

  const mRef = motionListRef(merged);
  const motionList: unknown[] = Array.isArray(mRef.items) ? [...mRef.items] : [];
  const existingNames = new Set<string>();
  for (const item of motionList) {
    const n = isRecord(item) && typeof item.clip === "string" ? item.clip : "";
    if (n) existingNames.add(n);
  }

  const fRef = fadeListsRef(merged);
  const fadeIds: unknown[] = Array.isArray(fRef.ids) ? [...fRef.ids] : [];
  const fadeObjs: unknown[] = Array.isArray(fRef.objs) ? [...fRef.objs] : [];
  const hadFadeLists = Array.isArray(fRef.ids) || Array.isArray(fRef.objs);

  const addFade = (instanceId: unknown, fade: unknown): void => {
    if (!isRecord(fade)) return;
    const fadeObj = structuredClone(fade);
    if (instanceId !== null && instanceId !== undefined) {
      const idx = fadeIds.indexOf(instanceId);
      if (idx >= 0) {
        if (!isRecord(fadeObjs[idx])) fadeObjs[idx] = fadeObj;
        return;
      }
      fadeIds.push(instanceId);
      fadeObjs.push(fadeObj);
    } else {
      const fname = typeof fadeObj.m_Name === "string" ? fadeObj.m_Name : null;
      if (fname && fadeObjs.some((o) => isRecord(o) && o.m_Name === fname)) return;
      fadeIds.push(null);
      fadeObjs.push(fadeObj);
    }
  };

  for (const pack of packList) {
    let clipObj: Record<string, unknown> | null = null;
    if (isRecord(pack.clip)) {
      clipObj = structuredClone(pack.clip);
    } else if (isRecord(pack.streamed) || Array.isArray(pack.bindings)) {
      const copy: Record<string, unknown> = { ...pack };
      for (const k of ["fade", "instanceId", "format", "order"] as const) delete copy[k];
      clipObj = structuredClone(copy);
    }

    const name = clipObj ? clipNameOf(clipObj, pack) : clipNameOf(undefined, pack);
    const cid = pack.instanceId !== undefined && pack.instanceId !== null
      ? pack.instanceId
      : (clipObj ? clipInstanceId(clipObj) : undefined);

    if (clipObj) {
      if (!clipObj.clip && name) clipObj.clip = name;
      if (name && !existingNames.has(name)) {
        motionList.push(clipObj);
        existingNames.add(name);
      }
      addFade(cid, pack.fade);
    } else {
      addFade(cid, pack.fade);
    }
  }

  if (Array.isArray(mRef.items) || motionList.length > 0) mRef.container[mRef.key] = motionList;
  if (hadFadeLists || fadeIds.length > 0 || fadeObjs.length > 0) {
    fRef.container[fRef.idsKey] = fadeIds;
    fRef.container[fRef.objsKey] = fadeObjs;
  }
  return merged;
}

/** Exact TS match of Python extract_needed_motions (sorted, deduplicated). */
export function extractNeededMotions(
  commands: unknown,
  defaultMotions: readonly string[] = [],
): string[] {
  const rows: unknown[] = Array.isArray(commands)
    ? commands
    : (isRecord(commands) && Array.isArray(commands.commands) ? commands.commands : []);
  const needed = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const ignore = "IgnoreData" in row ? row.IgnoreData : row._ignoreData;
    if (isTruthyValue(ignore)) continue;
    const cmd = row.cmd ?? row.command ?? row.Command;
    if (cmd !== "Motion" && cmd !== "MotionLoop") continue;
    const name = "MotionName" in row ? row.MotionName : row._motionName;
    if (typeof name === "string" && name.length > 0) needed.add(name);
  }
  for (const name of defaultMotions) {
    if (typeof name === "string" && name.length > 0) needed.add(name);
  }
  return [...needed].sort();
}

function normalizeAssetBase(assetBase: string): string {
  return assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
}

function lookupMotionIndex(
  motionIndex: Record<string, MotionPackAssetDescriptor> | Map<string, MotionPackAssetDescriptor>,
  name: string,
): MotionPackAssetDescriptor | undefined {
  if (motionIndex instanceof Map) return motionIndex.get(name);
  if (motionIndex && typeof motionIndex === "object" && Object.prototype.hasOwnProperty.call(motionIndex, name)) {
    return motionIndex[name];
  }
  return undefined;
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream(gzip) is unavailable for motion packs");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function fetchPoolBytes(
  assetRef: string,
  base: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const url = new URL(assetRef, base).href;
  if (!isPoolResource(url)) {
    throw new Error(`[motion-pack] refused non-pool resource URL: ${url}`);
  }
  const response = await fetchFn(url, signal ? { signal, credentials: "omit" } : { credentials: "omit" });
  if (!response.ok) {
    throw new Error(`[motion-pack] ${url} returned HTTP ${response.status}`);
  }
  const raw = new Uint8Array(await response.arrayBuffer());
  if (raw.byteLength >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) return gunzipBytes(raw);
  return raw;
}

/**
 * Concurrently pre-fetches the needed motion packs (skipping clips already in the core prefab and
 * names belonging to other models), merges a standard full prefab in memory, and computes its real
 * SHA-256 / UTF-8 byte size. Enforces isPoolResource on every fetched URL (core descriptor and packs).
 */
export async function assemblePrefabWithMotionPacks(
  options: AssemblePrefabWithMotionPacksOptions,
): Promise<AssembledMotionPrefab> {
  const { corePrefab, motionIndex, neededMotions, assetBase, signal } = options;
  const base = normalizeAssetBase(assetBase);
  const fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);

  let coreDoc: Record<string, unknown>;
  if (isRecord(corePrefab) && typeof corePrefab.asset === "string" && !Array.isArray(corePrefab.nodes) && !Array.isArray(corePrefab._motionList)) {
    const coreRaw = await fetchPoolBytes(corePrefab.asset, base, fetchFn, signal);
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8").decode(coreRaw));
    if (!isRecord(parsed)) throw new Error("[motion-pack] fetched core prefab JSON is not an object");
    coreDoc = parsed;
  } else if (isRecord(corePrefab)) {
    coreDoc = corePrefab;
  } else {
    throw new Error("[motion-pack] corePrefab must be an object or pool descriptor");
  }

  const coreClips = new Set(prefabClipNames(coreDoc));
  const wantedNames: string[] = [];
  const seen = new Set<string>();
  for (const name of neededMotions ?? []) {
    if (typeof name !== "string" || !name || seen.has(name)) continue;
    seen.add(name);
    if (coreClips.has(name)) continue;
    if (!lookupMotionIndex(motionIndex, name)) continue; // episode-wide list may name other models' motions
    wantedNames.push(name);
  }

  const packs = await Promise.all(wantedNames.map(async (name): Promise<MotionPackDescriptor> => {
    const entry = lookupMotionIndex(motionIndex, name)!;
    const asset = typeof entry === "string" ? entry : (entry.asset ?? entry.url);
    if (typeof asset !== "string" || !asset) {
      throw new Error(`[motion-pack] invalid motionIndex entry for "${name}"`);
    }
    const raw = await fetchPoolBytes(asset, base, fetchFn, signal);
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8").decode(raw));
    } catch (error) {
      throw new Error(`[motion-pack] invalid JSON for motion "${name}": ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isRecord(parsed)) throw new Error(`[motion-pack] pack for "${name}" is not an object`);
    if (parsed.format !== undefined && parsed.format !== MOTION_PACK_FORMAT) {
      throw new Error(`[motion-pack] unsupported pack format ${String(parsed.format)} for "${name}"`);
    }
    return parsed as MotionPackDescriptor;
  }));

  const prefab = mergeMotionPacksIntoPrefab(coreDoc, packs);
  const clipSet = new Set(prefabClipNames(prefab));
  for (let i = 0; i < packs.length; i++) {
    if (isRecord(packs[i]!.clip) && !clipSet.has(wantedNames[i]!)) {
      throw new Error(`[motion-pack] motion "${wantedNames[i]}" is missing from merged prefab _motionList`);
    }
  }

  const bytes = new TextEncoder().encode(JSON.stringify(prefab));
  const sha256 = await computeSha256Hex(bytes);
  return { prefab, bytes, sha256, size: bytes.byteLength };
}
