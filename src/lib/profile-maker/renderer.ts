import { PROFILE_FONT_STACKS } from "@/lib/profile-maker/constants";
import type { LoadedCanvasImage } from "@/lib/profile-maker/image-loader";
import { drawShapeLayer } from "@/lib/profile-maker/shapes";
import type {
  ProfileDocument,
  ProfileImageLayer,
  ProfileRenderOptions,
  ProfileTextLayer,
} from "@/types/profile-maker";

const CJK_OR_FULLWIDTH_CHAR =
  /[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef\uac00-\ud7af]/;
const MAX_TEXT_WRAP_CACHE = 512;
const textWrapCache = new Map<string, string[]>();

export function clearTextWrapCache(): void {
  textWrapCache.clear();
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function createRoundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): Path2D {
  const path = new Path2D();
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  path.moveTo(x + r, y);
  path.lineTo(x + width - r, y);
  path.arcTo(x + width, y, x + width, y + r, r);
  path.lineTo(x + width, y + height - r);
  path.arcTo(x + width, y + height, x + width - r, y + height, r);
  path.lineTo(x + r, y + height);
  path.arcTo(x, y + height, x, y + height - r, r);
  path.lineTo(x, y + r);
  path.arcTo(x, y, x + r, y, r);
  path.closePath();
  return path;
}

function tokenizeLineForWrap(paragraph: string): string[] {
  const tokens: string[] = [];
  let latinBuffer = "";

  for (const ch of Array.from(paragraph)) {
    if (ch === " " || ch === "\t" || CJK_OR_FULLWIDTH_CHAR.test(ch)) {
      if (latinBuffer.length > 0) {
        tokens.push(latinBuffer);
        latinBuffer = "";
      }
      tokens.push(ch);
    } else {
      latinBuffer += ch;
    }
  }

  if (latinBuffer.length > 0) {
    tokens.push(latinBuffer);
  }

  return tokens;
}

/**
 * Wraps text into lines within maxWidth, preserving explicit "\n" breaks
 * and breaking at Latin word boundaries or individual CJK characters.
 */
