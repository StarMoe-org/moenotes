import {
  PROFILE_BASE_UNIT_HEIGHT,
  PROFILE_DEFAULT_TEXT_FONT_SIZE,
  PROFILE_DEFAULT_TEXT_LINE_SPACING,
  PROFILE_KIND_TO_SHAPE_CODE,
  PROFILE_MAX_ITEMS,
  PROFILE_SHAPE_CODE_TO_KIND,
  getDefaultAspectRatioForMasterType,
} from "./constants";
import {
  createEmptyProfileDocument,
  createProfileId,
  unityToWebPosition,
  unityToWebRotation,
  webToUnityPosition,
  webToUnityRotation,
} from "./document";
import type {
  ProfileAssetCatalog,
  ProfileAssetItem,
  ProfileAssetKind,
  ProfileDocument,
  ProfileFontPreset,
  ProfileImageLayer,
  ProfileLayer,
  ProfileServerAssetItem,
  ProfileServerCatalog,
  ProfileShapeKind,
  ProfileShapeLayer,
  ProfileTextAlign,
  ProfileTextLayer,
  ProfileUnityImportResult,
  UnityProfileCardItem,
  UnityProfileCardSaveData,
  UnityProfileCardShapeData,
  UnityProfileCardTextData,
  UnityRgbaColor,
} from "@/types/profile-maker";

const TEXT_ALIGN_CODE_TO_WEB: Readonly<Record<number, ProfileTextAlign>> = {
  257: "left",
  258: "center",
  259: "right",
};

const TEXT_ALIGN_WEB_TO_CODE: Readonly<Record<ProfileTextAlign, number>> = {
  left: 257,
  center: 258,
  right: 259,
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function toHexByte(channel01: number): string {
  const byte = Math.round(clamp01(channel01) * 255);
  return byte.toString(16).padStart(2, "0");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function unityColorToCss(color?: UnityRgbaColor): string {
  if (!color) return "#ffffff";
  const r = clamp01(color.r);
  const g = clamp01(color.g);
  const b = clamp01(color.b);
  const a = clamp01(color.a);

  if (Math.round(a * 255) >= 255) {
    return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  }

  const rByte = Math.round(r * 255);
  const gByte = Math.round(g * 255);
  const bByte = Math.round(b * 255);
  const alphaRounded = normalizeZero(Number(a.toFixed(4)));
  return `rgba(${rByte}, ${gByte}, ${bByte}, ${alphaRounded})`;
}

export function cssColorToUnity(cssColor: string): UnityRgbaColor {
  const trimmed = cssColor.trim().toLowerCase();
  if (trimmed === "transparent") {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const rHex = hex[0];
      const gHex = hex[1];
      const bHex = hex[2];
      const aHex = hex[3];
      if (rHex && gHex && bHex) {
        const r = Number.parseInt(rHex + rHex, 16) / 255;
        const g = Number.parseInt(gHex + gHex, 16) / 255;
        const b = Number.parseInt(bHex + bHex, 16) / 255;
        const a = aHex ? Number.parseInt(aHex + aHex, 16) / 255 : 1;
        if ([r, g, b, a].every(Number.isFinite)) {
          return { r, g, b, a };
        }
      }
    } else if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
      const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
      const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) {
        return { r, g, b, a };
      }
    }
  }

  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)(?:\s*[,/]\s*([+-]?\d*\.?\d+%?))?\s*\)$/,
  );
  if (rgbaMatch) {
    const rVal = Number(rgbaMatch[1]);
    const gVal = Number(rgbaMatch[2]);
    const bVal = Number(rgbaMatch[3]);
    const rawAlpha = rgbaMatch[4];
    let aVal = 1;
    if (rawAlpha !== undefined) {
      aVal = rawAlpha.endsWith("%") ? Number(rawAlpha.slice(0, -1)) / 100 : Number(rawAlpha);
    }
    if ([rVal, gVal, bVal, aVal].every(Number.isFinite)) {
      return {
        r: clamp01(rVal / 255),
        g: clamp01(gVal / 255),
        b: clamp01(bVal / 255),
        a: clamp01(aVal),
      };
    }
  }

  return { r: 1, g: 1, b: 1, a: 1 };
}

