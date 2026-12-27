/**
 * Unified byte-progress accounting for direct-pool story loading.
 *
 * A story load has two byte sources that overlap when combined naively:
 *  - whole MNPK packs (downloaded over the network or served from pack IDB/memory cache), and
 *  - loose pool files not served by a pack (downloaded through `storyPlayerFetch`, cached in player-files IDB).
 *
 * Counting pack bytes AND every pack-served file double-counts; counting only packs ignores loose fetches and
 * reports 100% long before `StoryPlayer.create` finishes. This tracker partitions initial work into unique pack
 * units plus non-pack loose units, tracks in-flight requests, and never reports `loaded === total` while any
 * tracked byte unit or request remains unfinished. Once transfers settle before `StoryPlayer.create` resolves,
 * it emits an explicit `initializing` phase instead of a frozen `N / N MB` bar.
 */

import { formatMegabytes } from "./player-data";

export const PACK_SERVED_HEADER = "x-moenotes-pack";

export type StoryLoadProgressUpdate =
  | { phase: "loading"; loaded: number; total: number }
  | { phase: "initializing"; loaded: number; total: number };

export interface StoryLoadProgressOptions {
  onUpdate?: (update: StoryLoadProgressUpdate) => void;
}

export interface StoryPackItemLike {
  kind: string;
  path: string;
  size: number;
  modelId?: string;
  provides?: readonly string[];
}

export interface StoryProgressPlan {
  packs: Map<string, number>;
  loose: Map<string, number>;
  assetPackByUrl: Map<string, string>;
  /** Canonical pack URL -> planned asset URLs whose completion satisfies this pack's initial role. */
  packAssets?: Map<string, string[]>;
}

const PACK_KIND_PRIORITY: Record<string, number> = { shared: 1, template: 2, story: 3, model: 4 };
const POOL_ASSET_REL = /^assets\/[0-9a-f]{64}\.[a-z0-9]+(?:\.gz)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inputHref(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Canonical byte-unit key: URL without query or fragment (edge-retry cache busters map to the same file). */
export function canonicalByteUnitKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return rawUrl;
  }
}

function poolRelativeKey(absUrl: string, poolRoot: string): string | null {
  try {
    const u = new URL(absUrl);
    const root = new URL(poolRoot);
    if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return null;
    return u.pathname.slice(root.pathname.length);
  } catch {
    return null;
  }
}

function descriptorEntries(desc: unknown): Array<{ asset: string; size: number; stored?: number }> {
  if (!isRecord(desc)) return [];
  if (typeof desc.asset === "string" && POOL_ASSET_REL.test(desc.asset)) {
    const size = typeof desc.size === "number" && desc.size >= 0 ? desc.size : 0;
    const stored = typeof desc.stored === "number" && desc.stored >= 0 ? desc.stored : undefined;
    return [{ asset: desc.asset, size, ...(stored !== undefined ? { stored } : {}) }];
  }
  if (!Array.isArray(desc.parts)) return [];
  const out: Array<{ asset: string; size: number; stored?: number }> = [];
  for (const part of desc.parts) {
    if (!Array.isArray(part) || typeof part[1] !== "string" || !POOL_ASSET_REL.test(part[1])) continue;
    const size = typeof part[2] === "number" && part[2] >= 0 ? part[2] : 0;
    const stored = typeof part[3] === "number" && part[3] >= 0 ? part[3] : undefined;
    out.push({ asset: part[1], size, ...(stored !== undefined ? { stored } : {}) });
  }
  return out;
}

/**
 * Computes the disjoint initial byte plan for `language`: packs that provide initial assets plus loose assets
 * not mapped to any pack. Model packs for every model manifest the store will fetch are included up front.
 */