export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.replace(/\r\n?/g, "\n").split("\n");
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    return paragraphs;
  }

  const cacheKey = `${ctx.font}\0${maxWidth}\0${text}`;
  const cached = textWrapCache.get(cacheKey);
  if (cached) {
    textWrapCache.delete(cacheKey);
    textWrapCache.set(cacheKey, cached);
    return cached;
  }

  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    if (paragraph.length === 0) {
      lines.push("");
      continue;
    }

    const tokens = tokenizeLineForWrap(paragraph);
    let currentLine = "";

    const pushTokenByChar = (token: string): void => {
      for (const ch of Array.from(token)) {
        const candidate = currentLine + ch;
        if (currentLine.length === 0 || ctx.measureText(candidate).width <= maxWidth) {
          currentLine = candidate;
        } else {
          lines.push(currentLine);
          currentLine = ch;
        }
      }
    };

    for (const token of tokens) {
      if (currentLine.length === 0) {
        if (ctx.measureText(token).width <= maxWidth) {
          currentLine = token;
        } else {
          pushTokenByChar(token);
        }
        continue;
      }

      const candidate = currentLine + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      lines.push(currentLine.replace(/[ \t]+$/, ""));
      currentLine = "";

      if (token === " " || token === "\t") {
        continue;
      }

      if (ctx.measureText(token).width <= maxWidth) {
        currentLine = token;
      } else {
        pushTokenByChar(token);
      }
    }

    if (currentLine.length > 0) {
      lines.push(currentLine);
    }
  }

  const result = lines.length > 0 ? lines : [""];
  if (textWrapCache.size >= MAX_TEXT_WRAP_CACHE) {
    const oldestKey = textWrapCache.keys().next().value;
    if (oldestKey !== undefined) {
      textWrapCache.delete(oldestKey);
    }
  }
  textWrapCache.set(cacheKey, result);
  return result;
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ProfileImageLayer,
  resolveLoadedImage: (url: string) => LoadedCanvasImage | null,
  options?: ProfileRenderOptions,
): void {
  const flipX = layer.flipX ? -1 : 1;
  const flipY = layer.flipY ? -1 : 1;
  if (flipX !== 1 || flipY !== 1) {
    ctx.scale(flipX, flipY);
  }

  const url = options?.resolveImageUrl?.(layer.source) ?? layer.source.assetPath;
  if (!url) return;

  const loaded = resolveLoadedImage(url);
  if (!loaded) return;

  if (
    layer.preserveAspectRatio &&
    loaded.width > 0 &&
    loaded.height > 0 &&
    layer.width > 0 &&
    layer.height > 0
  ) {
    const boxRatio = layer.width / layer.height;
    const naturalRatio = loaded.width / loaded.height;
    if (Math.abs(boxRatio - naturalRatio) > 0.015) {
      let drawW = layer.width;
      let drawH = layer.width / naturalRatio;
      if (drawH > layer.height) {
        drawH = layer.height;
        drawW = layer.height * naturalRatio;
      }
      ctx.drawImage(loaded.bitmap, -drawW / 2, -drawH / 2, drawW, drawH);
      return;
    }
  }

  ctx.drawImage(loaded.bitmap, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
}

function drawTextLayer(ctx: CanvasRenderingContext2D, layer: ProfileTextLayer): void {
  const fontStack = PROFILE_FONT_STACKS[layer.fontPreset] ?? PROFILE_FONT_STACKS[0];
  ctx.font = `${layer.fontSize}px ${fontStack}`;
  ctx.textAlign = layer.align;
  ctx.textBaseline = "middle";

  const lines = wrapTextLines(ctx, layer.text, layer.width);
  const lineHeight = Math.max(1, layer.fontSize * 1.25 + layer.lineSpacing);
  const startY = -((lines.length - 1) * lineHeight) / 2;

  let anchorX = 0;
  if (layer.align === "left") {
    anchorX = -layer.width / 2;
  } else if (layer.align === "right") {
    anchorX = layer.width / 2;
  }

  if (Number.isFinite(layer.outlineThickness) && layer.outlineThickness > 0) {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.miterLimit = 2;
    ctx.lineWidth = layer.outlineThickness * layer.fontSize * 0.28;
    ctx.strokeStyle = layer.outlineColor;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line === undefined) continue;
      ctx.strokeText(line, anchorX, startY + i * lineHeight);
    }
  }

  ctx.fillStyle = layer.color;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) continue;
    ctx.fillText(line, anchorX, startY + i * lineHeight);
  }
}

/**
 * Pure 2D Canvas renderer shared between interactive preview and 1x/2x PNG export.
 */
export function renderProfileDocument(
  ctx: CanvasRenderingContext2D,
  doc: ProfileDocument,
  images: ReadonlyMap<string, LoadedCanvasImage> | ((url: string) => LoadedCanvasImage | null),
  scale = 1,
  options?: ProfileRenderOptions,
): void {
  const resolveLoadedImage =
    typeof images === "function"
      ? images
      : (url: string) => images.get(url) ?? null;

  const canvasWidth = doc.canvas.width * scale;
  const canvasHeight = doc.canvas.height * scale;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  try {
    if (options?.applyCornerRadius && doc.canvas.cornerRadius > 0) {
      const clipPath = createRoundedRectPath(
        0,
        0,
        canvasWidth,
        canvasHeight,
        doc.canvas.cornerRadius * scale,
      );
      ctx.clip(clipPath);
    }

    ctx.fillStyle = doc.canvas.backgroundColor;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    for (const layer of doc.layers) {
      if (!layer.visible) continue;

      ctx.save();
      try {
        ctx.globalAlpha = clamp(layer.opacity, 0, 1);
        ctx.translate(layer.x * scale, layer.y * scale);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        ctx.scale(layer.scaleX * scale, layer.scaleY * scale);

        if (layer.kind === "image") {
          drawImageLayer(ctx, layer, resolveLoadedImage, options);
        } else if (layer.kind === "shape") {
          drawShapeLayer(ctx, layer);
        } else {
          drawTextLayer(ctx, layer);
        }
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
}