function getPreferredAssetKindsForMasterType(masterType?: number): ProfileAssetKind[] {
  switch (masterType) {
    case 1:
      return ["background", "member-card-background"];
    case 2:
      return ["member-card-full", "background"];
    case 3:
      return ["member-card-character", "character-sprite"];
    case 4:
      return ["support-card", "member-card-background"];
    case 12:
      return ["stamp"];
    case 13:
      return ["degree"];
    case 14:
      return ["band-logo"];
    case 15:
      return ["frame-icon"];
    case 16:
    case 17:
      return ["stamp", "degree", "band-logo", "frame-icon"];
    default:
      return [];
  }
}

function getMasterTypeForAssetKind(kind: ProfileAssetKind): number {
  switch (kind) {
    case "background":
      return 1;
    case "member-card-full":
      return 2;
    case "member-card-character":
    case "character-sprite":
      return 3;
    case "support-card":
    case "member-card-background":
      return 4;
    case "stamp":
      return 12;
    case "degree":
      return 13;
    case "band-logo":
      return 14;
    case "frame-icon":
      return 15;
    case "custom-local":
      return 0;
  }
}

function inferFallbackAssetKind(item: UnityProfileCardItem): ProfileAssetKind {
  const preferred = getPreferredAssetKindsForMasterType(item.meta?.masterType);
  const firstPreferred = preferred[0];
  if (firstPreferred) return firstPreferred;
  return "custom-local";
}