export function planInitialStoryBytes(options: {
  manifest: Record<string, unknown>;
  language: string;
  poolRoot: string;
  packItems?: readonly StoryPackItemLike[];
  isVirtualAsset?: (relativeKey: string) => boolean;
}): StoryProgressPlan {
  const root = options.poolRoot.endsWith("/") ? options.poolRoot : `${options.poolRoot}/`;
  const items = options.packItems ?? [];
  const bestPackByRel = new Map<string, StoryPackItemLike>();
  const bestPrioByRel = new Map<string, number>();

  for (const item of items) {
    const prio = PACK_KIND_PRIORITY[item.kind] ?? 0;
    const keys = [...(item.provides ?? [])];
    if (item.kind === "model" && item.modelId) keys.push(`models/${item.modelId}.json`);
    for (const key of keys) {
      const prev = bestPrioByRel.get(key);
      if (prev === undefined || prio >= prev) {
        bestPrioByRel.set(key, prio);
        bestPackByRel.set(key, item);
      }
    }
  }

  const packs = new Map<string, number>();
  const loose = new Map<string, number>();
  const assetPackByUrl = new Map<string, string>();
  for (const [rel, item] of bestPackByRel) {
    assetPackByUrl.set(new URL(rel, root).href, new URL(item.path, root).href);
  }

  const registerAsset = (assetRel: string, size: number, stored?: number) => {
    const absUrl = new URL(assetRel, root).href;
    const rel = poolRelativeKey(absUrl, root);
    if (rel !== null && options.isVirtualAsset?.(rel)) return;
    const packItem = bestPackByRel.get(assetRel);
    if (packItem) {
      const packUrl = new URL(packItem.path, root).href;
      packs.set(packUrl, Math.max(packs.get(packUrl) ?? 0, packItem.size));
    } else {
      const wireSize = stored ?? size;
      loose.set(absUrl, Math.max(loose.get(absUrl) ?? 0, wireSize));
    }
  };

  const files: Record<string, unknown> = {};
  if (isRecord(options.manifest.files)) Object.assign(files, options.manifest.files);
  const languages = isRecord(options.manifest.languages) ? options.manifest.languages : {};
  const langGroup = languages[options.language];
  if (isRecord(langGroup) && isRecord(langGroup.files)) Object.assign(files, langGroup.files);
  if (isRecord(options.manifest.externalFiles)) {
    for (const key of Object.keys(options.manifest.externalFiles)) delete files[key];
  }
  for (const desc of Object.values(files)) {
    for (const entry of descriptorEntries(desc)) registerAsset(entry.asset, entry.size, entry.stored);
  }

  // `loadStoryStore` fetches every model manifest before loading model files; ensure their model packs are counted.
  if (isRecord(options.manifest.models)) {
    for (const modelPath of Object.values(options.manifest.models)) {
      if (typeof modelPath !== "string") continue;
      const absUrl = new URL(modelPath, root).href;
      const rel = poolRelativeKey(absUrl, root);
      if (rel === null) continue;
      const packItem = bestPackByRel.get(rel);
      if (packItem) {
        const packUrl = new URL(packItem.path, root).href;
        packs.set(packUrl, Math.max(packs.get(packUrl) ?? 0, packItem.size));
      }
    }
  }

  const packAssets = new Map<string, string[]>();
  for (const [assetUrl, packUrl] of assetPackByUrl) {
    if (!packs.has(packUrl)) continue;
    const list = packAssets.get(packUrl);
    if (list) list.push(assetUrl);
    else packAssets.set(packUrl, [assetUrl]);
  }

  return { packs, loose, assetPackByUrl, packAssets };
}

function derivePackAssets(assetPackByUrl: Map<string, string>, packs: Map<string, number>): Map<string, readonly string[]> {
  const out = new Map<string, string[]>();
  for (const [assetUrl, packUrl] of assetPackByUrl) {
    const packKey = canonicalByteUnitKey(packUrl);
    if (!packs.has(packUrl) && !packs.has(packKey)) continue;
    const list = out.get(packUrl);
    if (list) list.push(assetUrl);
    else out.set(packUrl, [assetUrl]);
  }
  return out;
}

interface Unit {
  size: number;
  loaded: number;
  knownSize: boolean;
}

interface PlannedPackAssets {
  totalCount: number;
  remaining: Set<string>;
}

