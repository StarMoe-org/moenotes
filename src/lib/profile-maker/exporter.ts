import { PROFILE_FONT_STACKS } from "@/lib/profile-maker/constants";
import type { ProfileImageLoader } from "@/lib/profile-maker/image-loader";
import { clearTextWrapCache, renderProfileDocument } from "@/lib/profile-maker/renderer";
import type {
  ProfileDocument,
  ProfileExportOptions,
  ProfileImageSourceRef,
} from "@/types/profile-maker";

export interface ProfileExportProgress {
  phase: "assets" | "encode";
  loaded: number;
  total: number;
}

export interface ProfileExportCallbacks {
  onProgress?: ((progress: ProfileExportProgress) => void) | undefined;
  signal?: AbortSignal | undefined;
}

export interface ProfileExportReport {
  failedUrls: string[];
}

export interface ProfileCopyPngResult {
  status: "copied" | "unsupported" | "failed";
  failedUrls: string[];
}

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

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Export aborted", "AbortError");
  }
}

/**
 * Preloads visible image layers (falling back gracefully when individual assets fail)
 * and renders the document onto an offscreen canvas at options.scale.
 */
export async function renderProfileToCanvasWithReport(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
  callbacks?: ProfileExportCallbacks,
): Promise<{ canvas: HTMLCanvasElement; failedUrls: string[] }> {
  const urls = new Set<string>();
  for (const layer of doc.layers) {
    if (!layer.visible || layer.kind !== "image") continue;
    const url = resolveImageUrl?.(layer.source) ?? layer.source.assetPath;
    if (url) urls.add(url);
  }

  const urlList = Array.from(urls);
  const failedUrls: string[] = [];
  const total = urlList.length;
  let loaded = 0;

  callbacks?.onProgress?.({ phase: "assets", loaded: 0, total });

  if (total > 0) {
    await Promise.allSettled(
      urlList.map((url) =>
        loader
          .load(url)
          .catch(() => {
            failedUrls.push(url);
          })
          .finally(() => {
            loaded += 1;
            callbacks?.onProgress?.({ phase: "assets", loaded, total });
          }),
      ),
    );
  }

  throwIfAborted(callbacks?.signal);
  await ensureDocumentFontsLoaded(doc);
  throwIfAborted(callbacks?.signal);

  callbacks?.onProgress?.({ phase: "encode", loaded: total, total });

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

  return { canvas, failedUrls };
}

export async function renderProfileToCanvas(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
  callbacks?: ProfileExportCallbacks,
): Promise<HTMLCanvasElement> {
  const { canvas } = await renderProfileToCanvasWithReport(
    doc,
    loader,
    options,
    resolveImageUrl,
    callbacks,
  );
  return canvas;
}

export async function exportProfilePngBlobWithReport(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
  callbacks?: ProfileExportCallbacks,
): Promise<{ blob: Blob; failedUrls: string[] }> {
  const { canvas, failedUrls } = await renderProfileToCanvasWithReport(
    doc,
    loader,
    options,
    resolveImageUrl,
    callbacks,
  );

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((encoded) => {
        if (encoded) {
          resolve(encoded);
        } else {
          reject(new Error("Failed to encode profile card as PNG."));
        }
      }, "image/png");
    });
    throwIfAborted(callbacks?.signal);
    return { blob, failedUrls };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function exportProfilePngBlob(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
  callbacks?: ProfileExportCallbacks,
): Promise<Blob> {
  const { blob } = await exportProfilePngBlobWithReport(
    doc,
    loader,
    options,
    resolveImageUrl,
    callbacks,
  );
  return blob;
}

export async function downloadProfilePng(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
  callbacks?: ProfileExportCallbacks,
): Promise<ProfileExportReport> {
  const { blob, failedUrls } = await exportProfilePngBlobWithReport(
    doc,
    loader,
    options,
    resolveImageUrl,
    callbacks,
  );
  const rawName = options.fileName?.trim() || sanitizeFileBaseName(doc.meta.title);
  const fileName = ensureFileExtension(rawName, ".png");
  triggerBlobDownload(blob, fileName);
  return { failedUrls };
}

export async function copyProfilePngToClipboard(
  doc: ProfileDocument,
  loader: ProfileImageLoader,
  options: ProfileExportOptions,
  resolveImageUrl?: (source: ProfileImageSourceRef) => string | null,
  callbacks?: ProfileExportCallbacks,
): Promise<ProfileCopyPngResult> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === "undefined"
  ) {
    return { status: "unsupported", failedUrls: [] };
  }

  // Start rendering inside the synchronous click turn and pass the Promise<Blob>
  // directly into ClipboardItem so Safari/WebKit keeps user activation valid.
  const blobTask = exportProfilePngBlobWithReport(
    doc,
    loader,
    options,
    resolveImageUrl,
    callbacks,
  );

  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": blobTask.then((result) => result.blob),
      }),
    ]);
    const result = await blobTask;
    return { status: "copied", failedUrls: result.failedUrls };
  } catch {
    try {
      const result = await blobTask;
      await navigator.clipboard.write([
        new ClipboardItem({
          "image/png": result.blob,
        }),
      ]);
      return { status: "copied", failedUrls: result.failedUrls };
    } catch {
      const settled = await blobTask.catch(() => null);
      return { status: "failed", failedUrls: settled?.failedUrls ?? [] };
    }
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