function flattenCatalogAssets(
  catalog?: ProfileAssetCatalog | ProfileServerCatalog,
  server?: string,
): ProfileAssetItem[] {
  if (!catalog) return [];
  const allItems: ProfileAssetItem[] = [];
  const categories = Object.values(catalog.categories) as Array<
    Array<ProfileAssetItem | ProfileServerAssetItem>
  >;
  for (const list of categories) {
    for (const item of list) {
      allItems.push(item);
    }
  }

  if (!server) return allItems;

  const preferred: ProfileAssetItem[] = [];
  const rest: ProfileAssetItem[] = [];
  for (const item of allItems) {
    const maybeServerItem = item as Partial<ProfileServerAssetItem>;
    if (Array.isArray(maybeServerItem.servers) && maybeServerItem.servers.includes(server as never)) {
      preferred.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...preferred, ...rest];
}

function matchCatalogAsset(
  item: UnityProfileCardItem,
  assets: readonly ProfileAssetItem[],
): ProfileAssetItem | null {
  if (assets.length === 0) return null;

  const contentData = item.contentData?.trim() ?? "";
  const thumbnailAddress = item.thumbnailAddress?.trim() ?? "";
  const masterId = item.meta?.masterId;
  const masterIdStr = masterId !== undefined && masterId !== "" ? String(masterId) : "";
  const preferredKinds = getPreferredAssetKindsForMasterType(item.meta?.masterType);

  let bestAsset: ProfileAssetItem | null = null;
  let bestScore = 0;

  for (const asset of assets) {
    let score = 0;

    if (contentData.length > 0) {
      if (
        asset.assetPath === contentData ||
        asset.key === contentData ||
        asset.imageUrl === contentData
      ) {
        score += 100;
      } else if (String(asset.assetId) === contentData) {
        score += 60;
      } else if (
        asset.assetPath.endsWith(contentData) ||
        asset.imageUrl.endsWith(contentData)
      ) {
        score += 45;
      }
    }

    if (thumbnailAddress.length > 0) {
      if (
        asset.thumbnailUrl === thumbnailAddress ||
        asset.assetPath === thumbnailAddress ||
        asset.imageUrl === thumbnailAddress ||
        asset.key === thumbnailAddress
      ) {
        score += 90;
      } else if (
        asset.thumbnailUrl.endsWith(thumbnailAddress) ||
        asset.assetPath.endsWith(thumbnailAddress)
      ) {
        score += 40;
      }
    }

    if (masterIdStr.length > 0 && String(asset.assetId) === masterIdStr) {
      score += 50;
    }

    if (score > 0 && preferredKinds.length > 0) {
      const kindIdx = preferredKinds.indexOf(asset.assetKind);
      if (kindIdx === 0) score += 20;
      else if (kindIdx > 0) score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      bestAsset = asset;
    }
  }

  return bestAsset;
}

function resolveUnityItemDimensions(
  item: UnityProfileCardItem,
  matchedAsset: ProfileAssetItem | null,
): { width: number; height: number } {
  if (
    typeof item.sizeDeltaX === "number" &&
    Number.isFinite(item.sizeDeltaX) &&
    item.sizeDeltaX > 0 &&
    typeof item.sizeDeltaY === "number" &&
    Number.isFinite(item.sizeDeltaY) &&
    item.sizeDeltaY > 0
  ) {
    return {
      width: item.sizeDeltaX,
      height: item.sizeDeltaY,
    };
  }

  const aspectRatio =
    typeof item.aspectRatio === "number" && Number.isFinite(item.aspectRatio) && item.aspectRatio > 0
      ? item.aspectRatio
      : matchedAsset && Number.isFinite(matchedAsset.defaultAspectRatio) && matchedAsset.defaultAspectRatio > 0
        ? matchedAsset.defaultAspectRatio
        : getDefaultAspectRatioForMasterType(item.meta?.masterType ?? 0);

  return {
    width: PROFILE_BASE_UNIT_HEIGHT * aspectRatio,
    height: PROFILE_BASE_UNIT_HEIGHT,
  };
}

function parseJsonSafe(rawText: string | undefined): { value: unknown; error?: string } {
  if (rawText === undefined || rawText.trim().length === 0) {
    return { value: null };
  }
  try {
    return { value: JSON.parse(rawText) };
  } catch (error) {
    return {
      value: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function importUnitySaveData(
  raw: unknown,
  catalog?: ProfileAssetCatalog | ProfileServerCatalog,
  server?: string,
): ProfileUnityImportResult {
  let parsedRaw = raw;
  if (typeof parsedRaw === "string") {
    try {
      parsedRaw = JSON.parse(parsedRaw);
    } catch (error) {
      throw new Error(
        `Invalid Unity profile card save data JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (!isRecord(parsedRaw) || !Array.isArray(parsedRaw.items)) {
    throw new Error("Invalid Unity profile card save data: expected an object with an items array");
  }

  const indexedItems = parsedRaw.items.map((entry, originalIndex) => ({
    item: entry as UnityProfileCardItem,
    originalIndex,
  }));

  indexedItems.sort((a, b) => {
    const idxA =
      typeof a.item?.siblingIndex === "number" && Number.isFinite(a.item.siblingIndex)
        ? a.item.siblingIndex
        : a.originalIndex;
    const idxB =
      typeof b.item?.siblingIndex === "number" && Number.isFinite(b.item.siblingIndex)
        ? b.item.siblingIndex
        : b.originalIndex;
    if (idxA !== idxB) return idxA - idxB;
    return a.originalIndex - b.originalIndex;
  });

  const catalogAssets = flattenCatalogAssets(catalog, server);
  const doc = createEmptyProfileDocument("Imported Profile", server);
  const warnings: string[] = [];
  const layers: ProfileLayer[] = [];

  for (const { item, originalIndex } of indexedItems) {
    if (layers.length >= PROFILE_MAX_ITEMS) {
      warnings.push(`Layer count truncated to maximum (${PROFILE_MAX_ITEMS})`);
      break;
    }
    if (!isRecord(item) || typeof item.itemType !== "string") {
      warnings.push(`Skipped malformed item at index ${originalIndex}`);
      continue;
    }

    const pos = unityToWebPosition(
      typeof item.position?.x === "number" && Number.isFinite(item.position.x) ? item.position.x : 0,
      typeof item.position?.y === "number" && Number.isFinite(item.position.y) ? item.position.y : 0,
      doc.canvas.width,
      doc.canvas.height,
    );
    const scaleX =
      typeof item.scale === "number" && Number.isFinite(item.scale) ? normalizeZero(item.scale) : 1;
    const scaleY =
      typeof item.scaleY === "number" && Number.isFinite(item.scaleY) && item.scaleY !== 0
        ? normalizeZero(item.scaleY)
        : scaleX;
    const rotation = unityToWebRotation(
      typeof item.rotation === "number" && Number.isFinite(item.rotation) ? item.rotation : 0,
    );
    const visible = typeof item.isVisible === "boolean" ? item.isVisible : true;
    const locked = typeof item.isLocked === "boolean" ? item.isLocked : false;
    const preserveAspectRatio =
      typeof item.preserveAspectRatio === "boolean" ? item.preserveAspectRatio : true;

    if (item.itemType === "Image") {
      const matchedAsset = matchCatalogAsset(item, catalogAssets);
      const { width, height } = resolveUnityItemDimensions(item, matchedAsset);

      if (!matchedAsset) {
        const refLabel =
          item.thumbnailAddress ??
          item.contentData ??
          (item.meta?.masterId !== undefined ? String(item.meta.masterId) : `item#${originalIndex}`);
        warnings.push(`Unresolved image asset: ${refLabel}`);
      }

      const fallbackKind = inferFallbackAssetKind(item);
      const fallbackPath = item.contentData ?? item.thumbnailAddress ?? "";
      const fallbackId =
        item.meta?.masterId !== undefined && item.meta.masterId !== ""
          ? item.meta.masterId
          : (item.thumbnailAddress ?? item.contentData ?? `unresolved-${originalIndex}`);

      const imageLayer: ProfileImageLayer = {
        id: createProfileId(),
        kind: "image",
        name: matchedAsset?.name ?? (item.thumbnailAddress || `Image ${layers.length + 1}`),
        x: pos.x,
        y: pos.y,
        width,
        height,
        scaleX,
        scaleY,
        rotation,
        opacity: 1,
        visible,
        locked,
        preserveAspectRatio: matchedAsset ? (item.preserveAspectRatio ?? matchedAsset.preserveAspectRatio) : preserveAspectRatio,
        source: matchedAsset
          ? {
              assetKind: matchedAsset.assetKind,
              assetId: matchedAsset.assetId,
              assetPath: matchedAsset.assetPath,
              ...(matchedAsset.variant !== undefined && matchedAsset.variant.length > 0
                ? { variant: matchedAsset.variant }
                : {}),
            }
          : {
              assetKind: fallbackKind,
              assetId: fallbackId,
              assetPath: fallbackPath,
            },
      };
      layers.push(imageLayer);
      continue;
    }

    if (item.itemType === "Text") {
      const { value: parsedText, error } = parseJsonSafe(item.contentData);
      if (error) {
        warnings.push(`Invalid text contentData at index ${originalIndex}: ${error}`);
      }
      const data: Partial<UnityProfileCardTextData> = isRecord(parsedText)
        ? (parsedText as Partial<UnityProfileCardTextData>)
        : { text: typeof item.contentData === "string" && !error ? item.contentData : "" };

      const text = typeof data.text === "string" ? data.text : "";
      const fontSize =
        typeof data.fontSize === "number" && Number.isFinite(data.fontSize) && data.fontSize > 0
          ? data.fontSize
          : PROFILE_DEFAULT_TEXT_FONT_SIZE;
      const lineSpacing =
        typeof data.lineSpacing === "number" && Number.isFinite(data.lineSpacing)
          ? data.lineSpacing
          : PROFILE_DEFAULT_TEXT_LINE_SPACING;
      const align: ProfileTextAlign =
        data.alignment !== undefined ? (TEXT_ALIGN_CODE_TO_WEB[data.alignment] ?? "center") : "center";
      const rawFontIndex =
        typeof data.fontIndex === "number" && Number.isFinite(data.fontIndex)
          ? Math.round(data.fontIndex)
          : 0;
      const fontPreset = Math.max(0, Math.min(2, rawFontIndex)) as ProfileFontPreset;
      const color = unityColorToCss(data.textColor);
      const outlineColor = data.outlineColor ? unityColorToCss(data.outlineColor) : "#000000";
      const outlineThickness =
        typeof data.outlineThickness === "number" && Number.isFinite(data.outlineThickness)
          ? clamp01(data.outlineThickness)
          : 0;

      const { width, height } = resolveUnityItemDimensions(item, null);
      const textLayer: ProfileTextLayer = {
        id: createProfileId(),
        kind: "text",
        name: text.trim() ? text.trim().slice(0, 32) : `Text ${layers.length + 1}`,
        x: pos.x,
        y: pos.y,
        width,
        height,
        scaleX,
        scaleY,
        rotation,
        opacity: 1,
        visible,
        locked,
        preserveAspectRatio,
        text,
        fontSize,
        lineSpacing,
        align,
        fontPreset,
        color,
        outlineColor,
        outlineThickness,
      };
      layers.push(textLayer);
      continue;
    }

    if (item.itemType === "Shape") {
      const { value: parsedShape, error } = parseJsonSafe(item.contentData);
      if (error) {
        warnings.push(`Invalid shape contentData at index ${originalIndex}: ${error}`);
      }
      const data: Partial<UnityProfileCardShapeData> = isRecord(parsedShape)
        ? (parsedShape as Partial<UnityProfileCardShapeData>)
        : {};

      const mappedShape =
        typeof data.type === "number" ? PROFILE_SHAPE_CODE_TO_KIND[data.type] : undefined;
      if (!mappedShape) {
        warnings.push(`Unknown shape code ${String(data.type)} at index ${originalIndex}; defaulted to circle`);
      }
      const shape: ProfileShapeKind = mappedShape ?? "circle";
      const fillColor = data.fill ? unityColorToCss(data.fill) : "#ffffff";
      const outlineColor = data.outline ? unityColorToCss(data.outline) : "#000000";
      const outlineThickness =
        typeof data.thickness === "number" && Number.isFinite(data.thickness)
          ? clamp01(data.thickness)
          : 0;

      const { width, height } = resolveUnityItemDimensions(item, null);
      const shapeLayer: ProfileShapeLayer = {
        id: createProfileId(),
        kind: "shape",
        name: shape,
        x: pos.x,
        y: pos.y,
        width,
        height,
        scaleX,
        scaleY,
        rotation,
        opacity: 1,
        visible,
        locked,
        preserveAspectRatio,
        shape,
        fillColor,
        outlineColor,
        outlineThickness,
      };
      layers.push(shapeLayer);
      continue;
    }

    warnings.push(`Unsupported Unity itemType "${String(item.itemType)}" at index ${originalIndex}`);
  }

  return {
    document: {
      ...doc,
      layers,
    },
    warnings,
  };
}

export function exportUnitySaveData(doc: ProfileDocument): UnityProfileCardSaveData {
  const items: UnityProfileCardItem[] = doc.layers.map((layer, siblingIndex) => {
    const position = webToUnityPosition(layer.x, layer.y, doc.canvas.width, doc.canvas.height);
    const scale = normalizeZero(layer.scaleX);
    const scaleY = normalizeZero(layer.scaleY);
    const rotation = webToUnityRotation(layer.rotation);
    const aspectRatio = layer.height > 0 ? layer.width / layer.height : 1;

    const baseItem = {
      position,
      scale,
      scaleY,
      rotation,
      siblingIndex,
      isLocked: layer.locked,
      isVisible: layer.visible,
      preserveAspectRatio: layer.preserveAspectRatio,
      aspectRatio,
      sizeDeltaX: layer.width,
      sizeDeltaY: layer.height,
    };

    if (layer.kind === "image") {
      return {
        ...baseItem,
        itemType: "Image",
        thumbnailAddress: layer.source.assetPath,
        contentData: layer.source.assetPath,
        meta: {
          masterType: getMasterTypeForAssetKind(layer.source.assetKind),
          masterId: layer.source.assetId,
        },
      };
    }

    if (layer.kind === "text") {
      const textData: UnityProfileCardTextData = {
        text: layer.text,
        fontSize: layer.fontSize,
        lineSpacing: layer.lineSpacing,
        alignment: TEXT_ALIGN_WEB_TO_CODE[layer.align],
        fontIndex: layer.fontPreset,
        textColor: cssColorToUnity(layer.color),
        outlineColor: cssColorToUnity(layer.outlineColor),
        outlineThickness: layer.outlineThickness,
      };
      return {
        ...baseItem,
        itemType: "Text",
        contentData: JSON.stringify(textData),
      };
    }

    const shapeData: UnityProfileCardShapeData = {
      type: PROFILE_KIND_TO_SHAPE_CODE[layer.shape],
      fill: cssColorToUnity(layer.fillColor),
      outline: cssColorToUnity(layer.outlineColor),
      thickness: layer.outlineThickness,
    };
    return {
      ...baseItem,
      itemType: "Shape",
      contentData: JSON.stringify(shapeData),
    };
  });

  return { items };
}
