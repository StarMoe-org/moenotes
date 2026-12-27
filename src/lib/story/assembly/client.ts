import { isPoolResource } from "@/config/assets";
import { DEFAULT_LOCALE, type AppLocale } from "@/config/locales";
import { getStoryScriptTableUrl, type StoryScriptTable } from "@/lib/story/assets";
import { STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO, storyPlayerFetch } from "@/lib/story/player-client";
import { STORY_MEDIA_MAP_FORMAT } from "./constants";
import { DEFAULT_ADV_FIELD_MAP } from "./field-map";
import { createStoryAssemblyFetch } from "./fetch";
import { extractTableRows } from "./build-episode";
import { assembleStoryDocuments } from "./worker";
import type {
  AdvFieldMap,
  AssembleStoryInput,
  PoolFileDescriptor,
  PoolPartTuple,
  ScriptTablesBundle,
  StoryAssemblySession,
  StoryManifest,
  StoryMediaMap,
  StoryScriptTableName,
} from "./types";

export class StoryAssemblyUnavailableError extends Error {
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "StoryAssemblyUnavailableError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const defaultRequestFetch = globalThis.fetch.bind(globalThis);

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is unavailable for gzip pool templates");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function decodePoolBytes(asset: string, wire: Uint8Array): Promise<Uint8Array> {
  // Check gzip magic bytes so server Content-Encoding decoded bodies are never double-decoded.
  if (wire.byteLength >= 2 && wire[0] === 0x1f && wire[1] === 0x8b) {
    return gunzipBytes(wire);
  }
  void asset;
  return wire;
}

export async function fetchPoolDescriptorJson(
  descriptor: PoolFileDescriptor,
  assetBase: string,
  templateRequest: typeof fetch,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!descriptor || typeof descriptor !== "object") throw new Error("Invalid pool template descriptor");
  let parsed: unknown;
  if (typeof descriptor.asset === "string") {
    const url = new URL(descriptor.asset, assetBase).href;
    if (!isPoolResource(url)) throw new StoryAssemblyUnavailableError(`Pool template is outside the configured pool: ${url}`);
    const response = await templateRequest(url, { signal: signal ?? null, credentials: "omit" });
    if (!response.ok) throw new Error(`Pool template ${url} returned HTTP ${response.status}`);
    const raw = new Uint8Array(await response.arrayBuffer());
    const decoded = await decodePoolBytes(descriptor.asset, raw);
    parsed = JSON.parse(new TextDecoder().decode(decoded));
  } else if (Array.isArray(descriptor.parts) && descriptor.parts.length > 0) {
    const partTexts = await Promise.all(descriptor.parts.map(async (part: PoolPartTuple) => {
      const key = part[0];
      const asset = part[1];
      const url = new URL(asset, assetBase).href;
      if (!isPoolResource(url)) throw new StoryAssemblyUnavailableError(`Pool template part is outside the configured pool: ${url}`);
      const response = await templateRequest(url, { signal: signal ?? null, credentials: "omit" });
      if (!response.ok) throw new Error(`Pool template part ${url} returned HTTP ${response.status}`);
      const raw = new Uint8Array(await response.arrayBuffer());
      const decoded = await decodePoolBytes(asset, raw);
      return `${JSON.stringify(key)}:${new TextDecoder().decode(decoded)}`;
    }));
    parsed = JSON.parse(`{${partTexts.join(",")}}`);
  } else {
    throw new Error("Pool template descriptor has neither asset nor parts");
  }

  if (!isRecord(parsed)) throw new Error("Pool template JSON must be an object");
  return parsed;
}

async function runAssemblyInWorker(
  input: AssembleStoryInput,
  workerFactory?: () => Worker,
): Promise<Awaited<ReturnType<typeof assembleStoryDocuments>>> {
  const createWorker = workerFactory ?? (() => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
  const worker = createWorker();
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (event: MessageEvent) => {
        const data = event.data as { id?: unknown; ok?: boolean; result?: unknown; error?: string } | null;
        if (!data || data.id !== "assembly") return;
        if (data.ok && data.result) resolve(data.result as Awaited<ReturnType<typeof assembleStoryDocuments>>);
        else reject(new Error(data?.error || "Assembly worker failed"));
      };
      worker.onerror = (event: ErrorEvent) => reject(new Error(event.message || "Assembly worker error"));
      worker.postMessage({ id: "assembly", input });
    });
  } finally {
    worker.terminate();
  }
}

function validateMediaMapShape(value: unknown, expectedAdvId: number): asserts value is StoryMediaMap {
  if (!isRecord(value) || value.format !== STORY_MEDIA_MAP_FORMAT || value.advId !== expectedAdvId) {
    throw new StoryAssemblyUnavailableError("Envelope mediaMap format/advId mismatch");
  }
  if (value.playbackMode !== 0 && value.playbackMode !== 1) {
    throw new StoryAssemblyUnavailableError("Envelope mediaMap has invalid playbackMode");
  }
  if (typeof value.asset !== "string" || !value.asset) {
    throw new StoryAssemblyUnavailableError("Envelope mediaMap has invalid asset");
  }
  if (!isRecord(value.master) || !isRecord(value.baseTemplates)) {
    throw new StoryAssemblyUnavailableError("Envelope mediaMap is missing master or baseTemplates");
  }
}

