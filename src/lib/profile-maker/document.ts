import {
  PROFILE_BASE_UNIT_HEIGHT,
  PROFILE_CANVAS_HEIGHT,
  PROFILE_CANVAS_WIDTH,
  PROFILE_DEFAULT_BACKGROUND_COLOR,
  PROFILE_DEFAULT_TEXT_FONT_SIZE,
  PROFILE_DEFAULT_TEXT_LINE_SPACING,
  PROFILE_ELEMENT_MAX_SCALE,
  PROFILE_ELEMENT_MIN_SCALE,
  PROFILE_MAX_ITEMS,
  PROFILE_MIN_VISIBLE_RATIO,
  PROFILE_PREVIEW_CORNER_RADIUS,
  getDefaultAspectRatioForAssetKind,
} from "./constants";
import {
  PROFILE_SCHEMA_VERSION,
  type ProfileAssetItem,
  type ProfileAssetKind,
  type ProfileCanvasConfig,
  type ProfileDocument,
  type ProfileDocumentMeta,
  type ProfileFontPreset,
  type ProfileImageLayer,
  type ProfileImageSourceRef,
  type ProfileLayer,
  type ProfileShapeKind,
  type ProfileShapeLayer,
  type ProfileTextAlign,
  type ProfileTextLayer,
} from "@/types/profile-maker";

const VALID_ASSET_KINDS = new Set<ProfileAssetKind>([
  "background",
  "member-card-full",
  "member-card-character",
  "member-card-background",
  "support-card",
  "character-sprite",
  "stamp",
  "degree",
  "band-logo",
  "frame-icon",
  "custom-local",
]);

const VALID_SHAPE_KINDS = new Set<ProfileShapeKind>([
  "circle",
  "square",
  "star",
  "heart",
  "speechBubble",
]);

const VALID_TEXT_ALIGNS = new Set<ProfileTextAlign>(["left", "center", "right"]);

const SHAPE_DEFAULT_NAMES: Readonly<Record<ProfileShapeKind, string>> = {
  circle: "Circle",
  square: "Square",
  star: "Star",
  heart: "Heart",
  speechBubble: "Speech Bubble",
};

let fallbackIdCounter = 0;

export function createProfileId(): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `profile-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid ${label}: expected a finite number`);
  }
  return normalizeZero(value);
}

function requirePositiveNumber(value: unknown, label: string): number {
  const num = requireFiniteNumber(value, label);
  if (num <= 0) {
    throw new Error(`Invalid ${label}: expected a positive number`);
  }
  return num;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid ${label}: expected a string`);
  }
  return value;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Invalid ${label}: expected a boolean`);
  }
  return value;
}

export function unityToWebPosition(
  unityX: number,
  unityY: number,
  w = PROFILE_CANVAS_WIDTH,
  h = PROFILE_CANVAS_HEIGHT,
): { x: number; y: number } {
  return {
    x: normalizeZero(w / 2 + unityX),
    y: normalizeZero(h / 2 - unityY),
  };
}

export function webToUnityPosition(
  webX: number,
  webY: number,
  w = PROFILE_CANVAS_WIDTH,
  h = PROFILE_CANVAS_HEIGHT,
): { x: number; y: number } {
  return {
    x: normalizeZero(webX - w / 2),
    y: normalizeZero(h / 2 - webY),
  };
}

export function unityToWebRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return normalizeZero(-deg);
}

export function webToUnityRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return normalizeZero(-deg);
}

export function createEmptyProfileDocument(
  title = "Untitled Profile",
  server?: string,
): ProfileDocument {
  const now = new Date().toISOString();
  const normalizedTitle = title.trim() || "Untitled Profile";
  const meta: ProfileDocumentMeta = {
    title: normalizedTitle,
    createdAt: now,
    updatedAt: now,
    ...(server !== undefined && server.length > 0 ? { server } : {}),
  };

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: createProfileId(),
    canvas: {
      width: PROFILE_CANVAS_WIDTH,
      height: PROFILE_CANVAS_HEIGHT,
      cornerRadius: PROFILE_PREVIEW_CORNER_RADIUS,
      backgroundColor: PROFILE_DEFAULT_BACKGROUND_COLOR,
    },
    layers: [],
    meta,
  };
}

