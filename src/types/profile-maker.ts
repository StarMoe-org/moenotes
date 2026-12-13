import type { GameServer } from "@/config/servers";

export const PROFILE_SCHEMA_VERSION = 1 as const;

export type ProfileLayerKind = "image" | "text" | "shape";

export type ProfileAssetKind =
  | "background"
  | "member-card-full"
  | "member-card-character"
  | "member-card-background"
  | "support-card"
  | "character-sprite"
  | "stamp"
  | "degree"
  | "band-logo"
  | "frame-icon"
  | "custom-local";

export type ProfileShapeKind =
  | "circle"
  | "square"
  | "star"
  | "heart"
  | "speechBubble";

export type ProfileTextAlign = "left" | "center" | "right";
export type ProfileFontPreset = 0 | 1 | 2;
export type ProfileExportScale = 1 | 2;

export interface ProfileCanvasConfig {
  /** Logical width in reference pixels (default 1224). */
  width: number;
  /** Logical height in reference pixels (default 688). */
  height: number;
  /** Preview card corner radius in reference pixels (default 20). */
  cornerRadius: number;
  /** Fallback solid fill behind all layers (CSS color, default "#ffffff"). */
  backgroundColor: string;
}

export interface ProfileLayerBase {
  id: string;
  kind: ProfileLayerKind;
  name: string;
  /** Center X relative to canvas top-left (default center = 612). */
  x: number;
  /** Center Y relative to canvas top-left (default center = 344). */
  y: number;
  /** Unscaled base width in logical canvas px. */
  width: number;
  /** Unscaled base height in logical canvas px. */
  height: number;
  scaleX: number;
  scaleY: number;
  /** Clockwise rotation in degrees (Web Canvas convention; -unityRotation). */
  rotation: number;
  /** Layer opacity in [0, 1]. */
  opacity: number;
  visible: boolean;
  locked: boolean;
  preserveAspectRatio: boolean;
}

export interface ProfileImageSourceRef {
  assetKind: ProfileAssetKind;
  /** MasterData ID, band ID, or local custom key for re-resolution. */
  assetId: number | string;
  /** Resolved logical MasterData asset path or "/assets/..." static path. */
  assetPath: string;
  /** Optional variant tag (e.g. "white" for white band logo). */
  variant?: string | undefined;
}

export interface ProfileImageLayer extends ProfileLayerBase {
  kind: "image";
  source: ProfileImageSourceRef;
  flipX?: boolean | undefined;
  flipY?: boolean | undefined;
}

export interface ProfileTextLayer extends ProfileLayerBase {
  kind: "text";
  text: string;
  fontSize: number;
  /** Additional line spacing in px (0 = standard lineHeight ~1.25x). */
  lineSpacing: number;
  align: ProfileTextAlign;
  fontPreset: ProfileFontPreset;
  color: string;
  outlineColor: string;
  /** Normalized outline thickness in [0, 1]. */
  outlineThickness: number;
}

export interface ProfileShapeLayer extends ProfileLayerBase {
  kind: "shape";
  shape: ProfileShapeKind;
  fillColor: string;
  outlineColor: string;
  /** Normalized outline thickness in [0, 1]. */
  outlineThickness: number;
}

export type ProfileLayer = ProfileImageLayer | ProfileTextLayer | ProfileShapeLayer;

export interface ProfileDocumentMeta {
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Optional server hint used when resolving locale-dependent assets. */
  server?: string | undefined;
}

export interface ProfileDocument {
  schemaVersion: typeof PROFILE_SCHEMA_VERSION;
  id: string;
  canvas: ProfileCanvasConfig;
  /** Ordered bottom-to-top (index 0 renders first at bottom). */
  layers: ProfileLayer[];
  meta: ProfileDocumentMeta;
}

export interface ProfileAssetItem {
  key: string;
  assetKind: ProfileAssetKind;
  assetId: number | string;
  name: string;
  assetPath: string;
  imageUrl: string;
  thumbnailUrl: string;
  defaultAspectRatio: number;
  preserveAspectRatio: boolean;
  characterIds?: number[] | undefined;
  bandIds?: number[] | undefined;
  searchText: string;
  variant?: string | undefined;
}

export type ProfileAssetCategoryId =
  | "backgrounds"
  | "member-characters"
  | "member-cards"
  | "support-cards"
  | "character-sprites"
  | "stamps"
  | "degrees"
  | "band-logos";

export interface ProfileAssetCatalog {
  categories: Record<ProfileAssetCategoryId, ProfileAssetItem[]>;
}