interface RunAssemblySessionParams {
  mediaMap: StoryMediaMap;
  assetBase: string;
  advFieldMap?: AdvFieldMap;
  titlesByLang?: StoryMediaMap["titlesByLang"];
  chatStatusTextsByLang?: StoryMediaMap["chatStatusTextsByLang"];
  fallbackMasterText?: Record<string, Partial<Record<string, string>>>;
  server?: string;
  signal?: AbortSignal;
  baseFetch?: typeof fetch;
  tableFetch?: typeof fetch;
  playerFetch?: typeof fetch;
  scriptTableUrls?: Partial<Record<StoryScriptTableName, string>>;
  tableUrlResolver?: (table: StoryScriptTableName, scriptName: string) => string;
  useWorker?: boolean;
  workerFactory?: () => Worker;
  externalVideo?: boolean;
  episodeDocument?: Record<string, unknown>;
}

async function runAssemblySession(params: RunAssemblySessionParams): Promise<StoryAssemblySession> {
  const { mediaMap, assetBase, signal } = params;
  const tableRequest = params.tableFetch ?? params.baseFetch ?? defaultRequestFetch;
  const templateRequest = params.baseFetch ?? defaultRequestFetch;
  const advFieldMap = params.advFieldMap ?? DEFAULT_ADV_FIELD_MAP;

  let tables: ScriptTablesBundle | undefined;
  if (!params.episodeDocument) {
    const scriptName = mediaMap.asset.split("/").filter(Boolean).at(-1) ?? mediaMap.asset;
    const locale: AppLocale = params.server === "jp" ? "ja-JP" : DEFAULT_LOCALE;
    const scriptTableUrls = params.scriptTableUrls;

    const tableUrl = (table: StoryScriptTableName): string => {
      const custom = scriptTableUrls?.[table];
      if (typeof custom === "string" && custom) return custom;
      if (params.tableUrlResolver) return params.tableUrlResolver(table, scriptName);
      return getStoryScriptTableUrl(scriptName, table as StoryScriptTable, locale);
    };

    const fetchTable = async (table: StoryScriptTableName, optional: boolean): Promise<Record<string, unknown>[]> => {
      const url = tableUrl(table);
      if (!url) {
        if (optional) return [];
        throw new StoryAssemblyUnavailableError(`Missing script table URL for ${table}`);
      }
      const response = await tableRequest(url, { signal: signal ?? null, headers: { Accept: "application/json" } });
      if (!response.ok) {
        if (optional && response.status === 404) return [];
        throw new StoryAssemblyUnavailableError(`Script table ${table} returned HTTP ${response.status}`, response.status);
      }
      return extractTableRows(await response.json());
    };

    const [episodeRows, textRows, soundRows, cueSheetRows, videoRows] = await Promise.all([
      fetchTable("Episode", false),
      fetchTable("Text", false),
      fetchTable("Sound", false),
      fetchTable("SoundCueSheet", false),
      fetchTable("Video", true),
    ]);
    tables = {
      episode: episodeRows,
      text: textRows,
      sound: soundRows,
      soundCueSheet: cueSheetRows,
      video: videoRows,
    };
  }

  if (!mediaMap.baseTemplates.sceneBase || !mediaMap.baseTemplates.uiBase) {
    throw new StoryAssemblyUnavailableError("mediaMap baseTemplates lack sceneBase/uiBase");
  }
  const stageEntries = Object.entries(mediaMap.stages ?? {});
  const [sceneBase, uiBase, stagePairs] = await Promise.all([
    fetchPoolDescriptorJson(mediaMap.baseTemplates.sceneBase, assetBase, templateRequest, signal),
    fetchPoolDescriptorJson(mediaMap.baseTemplates.uiBase, assetBase, templateRequest, signal),
    Promise.all(stageEntries.map(async ([name, desc]) => {
      const doc = await fetchPoolDescriptorJson(desc, assetBase, templateRequest, signal);
      return [name, doc] as const;
    })),
  ]);
  const stageDocs: Record<string, unknown> = {};
  for (const [name, doc] of stagePairs) stageDocs[name] = doc;

  const input: AssembleStoryInput = {
    ...(tables ? { tables } : {}),
    ...(params.episodeDocument ? { episodeDocument: params.episodeDocument } : {}),
    mediaMap,
    advFieldMap,
    sceneBase,
    uiBase,
    stageDocs,
    titlesByLang: params.titlesByLang ?? mediaMap.titlesByLang,
    chatStatusTextsByLang: params.chatStatusTextsByLang ?? mediaMap.chatStatusTextsByLang,
    ...(params.fallbackMasterText ? { fallbackMasterText: params.fallbackMasterText } : {}),
    assetBase,
    externalVideo: params.externalVideo ?? false,
  };

  let bundle: Awaited<ReturnType<typeof assembleStoryDocuments>> | undefined;
  const canUseWorker = params.useWorker ?? (typeof window !== "undefined" && typeof Worker !== "undefined");
  if (canUseWorker && (params.workerFactory || typeof Worker !== "undefined")) {
    try {
      bundle = await runAssemblyInWorker(input, params.workerFactory);
    } catch {
      bundle = undefined;
    }
  }
  if (!bundle) bundle = await assembleStoryDocuments(input);

  const virtualAssets = bundle.virtualAssets;
  const manifest = bundle.manifest as StoryManifest;
  const src = new URL(`stories/${mediaMap.advId}.json`, assetBase).href;
  const assemblyFetch = createStoryAssemblyFetch({
    virtualManifestUrl: src,
    manifest: manifest as unknown as Record<string, unknown>,
    assetBase,
    virtualAssets,
    baseFetch: params.playerFetch ?? storyPlayerFetch,
    ...(mediaMap.neededMotions ? { neededMotions: mediaMap.neededMotions } : {}),
    ...(mediaMap.modelPrefabs ? { modelPrefabs: mediaMap.modelPrefabs } : {}),
  });

  let disposed = false;
  return {
    src,
    fetch: assemblyFetch,
    manifest,
    virtualAssets,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      virtualAssets.clear();
    },
  };
}