export function computeBaseDimensionsForRatio(ratio: number): { width: number; height: number } {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  let height = PROFILE_BASE_UNIT_HEIGHT;
  let width = height * safeRatio;
  const maxInitialWidth = 680;
  const maxInitialHeight = 460;

  if (width > maxInitialWidth) {
    const shrink = maxInitialWidth / width;
    width *= shrink;
    height *= shrink;
  }
  if (height > maxInitialHeight) {
    const shrink = maxInitialHeight / height;
    width *= shrink;
    height *= shrink;
  }

  return {
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  };
}

export function createImageLayerFromAsset(
  asset: ProfileAssetItem,
  naturalSize?: { width: number; height: number },
): ProfileImageLayer {
  const naturalRatio =
    naturalSize &&
    Number.isFinite(naturalSize.width) &&
    Number.isFinite(naturalSize.height) &&
    naturalSize.width > 0 &&
    naturalSize.height > 0
      ? naturalSize.width / naturalSize.height
      : undefined;
  const ratio =
    naturalRatio ??
    (Number.isFinite(asset.defaultAspectRatio) && asset.defaultAspectRatio > 0
      ? asset.defaultAspectRatio
      : getDefaultAspectRatioForAssetKind(asset.assetKind));
  const { width: baseWidth, height: baseHeight } = computeBaseDimensionsForRatio(ratio);

  const source: ProfileImageSourceRef = {
    assetKind: asset.assetKind,
    assetId: asset.assetId,
    assetPath: asset.assetPath,
    ...(asset.variant !== undefined && asset.variant.length > 0 ? { variant: asset.variant } : {}),
  };

  return {
    id: createProfileId(),
    kind: "image",
    name: asset.name,
    x: PROFILE_CANVAS_WIDTH / 2,
    y: PROFILE_CANVAS_HEIGHT / 2,
    width: baseWidth,
    height: baseHeight,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    preserveAspectRatio: asset.preserveAspectRatio,
    source,
  };
}

export function createDefaultTextLayer(preset?: Partial<ProfileTextLayer>): ProfileTextLayer {
  const text = preset?.text ?? "Text";
  const derivedName = text.trim() ? text.trim().slice(0, 32) : "Text";

  return {
    id: preset?.id ?? createProfileId(),
    kind: "text",
    name: preset?.name ?? derivedName,
    x: preset?.x ?? PROFILE_CANVAS_WIDTH / 2,
    y: preset?.y ?? PROFILE_CANVAS_HEIGHT / 2,
    width: preset?.width ?? 360,
    height: preset?.height ?? 96,
    scaleX: preset?.scaleX ?? 1,
    scaleY: preset?.scaleY ?? 1,
    rotation: preset?.rotation ?? 0,
    opacity: preset?.opacity ?? 1,
    visible: preset?.visible ?? true,
    locked: preset?.locked ?? false,
    preserveAspectRatio: preset?.preserveAspectRatio ?? false,
    text,
    fontSize: preset?.fontSize ?? PROFILE_DEFAULT_TEXT_FONT_SIZE,
    lineSpacing: preset?.lineSpacing ?? PROFILE_DEFAULT_TEXT_LINE_SPACING,
    align: preset?.align ?? "center",
    fontPreset: preset?.fontPreset ?? 0,
    color: preset?.color ?? "#1f2937",
    outlineColor: preset?.outlineColor ?? "#ffffff",
    outlineThickness: preset?.outlineThickness ?? 0,
  };
}

export function createDefaultShapeLayer(shape: ProfileShapeKind): ProfileShapeLayer {
  return {
    id: createProfileId(),
    kind: "shape",
    name: SHAPE_DEFAULT_NAMES[shape],
    x: PROFILE_CANVAS_WIDTH / 2,
    y: PROFILE_CANVAS_HEIGHT / 2,
    width: 200,
    height: 200,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    preserveAspectRatio: shape !== "square" && shape !== "speechBubble",
    shape,
    fillColor: "#ff6b8b",
    outlineColor: "#1f2937",
    outlineThickness: 0,
  };
}

function isBackgroundLayer(layer: ProfileLayer): boolean {
  return (
    layer.kind === "image" &&
    (layer.source.assetKind === "background" || layer.source.assetKind === "member-card-background")
  );
}

