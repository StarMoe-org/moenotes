import { PROFILE_FONT_STACKS } from "@/lib/profile-maker/constants";
import type { ProfileImageLoader } from "@/lib/profile-maker/image-loader";
import { clearTextWrapCache, renderProfileDocument } from "@/lib/profile-maker/renderer";
import type {
  ProfileDocument,
  ProfileExportOptions,
  ProfileImageSourceRef,
} from "@/types/profile-maker";

async function ensureDocumentFontsLoaded(doc: ProfileDocument): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document) || !document.fonts) {
    return;
  }

  const fontRequests = new Map<string, string>();
  for (const layer of doc.layers) {
    if (!layer.visible || layer.kind !== "text") continue;
    const stack = PROFILE_FONT_STACKS[layer.fontPreset] ?? PROFILE_FONT_STACKS[0];
    const fontSpec = `${Math.max(1, Math.round(layer.fontSize))}px ${stack}`;
    const existingText = fontRequests.get(fontSpec) ?? "";
    fontRequests.set(fontSpec, existingText + layer.text);
  }

  if (fontRequests.size > 0) {
    await Promise.allSettled(
      Array.from(fontRequests.entries(), ([fontSpec, text]) =>
        document.fonts.load(fontSpec, text || "Aa"),
      ),
    );
  }

  await document.fonts.ready;
  clearTextWrapCache();
}

function sanitizeFileBaseName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "profile-card";
}

function ensureFileExtension(fileName: string, extension: string): string {
  return fileName.toLowerCase().endsWith(extension.toLowerCase())
    ? fileName
    : `${fileName}${extension}`;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/**
 * Preloads all visible image layers and renders the document onto an offscreen canvas at options.scale.
 */
export async function renderProfileToCanvas(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
): Promise<HTMLCanvasElement> {
  const urls = new Set<string>();
  for (const layer of doc.layers) {
    if (!layer.visible || layer.kind !== "image") continue;
    const url = resolveImageUrl?.(layer.source) ?? layer.source.assetPath;
    if (url) urls.add(url);
  }

  if (urls.size > 0) {
    await Promise.all(Array.from(urls, (url) => loader.load(url)));
  }

  await ensureDocumentFontsLoaded(doc);

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(doc.canvas.width * options.scale));
  canvas.height = Math.max(1, Math.round(doc.canvas.height * options.scale));

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to create 2D rendering context for PNG export.");
  }

  renderProfileDocument(
    ctx,
    doc,
    (url) => loader.getCached(url),
    options.scale,
    {
      applyCornerRadius: options.applyCornerRadius,
      resolveImageUrl,
    },
  );

  return canvas;
}

export async function exportProfilePngBlob(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
): Promise<Blob> {
  const canvas = await renderProfileToCanvas(doc, loader, options, resolveImageUrl);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Failed to encode profile card as PNG."));
      }
    }, "image/png");
  });
}

export async function downloadProfilePng(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
): Promise<void> {
  const blob = await exportProfilePngBlob(doc, loader, options, resolveImageUrl);
  const rawName = options.fileName?.trim() || sanitizeFileBaseName(doc.meta.title);
  const fileName = ensureFileExtension(rawName, ".png");
  triggerBlobDownload(blob, fileName);
}

export async function copyProfilePngToClipboard(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }

  const blob = await exportProfilePngBlob(doc, loader, options, resolveImageUrl);
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": blob,
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

export function downloadTextFile(
  content: string,
  fileName: string,
  mimeType = "application/json;charset=utf-8",
): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, fileName);
}