export interface ResolveDirectAssemblyOptions {
  advId: number;
  server?: string;
  mediaMap: StoryMediaMap;
  /** Pool story-pool root; virtual src and asset/model/template URLs stay directly beneath it. */
  assetBase: string;
  /** Immutable static release siteRoot used to fetch the 5 Story TextAsset tables. */
  releaseRoot: string;
  advFieldMap?: AdvFieldMap;
  signal?: AbortSignal;
  baseFetch?: typeof fetch;
  tableFetch?: typeof fetch;
  playerFetch?: typeof fetch;
  scriptTableUrls?: Partial<Record<StoryScriptTableName, string>>;
  useWorker?: boolean;
  workerFactory?: () => Worker;
  externalVideo?: boolean;
  /** Pool's frozen Stage 1 episode document (skips live release script-table fetch when present). */
  episodeDocument?: Record<string, unknown>;
}

/** Static release path for one Story TextAsset table (matches updater/site.py routes). */
export function directReleaseScriptTableUrl(
  releaseRoot: string,
  scriptName: string,
  table: StoryScriptTableName,
  server?: string,
): string {
  const root = releaseRoot.replace(/\/+$/, "");
  const cleanScript = scriptName.trim();
  if (!root || !cleanScript || cleanScript.includes("/") || cleanScript.includes("\\") || cleanScript === "." || cleanScript === "..") {
    throw new StoryAssemblyUnavailableError("Invalid script name for static release table URL");
  }
  const localePrefix = server === "jp" ? "jp/ja" : "zh-Hant";
  const name = `${cleanScript}-${table}`;
  const url = new URL(`${localePrefix}/Adv/Episode/${encodeURIComponent(cleanScript)}/${name}/${name}.json`, `${root}/`).href;
  if (!url.startsWith(`${root}/`)) throw new StoryAssemblyUnavailableError("Release table URL escaped releaseRoot");
  return url;
}

/**
 * Direct-browser Stage 2 assembly without any envelope/proxy request. Consumes a verified pool media-map plus
 * static release script tables and returns the virtual src + custom fetch session for StoryPlayer.create.
 */
export async function resolveDirectAssemblyStorySource(
  options: ResolveDirectAssemblyOptions,
): Promise<StoryAssemblySession> {
  validateMediaMapShape(options.mediaMap, options.advId);
  const assetBase = options.assetBase.endsWith("/") ? options.assetBase : `${options.assetBase}/`;
  if (!isPoolResource(assetBase)) {
    throw new StoryAssemblyUnavailableError("Direct assetBase is outside the configured pool");
  }
  return runAssemblySession({
    mediaMap: options.mediaMap,
    assetBase,
    ...(options.advFieldMap ? { advFieldMap: options.advFieldMap } : {}),
    ...(options.server ? { server: options.server } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.baseFetch ? { baseFetch: options.baseFetch } : {}),
    ...(options.tableFetch ? { tableFetch: options.tableFetch } : {}),
    ...(options.playerFetch ? { playerFetch: options.playerFetch } : {}),
    ...(options.scriptTableUrls ? { scriptTableUrls: options.scriptTableUrls } : {}),
    ...(options.scriptTableUrls ? {} : {
      tableUrlResolver: (table: StoryScriptTableName, scriptName: string) =>
        directReleaseScriptTableUrl(options.releaseRoot, scriptName, table, options.server),
    }),
    ...(options.useWorker !== undefined ? { useWorker: options.useWorker } : {}),
    ...(options.workerFactory ? { workerFactory: options.workerFactory } : {}),
    externalVideo: options.externalVideo ?? STORY_PLAYER_SUPPORTS_EXTERNAL_VIDEO,
    ...(options.episodeDocument ? { episodeDocument: options.episodeDocument } : {}),
  });
}