export function ensureBackgroundFirst(layers: readonly ProfileLayer[]): ProfileLayer[] {
  const backgrounds: ProfileLayer[] = [];
  const foregrounds: ProfileLayer[] = [];
  for (const layer of layers) {
    if (isBackgroundLayer(layer)) {
      backgrounds.push(layer);
    } else {
      foregrounds.push(layer);
    }
  }
  return [...backgrounds, ...foregrounds];
}

export function clampLayerToCanvasVisible(
  layer: ProfileLayer,
  w = PROFILE_CANVAS_WIDTH,
  h = PROFILE_CANVAS_HEIGHT,
): ProfileLayer {
  const scaledW = Math.max(1, Math.abs(layer.width * layer.scaleX));
  const scaledH = Math.max(1, Math.abs(layer.height * layer.scaleY));
  const rad = (layer.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  const boxW = scaledW * cos + scaledH * sin;
  const boxH = scaledW * sin + scaledH * cos;

  const minVisibleW = Math.min(w, boxW * PROFILE_MIN_VISIBLE_RATIO);
  const minVisibleH = Math.min(h, boxH * PROFILE_MIN_VISIBLE_RATIO);

  const minX = minVisibleW - boxW / 2;
  const maxX = w - minVisibleW + boxW / 2;
  const minY = minVisibleH - boxH / 2;
  const maxY = h - minVisibleH + boxH / 2;

  const clampedX = normalizeZero(clamp(layer.x, minX, maxX));
  const clampedY = normalizeZero(clamp(layer.y, minY, maxY));

  if (clampedX === layer.x && clampedY === layer.y) {
    return layer;
  }

  return {
    ...layer,
    x: clampedX,
    y: clampedY,
  };
}

/**
 * Computes the patch that centers a layer on the canvas.
 */
export function computeCenterLayerPatch(
  canvas: Pick<ProfileCanvasConfig, "width" | "height">,
): { x: number; y: number } {
  return {
    x: Math.round((canvas.width / 2) * 100) / 100,
    y: Math.round((canvas.height / 2) * 100) / 100,
  };
}

/**
 * Computes the patch that scales and centers a layer to cover the entire canvas.
 */
export function computeFitCanvasCoverPatch(
  layer: Pick<ProfileLayer, "width" | "height" | "scaleX" | "scaleY" | "preserveAspectRatio">,
  canvas: Pick<ProfileCanvasConfig, "width" | "height">,
): { x: number; y: number; scaleX: number; scaleY: number } {
  const w = Math.max(1, layer.width);
  const h = Math.max(1, layer.height);
  const signX = layer.scaleX < 0 ? -1 : 1;
  const signY = layer.scaleY < 0 ? -1 : 1;
  const center = computeCenterLayerPatch(canvas);

  if (layer.preserveAspectRatio) {
    const uniform = clamp(
      Math.max(canvas.width / w, canvas.height / h),
      PROFILE_ELEMENT_MIN_SCALE,
      PROFILE_ELEMENT_MAX_SCALE,
    );
    const rounded = Math.round(uniform * 10000) / 10000;
    return {
      ...center,
      scaleX: rounded * signX,
      scaleY: rounded * signY,
    };
  }

  const sx = clamp(
    Math.round((canvas.width / w) * 10000) / 10000,
    PROFILE_ELEMENT_MIN_SCALE,
    PROFILE_ELEMENT_MAX_SCALE,
  );
  const sy = clamp(
    Math.round((canvas.height / h) * 10000) / 10000,
    PROFILE_ELEMENT_MIN_SCALE,
    PROFILE_ELEMENT_MAX_SCALE,
  );
  return {
    ...center,
    scaleX: sx * signX,
    scaleY: sy * signY,
  };
}

function normalizeCanvasConfig(raw: unknown): ProfileCanvasConfig {
  if (!isRecord(raw)) {
    throw new Error("Invalid canvas: expected an object");
  }
  const width = requirePositiveNumber(raw.width, "canvas.width");
  const height = requirePositiveNumber(raw.height, "canvas.height");

  let cornerRadius = PROFILE_PREVIEW_CORNER_RADIUS;
  if (raw.cornerRadius !== undefined) {
    cornerRadius = requireFiniteNumber(raw.cornerRadius, "canvas.cornerRadius");
    if (cornerRadius < 0) {
      throw new Error("Invalid canvas.cornerRadius: expected a non-negative number");
    }
  }

  let backgroundColor = PROFILE_DEFAULT_BACKGROUND_COLOR;
  if (raw.backgroundColor !== undefined) {
    backgroundColor = requireString(raw.backgroundColor, "canvas.backgroundColor");
  }

  return {
    width,
    height,
    cornerRadius,
    backgroundColor,
  };
}

function normalizeImageSource(raw: unknown, index: number): ProfileImageSourceRef {
  if (!isRecord(raw)) {
    throw new Error(`Invalid layers[${index}].source: expected an object`);
  }
  const assetKindRaw = requireString(raw.assetKind, `layers[${index}].source.assetKind`);
  if (!VALID_ASSET_KINDS.has(assetKindRaw as ProfileAssetKind)) {
    throw new Error(`Invalid layers[${index}].source.assetKind: ${assetKindRaw}`);
  }
  const assetId = raw.assetId;
  if (typeof assetId !== "string" && (typeof assetId !== "number" || !Number.isFinite(assetId))) {
    throw new Error(`Invalid layers[${index}].source.assetId: expected string or finite number`);
  }
  const assetPath = requireString(raw.assetPath, `layers[${index}].source.assetPath`);

  let variant: string | undefined;
  if (raw.variant !== undefined) {
    variant = requireString(raw.variant, `layers[${index}].source.variant`);
  }

  return {
    assetKind: assetKindRaw as ProfileAssetKind,
    assetId,
    assetPath,
    ...(variant !== undefined && variant.length > 0 ? { variant } : {}),
  };
}

function normalizeLayer(raw: unknown, index: number): ProfileLayer {
  if (!isRecord(raw)) {
    throw new Error(`Invalid layers[${index}]: expected an object`);
  }
  const id = requireString(raw.id, `layers[${index}].id`);
  if (id.length === 0) {
    throw new Error(`Invalid layers[${index}].id: expected a non-empty string`);
  }
  const kind = requireString(raw.kind, `layers[${index}].kind`);
  const name = requireString(raw.name, `layers[${index}].name`);
  const x = requireFiniteNumber(raw.x, `layers[${index}].x`);
  const y = requireFiniteNumber(raw.y, `layers[${index}].y`);
  const width = requirePositiveNumber(raw.width, `layers[${index}].width`);
  const height = requirePositiveNumber(raw.height, `layers[${index}].height`);
  const scaleX = requireFiniteNumber(raw.scaleX, `layers[${index}].scaleX`);
  const scaleY = requireFiniteNumber(raw.scaleY, `layers[${index}].scaleY`);
  const rotation = requireFiniteNumber(raw.rotation, `layers[${index}].rotation`);
  const opacity = clamp(requireFiniteNumber(raw.opacity, `layers[${index}].opacity`), 0, 1);
  const visible = requireBoolean(raw.visible, `layers[${index}].visible`);
  const locked = requireBoolean(raw.locked, `layers[${index}].locked`);
  const preserveAspectRatio = requireBoolean(
    raw.preserveAspectRatio,
    `layers[${index}].preserveAspectRatio`,
  );

  const base = {
    id,
    name,
    x,
    y,
    width,
    height,
    scaleX,
    scaleY,
    rotation,
    opacity,
    visible,
    locked,
    preserveAspectRatio,
  };

  if (kind === "image") {
    const source = normalizeImageSource(raw.source, index);
    let flipX: boolean | undefined;
    if (raw.flipX !== undefined) {
      flipX = requireBoolean(raw.flipX, `layers[${index}].flipX`);
    }
    let flipY: boolean | undefined;
    if (raw.flipY !== undefined) {
      flipY = requireBoolean(raw.flipY, `layers[${index}].flipY`);
    }
    return {
      ...base,
      kind: "image",
      source,
      ...(flipX !== undefined ? { flipX } : {}),
      ...(flipY !== undefined ? { flipY } : {}),
    };
  }

  if (kind === "text") {
    const text = requireString(raw.text, `layers[${index}].text`);
    const fontSize = requirePositiveNumber(raw.fontSize, `layers[${index}].fontSize`);
    const lineSpacing = requireFiniteNumber(raw.lineSpacing, `layers[${index}].lineSpacing`);
    const alignRaw = requireString(raw.align, `layers[${index}].align`);
    if (!VALID_TEXT_ALIGNS.has(alignRaw as ProfileTextAlign)) {
      throw new Error(`Invalid layers[${index}].align: ${alignRaw}`);
    }
    const fontPresetRaw = requireFiniteNumber(raw.fontPreset, `layers[${index}].fontPreset`);
    if (fontPresetRaw !== 0 && fontPresetRaw !== 1 && fontPresetRaw !== 2) {
      throw new Error(`Invalid layers[${index}].fontPreset: ${fontPresetRaw}`);
    }
    const color = requireString(raw.color, `layers[${index}].color`);
    const outlineColor = requireString(raw.outlineColor, `layers[${index}].outlineColor`);
    const outlineThickness = clamp(
      requireFiniteNumber(raw.outlineThickness, `layers[${index}].outlineThickness`),
      0,
      1,
    );

    return {
      ...base,
      kind: "text",
      text,
      fontSize,
      lineSpacing,
      align: alignRaw as ProfileTextAlign,
      fontPreset: fontPresetRaw as ProfileFontPreset,
      color,
      outlineColor,
      outlineThickness,
    };
  }

  if (kind === "shape") {
    const shapeRaw = requireString(raw.shape, `layers[${index}].shape`);
    if (!VALID_SHAPE_KINDS.has(shapeRaw as ProfileShapeKind)) {
      throw new Error(`Invalid layers[${index}].shape: ${shapeRaw}`);
    }
    const fillColor = requireString(raw.fillColor, `layers[${index}].fillColor`);
    const outlineColor = requireString(raw.outlineColor, `layers[${index}].outlineColor`);
    const outlineThickness = clamp(
      requireFiniteNumber(raw.outlineThickness, `layers[${index}].outlineThickness`),
      0,
      1,
    );

    return {
      ...base,
      kind: "shape",
      shape: shapeRaw as ProfileShapeKind,
      fillColor,
      outlineColor,
      outlineThickness,
    };
  }

  throw new Error(`Invalid layers[${index}].kind: ${kind}`);
}

function normalizeMeta(raw: unknown): ProfileDocumentMeta {
  const now = new Date().toISOString();
  if (raw === undefined) {
    return {
      title: "Untitled Profile",
      createdAt: now,
      updatedAt: now,
    };
  }
  if (!isRecord(raw)) {
    throw new Error("Invalid meta: expected an object");
  }
  const title =
    raw.title !== undefined ? requireString(raw.title, "meta.title") : "Untitled Profile";
  const createdAt = raw.createdAt !== undefined ? requireString(raw.createdAt, "meta.createdAt") : now;
  const updatedAt =
    raw.updatedAt !== undefined ? requireString(raw.updatedAt, "meta.updatedAt") : createdAt;

  let server: string | undefined;
  if (raw.server !== undefined) {
    server = requireString(raw.server, "meta.server");
  }

  return {
    title: title || "Untitled Profile",
    createdAt,
    updatedAt,
    ...(server !== undefined && server.length > 0 ? { server } : {}),
  };
}

export function normalizeProfileDocument(raw: unknown): ProfileDocument {
  if (!isRecord(raw)) {
    throw new Error("Invalid profile document: expected an object");
  }
  if (raw.schemaVersion !== PROFILE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported profile document schemaVersion: ${String(raw.schemaVersion)}`,
    );
  }
  if (!Array.isArray(raw.layers)) {
    throw new Error("Invalid profile document: layers must be an array");
  }
  if (raw.layers.length > PROFILE_MAX_ITEMS) {
    throw new Error(
      `Invalid profile document: layer count exceeds maximum (${PROFILE_MAX_ITEMS})`,
    );
  }

  const canvas = normalizeCanvasConfig(raw.canvas);
  const layers = raw.layers.map((layer, index) => normalizeLayer(layer, index));
  const id =
    typeof raw.id === "string" && raw.id.trim().length > 0 ? raw.id : createProfileId();
  const meta = normalizeMeta(raw.meta);

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id,
    canvas,
    layers,
    meta,
  };
}

export function serializeProfileDocument(doc: ProfileDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function parseProfileDocumentJson(jsonText: string): ProfileDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    throw new Error(
      `Invalid profile document JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return normalizeProfileDocument(parsed);
}