export interface ProfileServerAssetItem extends ProfileAssetItem {
  servers: GameServer[];
}

export interface ProfileCharacterFilterOption {
  id: number;
  name: string;
  bandId: number;
  color: string;
  servers: GameServer[];
}

export interface ProfileBandFilterOption {
  id: number;
  name: string;
  color: string;
  servers: GameServer[];
}

export interface ProfileServerCatalog {
  categories: Record<ProfileAssetCategoryId, ProfileServerAssetItem[]>;
  characters: ProfileCharacterFilterOption[];
  bands: ProfileBandFilterOption[];
}

export interface ProfileRenderOptions {
  applyCornerRadius?: boolean | undefined;
  resolveImageUrl?: ((source: ProfileImageSourceRef) => string | null) | undefined;
}

export interface ProfileExportOptions {
  scale: ProfileExportScale;
  applyCornerRadius: boolean;
  fileName?: string | undefined;
}

export interface ProfileViewportState {
  zoom: number;
  panX: number;
  panY: number;
  showCornerMask: boolean;
  snapAngles: boolean;
}

export interface ProfileEditorSnapshot {
  document: ProfileDocument;
  selectedLayerId: string | null;
}

export interface ProfileEditorState extends ProfileEditorSnapshot {
  undoStack: ProfileEditorSnapshot[];
  redoStack: ProfileEditorSnapshot[];
  viewport: ProfileViewportState;
  isPreviewMode: boolean;
  dirty: boolean;
}

export interface ProfileEditorActions {
  selectLayer: (id: string | null) => void;
  addImageLayer: (asset: ProfileAssetItem, naturalSize?: { width: number; height: number }) => void;
  addTextLayer: (preset?: Partial<ProfileTextLayer>) => void;
  addShapeLayer: (shape: ProfileShapeKind) => void;
  duplicateLayer: (id: string) => void;
  removeLayer: (id: string) => void;
  /** Live update during drag/slider without pushing undo entry. */
  previewLayerPatch: (id: string, patch: Partial<ProfileLayer>, markDirty?: boolean) => void;
  /** Commit final state and push a single undo entry (MaxHistory = 50). */
  commitLayerPatch: (
    id: string,
    patch: Partial<ProfileLayer>,
    baseSnapshot?: ProfileEditorSnapshot,
  ) => void;
  reorderLayers: (fromIndex: number, toIndex: number) => void;
  moveLayerStep: (id: string, direction: "front" | "back" | "forward" | "backward") => void;
  toggleLayerVisibility: (id: string) => void;
  toggleLayerLock: (id: string) => void;
  showAllLayers: () => void;
  unlockAllLayers: () => void;
  undo: () => void;
  redo: () => void;
  replaceDocument: (doc: ProfileDocument, resetHistory?: boolean) => void;
  resetCanvas: () => void;
}

export interface UnityRgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface UnityVector2 {
  x: number;
  y: number;
}

export interface UnityProfileCardTextData {
  text: string;
  fontSize?: number | undefined;
  lineSpacing?: number | undefined;
  alignment?: number | undefined;
  fontIndex?: number | undefined;
  textColor?: UnityRgbaColor | undefined;
  outlineColor?: UnityRgbaColor | undefined;
  outlineThickness?: number | undefined;
}

export interface UnityProfileCardShapeData {
  type: number;
  fill?: UnityRgbaColor | undefined;
  outline?: UnityRgbaColor | undefined;
  thickness?: number | undefined;
}

export interface UnityProfileCardItemMeta {
  masterType?: number | undefined;
  masterId?: number | string | undefined;
}

export interface UnityProfileCardItem {
  itemType: "Image" | "Text" | "Shape";
  thumbnailAddress?: string | undefined;
  contentData?: string | undefined;
  position?: UnityVector2 | undefined;
  scale?: number | undefined;
  scaleY?: number | undefined;
  rotation?: number | undefined;
  siblingIndex?: number | undefined;
  isLocked?: boolean | undefined;
  isVisible?: boolean | undefined;
  preserveAspectRatio?: boolean | undefined;
  aspectRatio?: number | undefined;
  sizeDeltaX?: number | undefined;
  sizeDeltaY?: number | undefined;
  meta?: UnityProfileCardItemMeta | undefined;
}

export interface UnityProfileCardSaveData {
  items: UnityProfileCardItem[];
}

export interface ProfileUnityImportResult {
  document: ProfileDocument;
  warnings: string[];
}
