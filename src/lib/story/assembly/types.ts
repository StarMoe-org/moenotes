export type StoryLanguageCode = "ja" | "en" | "zh-Hant" | "zh-Hans" | "ko";

export type StoryScriptTableName = "Episode" | "Text" | "Sound" | "SoundCueSheet" | "Video";

export interface AdvFieldMap {
  format: "moenotes.adv-field-map/1";
  commands: Record<string, string>;
  textAssetToPlayer: Record<string, string>;
}

export type PoolPartTuple = [string, string, number] | [string, string, number, number];

export interface PoolFileDescriptor {
  asset?: string;
  size?: number;
  stored?: number;
  parts?: PoolPartTuple[];
  motionIndex?: Record<string, PoolFileDescriptor>;
  motionNames?: string[];
}

export interface ModelPrefabMotionConfig {
  /** Path of the prefab entry inside the model manifest's files map (default: *.prefab.json). */
  prefabPath?: string;
  /** Inline core prefab object or pool descriptor of the core prefab. */
  corePrefab?: PoolFileDescriptor | Record<string, unknown>;
  motionIndex?: Record<string, PoolFileDescriptor>;
}

export type StoryPackKind = "template" | "model" | "story" | "shared";

export interface StoryPackItem {
  kind: StoryPackKind;
  path: string;
  size: number;
  sha256: string;
  modelId?: string;
  provides?: string[];
}

export interface StoryMediaMapPacks {
  version: 1;
  items: StoryPackItem[];
}

export interface StoryMediaMap {
  format: "moenotes.story-media-map/1";
  advId: number;
  asset: string;
  playbackMode: 0 | 1;
  master: Record<string, unknown>;
  resources: unknown[];
  models: Record<string, string>;
  storyModels: Record<string, string>;
  audioIndex: Record<string, string>;
  media: {
    frames: string | null;
    effects: string | null;
    postEffects: string | null;
    stills: string | null;
    talkWindows: string | null;
    chat: string | null;
    videos: string | null;
    crilips?: unknown;
  };
  stages: Record<string, PoolFileDescriptor>;
  baseTemplates: {
    sceneBase: PoolFileDescriptor;
    uiBase: PoolFileDescriptor;
    fontsByLang: Record<string, PoolFileDescriptor>;
  };
  commonMediaFiles: Record<string, PoolFileDescriptor>;
  overlay?: {
    hostKind: string;
    hostDoc?: PoolFileDescriptor;
    simpleUiByLang: Record<string, PoolFileDescriptor>;
    simpleFontsByLang: Record<string, PoolFileDescriptor>;
  };
  requires: {
    cubismCore: boolean;
    motionSync: boolean;
    baseCommands: string[];
  };
  titlesByLang: Partial<Record<StoryLanguageCode, string>>;
  chatStatusTextsByLang: Partial<Record<StoryLanguageCode, Record<string, string>>>;
  audio: boolean;
  audioFormat: string | null;
  /** S3: exact union of non-ignored Motion/MotionLoop MotionNames plus default motions for this episode. */
  neededMotions?: string[];
  /** S3: per-model core prefab / motionIndex descriptors when the model manifest does not embed them. */
  modelPrefabs?: Record<string, ModelPrefabMotionConfig>;
  /** Optional immutable MNPK/1 static packs containing wire blobs of this media map. */
  packs?: StoryMediaMapPacks;
  /** Per-language pool files (`ui/fonts/*.png`, `ui/simple/fonts/*.png`, `text.json`, ...) restored into language file groups. */
  languageFilesByLang?: Partial<Record<StoryLanguageCode, Record<string, PoolFileDescriptor>>>;
  /** Frozen Stage 1 `episode.json` descriptor matching the pool's font subsets and language closure. */
  episodeFile?: PoolFileDescriptor;
}

export type ScriptTableRows = Record<string, unknown>[] | { _allData?: Record<string, unknown>[]; allData?: Record<string, unknown>[] };

export interface ScriptTablesBundle {
  episode: ScriptTableRows;
  text: ScriptTableRows;
  sound: ScriptTableRows;
  soundCueSheet: ScriptTableRows;
  video: ScriptTableRows;
}

export interface StoryManifestDescriptor {
  asset: string;
  size: number;
}

export interface StoryManifest {
  format: "ournotes.story-manifest/2";
  root: "../";
  advId: number;
  asset: string;
  story: Record<string, unknown>;
  language: StoryLanguageCode;
  audio: boolean;
  audioFormat: string | null;
  fonts: "open";
  models: Record<string, string>;
  requires: {
    commands: string[];
    cubismCore: boolean;
    motionSync: boolean;
  };
  files: Record<string, unknown>;
  languages: Record<string, { files: Record<string, unknown> }>;
  externalFiles?: Record<string, string>;
  host?: {
    kind: string;
    doc: "host/host.json";
    ui: "ui/simple/ui.json";
  };
}

export interface AssembledStoryBundle {
  manifest: StoryManifest;
  virtualAssets: Map<string, Uint8Array>;
  episode?: Record<string, unknown>;
  story?: Record<string, unknown>;
  scene?: Record<string, unknown>;
}

export interface AssembleStoryInput {
  /** Omitted when `episodeDocument` supplies the pool's frozen runtime episode directly. */
  tables?: ScriptTablesBundle;
  /** Frozen runtime `episode.json` from the pool, kept byte-consistent with `fontsByLang`. */
  episodeDocument?: Record<string, unknown>;
  mediaMap: StoryMediaMap;
  advFieldMap?: AdvFieldMap;
  sceneBase: Record<string, unknown>;
  uiBase: Record<string, unknown>;
  stageDocs?: Record<string, unknown>;
  titlesByLang?: Partial<Record<StoryLanguageCode, string>>;
  chatStatusTextsByLang?: Partial<Record<StoryLanguageCode, Record<string, string>>>;
  fallbackMasterText?: Record<string, Partial<Record<string, string>>>;
  language?: StoryLanguageCode;
  /** Root URL for external pool video URLs when externalVideo is enabled. */
  assetBase?: string;
  externalVideo?: boolean;
  protocolVersion?: 1 | 2;
}

export interface StoryAssemblySession {
  src: string;
  fetch: typeof fetch;
  manifest: StoryManifest;
  virtualAssets?: Map<string, Uint8Array>;
  dispose: () => void;
}