export class StoryLoadProgress {
  private readonly onUpdate: ((update: StoryLoadProgressUpdate) => void) | undefined;
  private readonly packs = new Map<string, Unit>();
  private readonly loose = new Map<string, Unit>();
  private readonly packPlannedAssets = new Map<string, PlannedPackAssets>();
  private readonly networkStreamedUrls = new Set<string>();
  private assetPackByUrl = new Map<string, string>();
  private virtualChecker: ((url: string) => boolean) | undefined;
  private pending = 0;
  private phase: "loading" | "initializing" = "loading";
  private lastEmittedPhase: "loading" | "initializing" | null = null;
  private lastEmittedLoaded = -1;
  private lastEmittedTotal = -1;
  private ready = false;
  private disposed = false;
  private planApplied = false;
  private playerLoadStarted = false;
  private initTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: StoryLoadProgressOptions = {}) {
    this.onUpdate = options.onUpdate;
  }

  setVirtualChecker(checker: (url: string) => boolean): void {
    this.virtualChecker = checker;
  }

  markPlayerLoadStarted(): void {
    this.playerLoadStarted = true;
    this.emitNow();
  }

  applyPlan(plan: StoryProgressPlan): void {
    this.planApplied = true;
    this.assetPackByUrl = new Map();
    for (const [assetUrl, packUrl] of plan.assetPackByUrl) {
      this.assetPackByUrl.set(canonicalByteUnitKey(assetUrl), canonicalByteUnitKey(packUrl));
    }
    this.packPlannedAssets.clear();
    const planAssets: Map<string, readonly string[]> = plan.packAssets ?? derivePackAssets(plan.assetPackByUrl, plan.packs);
    for (const [packUrl, assets] of planAssets) {
      const unique = new Set(assets.map(canonicalByteUnitKey));
      if (unique.size > 0) {
        this.packPlannedAssets.set(canonicalByteUnitKey(packUrl), { totalCount: unique.size, remaining: unique });
      }
    }
    for (const [packUrl, size] of plan.packs) this.registerPackUnit(packUrl, size);
    for (const [url, size] of plan.loose) {
      const key = canonicalByteUnitKey(url);
      if (!this.loose.has(key)) this.loose.set(key, { size, loaded: 0, knownSize: size > 0 });
    }
    this.emitNow();
  }

  registerPackUnit(packUrl: string, size: number): void {
    if (size <= 0 || !Number.isFinite(size)) return;
    const key = canonicalByteUnitKey(packUrl);
    const existing = this.packs.get(key);
    if (existing) existing.size = Math.max(existing.size, size);
    else this.packs.set(key, { size, loaded: 0, knownSize: true });
  }

  updatePackProgress(packUrl: string, loadedBytes: number, expectedSize: number): void {
    if (this.disposed || this.ready) return;
    const key = canonicalByteUnitKey(packUrl);
    let unit = this.packs.get(key);
    if (!unit) {
      unit = { size: expectedSize > 0 ? expectedSize : Math.max(0, loadedBytes), loaded: 0, knownSize: expectedSize > 0 };
      this.packs.set(key, unit);
    } else if (expectedSize > 0 && !unit.knownSize) {
      unit.size = expectedSize;
      unit.knownSize = true;
    }
    const next = Math.max(unit.loaded, Math.min(unit.size, Math.max(0, loadedBytes)));
    unit.loaded = next;
    this.emitNow();
  }

  /** Wraps the innermost network fetch used by `createPlayerFileFetch` (called only on cache misses). */
  wrapNetworkFetch = (network: typeof fetch): typeof fetch => {
    const self = this;
    return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = canonicalByteUnitKey(inputHref(input));
      const res = await network(input, init);
      // Pack-mapped URLs that fall back to loose network are accounted once at the outer boundary, not here.
      if (self.assetPackByUrl.has(url)) return res;
      if (!res.ok || res.status !== 200 || !res.body) return res;
      self.networkStreamedUrls.add(url);
      self.ensureLooseUnit(url, contentLengthOf(res));
      const reader = res.body.getReader();
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done) {
              controller.close();
            } else if (value && value.byteLength > 0) {
              self.addLooseStreamBytes(url, value.byteLength);
              controller.enqueue(value);
            }
          } catch (error) {
            controller.error(error);
          }
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });
      return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
    }) as typeof fetch;
  };

  /** Wraps the fetch handed to `StoryPlayer` (and assembly pool fetches) to track requests and cache/pack hits. */
  wrapPlayerFetch = (playerFetch: typeof fetch): typeof fetch => {
    const self = this;
    return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl = inputHref(input);
      const url = canonicalByteUnitKey(rawUrl);
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      self.pending += 1;
      let settled = false;
      const settlePending = () => {
        if (settled) return;
        settled = true;
        self.pending = Math.max(0, self.pending - 1);
        self.emitNow();
      };
      if (self.phase === "initializing" && self.pending > 0) self.phase = "loading";

      let res: Response;
      try {
        res = await playerFetch(input, init);
      } catch (error) {
        settlePending();
        throw error;
      }

      if (method !== "GET" || self.disposed) {
        settlePending();
        return res;
      }

      if (!res.ok) {
        settlePending();
        return res;
      }

      const packHeader = res.headers.get(PACK_SERVED_HEADER);
      const fromPack = Boolean(packHeader);
      const virtual = self.isVirtual(url);
      const cacheHit = res.headers.get("x-moenotes-cache") === "hit";
      const crossCacheHeader = res.headers.get("x-moenotes-cross-cache");
      const mappedPackUrl = self.assetPackByUrl.get(url);
      const completeKind = fromPack || virtual || mappedPackUrl ? "none" : "complete";

      if (fromPack && packHeader) {
        if (crossCacheHeader === "pack") {
          // Slice served from a DIFFERENT already-cached pack: credit only this asset's share of the planned pack.
          self.notePlannedAssetServed(url);
        } else {
          // Slice from the mapped pack proves that verified pack blob is fully materialized in memory.
          const packUnit = self.packs.get(canonicalByteUnitKey(packHeader));
          if (packUnit) packUnit.loaded = packUnit.size;
          if (mappedPackUrl) self.completePackUnit(mappedPackUrl);
        }
      } else if (!virtual && mappedPackUrl) {
        // Loose cache hit or pack-fallback for one asset of a planned pack: never double-count its bytes as loose.
        if (cacheHit || res.headers.get("x-moenotes-cache") !== null) self.notePlannedAssetServed(url);
      } else if (!virtual) {
        const sizeHint = contentLengthOf(res);
        if (completeKind === "complete") {
          if (cacheHit) self.completeLooseFromCache(url, sizeHint);
          else self.ensureLooseUnit(url, sizeHint);
        }
      }

      self.emitNow();

      if (!res.body) {
        if (mappedPackUrl) self.notePlannedAssetServed(url);
        else if (completeKind === "complete") self.completeLooseUnit(url);
        settlePending();
        return res;
      }

      // When `storyPlayerFetch` already streamed inner network bytes, only observe outer body consumption here.
      const streamBytesHere = completeKind === "complete" && !cacheHit && !fromPack
        && !self.networkStreamedUrls.has(url) && res.headers.get("x-moenotes-cache") === null;
      const reader = res.body.getReader();
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done) {
              if (mappedPackUrl) self.notePlannedAssetServed(url);
              else if (completeKind === "complete") self.completeLooseUnit(url);
              settlePending();
              controller.close();
            } else if (value) {
              if (streamBytesHere) self.addLooseStreamBytes(url, value.byteLength);
              controller.enqueue(value);
            }
          } catch (error) {
            settlePending();
            controller.error(error);
          }
        },
        cancel(reason) {
          settlePending();
          return reader.cancel(reason);
        },
      });
      return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
    }) as typeof fetch;
  };

  markPlayerReady(): void {
    this.ready = true;
    if (this.initTimer) clearTimeout(this.initTimer);
    this.initTimer = null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.initTimer) clearTimeout(this.initTimer);
    this.initTimer = null;
  }

  private isVirtual(url: string): boolean {
    return this.virtualChecker ? this.virtualChecker(url) : false;
  }

  private completePackUnit(packUrl: string): void {
    const unit = this.packs.get(canonicalByteUnitKey(packUrl));
    if (unit) unit.loaded = unit.size;
  }

  /**
   * Marks one planned asset of a pack as served (by that pack, another cached pack, or loose cache/fallback).
   * Partial credit is monotonic and only reaches 100% once every planned asset of that pack is materialized.
   */
  private notePlannedAssetServed(assetUrl: string): void {
    const packKey = this.assetPackByUrl.get(assetUrl);
    if (!packKey) return;
    const entry = this.packPlannedAssets.get(packKey);
    if (entry) {
      if (!entry.remaining.delete(assetUrl)) return;
      const unit = this.packs.get(packKey);
      if (unit) {
        if (entry.remaining.size === 0) unit.loaded = unit.size;
        else {
          const ratio = 1 - entry.remaining.size / entry.totalCount;
          unit.loaded = Math.max(unit.loaded, Math.min(unit.size, Math.floor(unit.size * ratio)));
        }
      }
    } else {
      this.completePackUnit(packKey);
    }
  }

  private ensureLooseUnit(url: string, sizeHint: number | null): Unit {
    let unit = this.loose.get(url);
    if (!unit) {
      unit = { size: sizeHint && sizeHint > 0 ? sizeHint : 0, loaded: 0, knownSize: Boolean(sizeHint && sizeHint > 0) };
      this.loose.set(url, unit);
    } else if (!unit.knownSize && sizeHint && sizeHint > 0) {
      unit.size = Math.max(unit.size, sizeHint);
      unit.knownSize = true;
    }
    return unit;
  }

  private addLooseStreamBytes(url: string, bytes: number): void {
    if (this.disposed || this.ready) return;
    const unit = this.ensureLooseUnit(url, null);
    unit.loaded += bytes;
    if (!unit.knownSize || unit.size < unit.loaded) unit.size = unit.loaded;
    this.emitNow();
  }

  private completeLooseFromCache(url: string, sizeHint: number | null): void {
    const unit = this.ensureLooseUnit(url, sizeHint);
    if (sizeHint && sizeHint > unit.size) unit.size = sizeHint;
    unit.loaded = unit.size;
  }

  private completeLooseUnit(url: string): void {
    const unit = this.loose.get(url);
    if (!unit) return;
    if (unit.size < unit.loaded) unit.size = unit.loaded;
    unit.loaded = unit.size;
  }

  private computeRaw(): { loaded: number; total: number } {
    let loaded = 0;
    let total = 0;
    for (const u of this.packs.values()) {
      total += u.size;
      loaded += Math.min(u.size, u.loaded);
    }
    for (const u of this.loose.values()) {
      total += u.size;
      loaded += Math.min(u.size, u.loaded);
    }
    return { loaded, total };
  }

  private transfersSettled(): boolean {
    if (!this.planApplied || !this.playerLoadStarted) return false;
    const { loaded, total } = this.computeRaw();
    return total > 0 && loaded >= total && this.pending === 0;
  }

  private emitNow(): void {
    if (this.disposed || this.ready || !this.onUpdate) return;
    const { loaded, total } = this.computeRaw();
    if (!this.transfersSettled()) {
      if (this.initTimer) {
        clearTimeout(this.initTimer);
        this.initTimer = null;
      }
      this.phase = "loading";
      const safeLoaded = total > 0 ? Math.min(loaded, total - 1) : 0;
      if (this.lastEmittedPhase === "loading" && this.lastEmittedLoaded === safeLoaded && this.lastEmittedTotal === total) return;
      this.lastEmittedPhase = "loading";
      this.lastEmittedLoaded = safeLoaded;
      this.lastEmittedTotal = total;
      this.onUpdate({ phase: "loading", loaded: safeLoaded, total });
      return;
    }
    if (this.phase === "initializing") return;
    if (!this.initTimer) {
      this.initTimer = setTimeout(() => {
        this.initTimer = null;
        if (this.disposed || this.ready || !this.transfersSettled()) {
          this.emitNow();
          return;
        }
        const raw = this.computeRaw();
        this.phase = "initializing";
        if (this.lastEmittedPhase === "initializing") return;
        this.lastEmittedPhase = "initializing";
        this.lastEmittedLoaded = raw.loaded;
        this.lastEmittedTotal = raw.total;
        this.onUpdate?.({ phase: "initializing", loaded: raw.loaded, total: raw.total });
      }, 0);
    }
  }
}

function contentLengthOf(res: Response): number | null {
  const raw = res.headers.get("content-length");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * Formats `loaded / total` MB labels so that while `loaded < total` the displayed loaded string can never
 * round up to the total string (e.g. `180 MB / 180 MB` at 99.99%).
 */
export function formatStoryLoadingByteLabels(loaded: number, total: number): [string, string] {
  if (total < 1048576) {
    return [`${Math.max(0, Math.floor(loaded))} B`, `${Math.max(0, Math.floor(total))} B`];
  }
  const totalLabel = formatMegabytes(total);
  let loadedLabel = formatMegabytes(loaded);
  if (loaded < total && loadedLabel === totalLabel) {
    const step = total >= 100 * 1048576 ? 1048576 : 104857.6;
    const largestStepBelowTotal = Math.max(0, Math.floor((Math.max(0, total - 1)) / step) * step);
    loadedLabel = formatMegabytes(Math.min(loaded, largestStepBelowTotal));
  }
  return [loadedLabel, totalLabel];
}
