"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import Modal from "@/components/shared/Modal";
import { SiriusIcon } from "@/components/shared/SiriusLoader";
import { copyImage, downloadFiles, imageFileName } from "@/lib/collectibles/image-client";

const frameShapes = { portrait: "aspect-[3/4]", square: "aspect-square", wide: "aspect-video", banner: "aspect-[7/3]" } as const;
export type GalleryShape = keyof typeof frameShapes;

export interface GalleryVideo {
  /** Parts in playback order; the last part loops back to the first. */
  parts: readonly string[];
  /** Shown before the first frame loads. */
  poster?: string | undefined;
}

export interface GalleryAsset {
  id: string;
  label: string;
  description?: string | undefined;
  /** The image URL; for a video asset, its first part. */
  url: string;
  /** When set, the asset is a video: `url` is its first part and the parts play as one looping preview. */
  video?: GalleryVideo | undefined;
  shape?: GalleryShape | undefined;
  downloadName?: string | undefined;
  transparent?: boolean | undefined;
  compact?: boolean | undefined;
}

export interface GalleryDownloadItem {
  url: string;
  fileName: string;
}

interface Props {
  locale: AppLocale;
  assets: readonly GalleryAsset[];
  shape?: GalleryShape | undefined;
  eager?: boolean | undefined;
  fallback?: ReactNode | undefined;
  children?: ReactNode | undefined;
}

const actionButton = "icon-button button-outline icon-button-small";
const checkIcon = <svg className="text-success" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>;

/** Builds download URLs and file names for single-file assets and multi-part gallery videos. */
export function buildAssetDownloadItems(
  asset: Pick<GalleryAsset, "id" | "url" | "video" | "downloadName">,
): GalleryDownloadItem[] {
  const parts = asset.video?.parts.length ? asset.video.parts : [asset.url];
  return parts.map((url, index) => {
    const fileName = asset.downloadName
      ? parts.length > 1
        ? asset.downloadName.replace(/(\.[^./]+)?$/, `-part-${index + 1}$1`)
        : asset.downloadName
      : imageFileName(url, `${asset.id}${parts.length > 1 ? `-part-${index + 1}` : ""}.${asset.video ? "mp4" : "png"}`);
    return { url, fileName };
  });
}

/** Picks the next non-failed part after `current` (wrapping around), or `null` when every part failed. */
export function nextPlayablePartIndex(
  current: number,
  total: number,
  failedParts: ReadonlySet<number>,
): number | null {
  if (total <= 0) return null;
  for (let offset = 1; offset <= total; offset += 1) {
    const candidate = (current + offset) % total;
    if (!failedParts.has(candidate)) return candidate;
  }
  return null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Plays a gallery video's parts back to back, looping to the first part after the last. Every part is mounted at
 * once so the next one buffers while the current part plays; inactive parts stay visually hidden without `display: none`
 * so browsers pre-decode the next segment cleanly.
 */
function GalleryVideoPlayer({
  parts,
  poster,
  playLabel,
  unavailableLabel,
  partLabel,
  controls = false,
  className = "h-full w-full object-cover object-top",
  onPartChange,
  onSuppressOverlayChange,
}: {
  parts: readonly string[];
  poster?: string | undefined;
  playLabel: string;
  unavailableLabel: string;
  partLabel?: ((partNumber: number, total: number) => string) | undefined;
  controls?: boolean | undefined;
  className?: string | undefined;
  onPartChange?: ((partIndex: number) => void) | undefined;
  onSuppressOverlayChange?: ((suppress: boolean) => void) | undefined;
}) {
  const [active, setActive] = useState(0);
  const [failedParts, setFailedParts] = useState<ReadonlySet<number>>(() => new Set());
  const [needsPlay, setNeedsPlay] = useState(() => prefersReducedMotion());
  const userInitiatedRef = useRef(false);
  const refs = useRef<(HTMLVideoElement | null)[]>([]);
  refs.current.length = parts.length;

  const playableIndices = useMemo(
    () => parts.map((_, partIndex) => partIndex).filter((partIndex) => !failedParts.has(partIndex)),
    [parts, failedParts],
  );
  const allFailed = parts.length > 0 && playableIndices.length === 0;
  const index = playableIndices.includes(active) ? active : (playableIndices[0] ?? 0);

  const markPartFailed = useCallback((partIndex: number) => {
    setFailedParts((prev) => {
      if (prev.has(partIndex)) return prev;
      const next = new Set(prev);
      next.add(partIndex);
      return next;
    });
  }, []);

  useEffect(() => {
    onPartChange?.(index);
  }, [index, onPartChange]);

  useEffect(() => {
    onSuppressOverlayChange?.(needsPlay || allFailed);
  }, [needsPlay, allFailed, onSuppressOverlayChange]);

  useEffect(() => {
    if (allFailed) return;
    const video = refs.current[index];
    if (!video) return;
    if (prefersReducedMotion() && !userInitiatedRef.current) {
      setNeedsPlay(true);
      return;
    }
    if (video.ended || (Number.isFinite(video.duration) && video.currentTime >= video.duration)) {
      video.currentTime = 0;
    }
    if (video.paused) {
      void video.play().then(() => setNeedsPlay(false)).catch(() => setNeedsPlay(true));
    }
  }, [index, allFailed, parts]);

  if (!parts.length) return null;
  if (allFailed) {
    return (
      <div
        className={controls
          ? "grid min-h-48 place-items-center bg-track p-6 text-center text-sm text-muted"
          : "grid h-full w-full place-items-center bg-track p-4 text-center text-caption text-muted"}
      >
        {unavailableLabel}
      </div>
    );
  }

  return (
    <div className={controls ? "w-full" : "relative h-full w-full"}>
      <div className={controls ? "relative w-full" : "relative h-full w-full"}>
        {parts.map((src, partIndex) => {
          const isCurrent = partIndex === index;
          return (
            <video
              key={`${src}:${partIndex}`}
              ref={(element) => {
                refs.current[partIndex] = element;
                // A media load that already errored before hydration does not fire a second error event.
                if (element?.error) markPartFailed(partIndex);
              }}
              src={src}
              poster={partIndex === 0 ? poster : undefined}
              muted
              playsInline
              preload="auto"
              loop={playableIndices.length === 1}
              controls={controls && isCurrent}
              tabIndex={isCurrent ? undefined : -1}
              aria-hidden={isCurrent ? undefined : true}
              className={isCurrent
                ? `relative z-[1] ${controls ? "" : "pointer-events-none "}${className}`
                : `pointer-events-none absolute inset-0 z-0 opacity-0 ${className}`}
              onPlay={() => {
                if (!isCurrent) return;
                userInitiatedRef.current = true;
                setNeedsPlay(false);
              }}
              onPause={(event) => {
                if (isCurrent && !event.currentTarget.ended) setNeedsPlay(true);
              }}
              onEnded={() => {
                if (!isCurrent) return;
                const nextIndex = nextPlayablePartIndex(index, parts.length, failedParts);
                if (nextIndex === null || nextIndex === index) return;
                const nextVideo = refs.current[nextIndex];
                if (nextVideo) {
                  nextVideo.currentTime = 0;
                  void nextVideo.play().then(() => setNeedsPlay(false)).catch(() => setNeedsPlay(true));
                }
                setActive(nextIndex);
              }}
              onError={() => markPartFailed(partIndex)}
            />
          );
        })}
        {needsPlay && !controls && (
          <button
            type="button"
            onClick={() => {
              userInitiatedRef.current = true;
              const video = refs.current[index];
              if (!video) return;
              void video.play().then(() => setNeedsPlay(false)).catch(() => setNeedsPlay(true));
            }}
            className="absolute left-1/2 top-1/2 z-10 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white"
            aria-label={playLabel}
          >
            <svg className="ml-0.5 h-7 w-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
          </button>
        )}
      </div>
      {controls && playableIndices.length > 1 && partLabel && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-divider bg-subtle px-3 py-2">
          {playableIndices.map((partIndex) => (
            <button
              key={partIndex}
              type="button"
              aria-pressed={partIndex === index}
              onClick={() => {
                userInitiatedRef.current = true;
                const target = refs.current[partIndex];
                if (partIndex === index) {
                  if (!target) return;
                  target.currentTime = 0;
                  void target.play().then(() => setNeedsPlay(false)).catch(() => setNeedsPlay(true));
                  return;
                }
                refs.current[index]?.pause();
                if (target) target.currentTime = 0;
                setActive(partIndex);
              }}
              className="filter-option"
            >
              {partLabel(partIndex + 1, parts.length)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AssetGallery({ locale, assets, shape = "portrait", eager = false, fallback = null, children }: Props) {
  const [activeId, setActiveId] = useState(assets[0]?.id);
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copying" | "image" | "link" | "error">("idle");
  const [activeVideoPart, setActiveVideoPart] = useState(0);
  const [suppressOverlay, setSuppressOverlay] = useState(false);

  const assetSignature = useMemo(() => assets.map((asset) => `${asset.id}:${asset.url}`).join("|"), [assets]);
  useEffect(() => {
    setFailedUrls(new Set());
  }, [assetSignature]);

  const availableAssets = useMemo(
    () => assets.filter((asset) => Boolean(asset.url) && !failedUrls.has(asset.url)),
    [assets, failedUrls],
  );
  const active = availableAssets.find((asset) => asset.id === activeId) ?? availableAssets[0];
  const activeVideoKey = active?.video ? active.video.parts.join("\0") : "";

  useEffect(() => {
    setCopyState("idle");
    setActiveVideoPart(0);
  }, [active?.id, activeVideoKey]);

  if (!active) return <>{fallback}</>;

  const markFailed = (url: string) => {
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const activeShape = active.shape ?? shape;
  const imageFitClass = active.compact
    ? "absolute inset-0 m-auto max-h-full max-w-full object-contain p-6 sm:p-8"
    : activeShape === "banner" || activeShape === "wide"
      ? "h-full w-full object-cover"
      : "h-full w-full object-cover object-top";

  const download = async () => {
    setDownloading(true);
    try {
      await downloadFiles(buildAssetDownloadItems(active));
    } finally {
      setDownloading(false);
    }
  };
  const copy = async () => {
    setCopyState("copying");
    if (active.video) {
      try {
        await navigator.clipboard.writeText(active.video.parts.join("\n"));
        setCopyState("link");
      } catch {
        setCopyState("error");
      }
    } else {
      setCopyState(await copyImage(active.url));
    }
    window.setTimeout(() => setCopyState("idle"), 1800);
  };
  const copyBaseLabel = t(locale, active.video ? "cards.assets.copyVideo" : "cards.assets.copyImage");
  const copyLabel = copyState === "image" || copyState === "link" || copyState === "error"
    ? t(locale, `cards.assets.copyStates.${copyState === "link" && active.video ? "videoLink" : copyState}`)
    : copyBaseLabel;
  const originalUrl = active.video?.parts[activeVideoPart] ?? active.url;

  const frameClass = `group relative block w-full overflow-hidden rounded border border-divider bg-hover ${frameShapes[activeShape]} ${active.transparent ? "transparency-grid" : ""}`;
  const overlay = (
    <span className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/10" aria-hidden="true">
      <svg className="h-8 w-8 text-white opacity-0 transition group-hover:opacity-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m4-3H6" /></svg>
    </span>
  );

  return (
    <div className="flex w-full flex-col gap-3">
      {active.video ? (
        <div className={frameClass}>
          {open ? (
            active.video.poster ? (
              <img className={imageFitClass} src={active.video.poster} alt={active.label} decoding="async" />
            ) : null
          ) : (
            <GalleryVideoPlayer
              key={activeVideoKey}
              parts={active.video.parts}
              poster={active.video.poster}
              playLabel={t(locale, "lightbox.play")}
              unavailableLabel={t(locale, "cards.assets.videoUnavailable")}
              onPartChange={setActiveVideoPart}
              onSuppressOverlayChange={setSuppressOverlay}
            />
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="absolute inset-0 z-[2]"
            aria-label={t(locale, "lightbox.open", { name: active.label })}
          >
            {!suppressOverlay && overlay}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={frameClass}
          aria-label={t(locale, "lightbox.open", { name: active.label })}
        >
          <img
            className={imageFitClass}
            src={active.url}
            alt={active.label}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            onError={() => markFailed(active.url)}
          />
          {overlay}
        </button>
      )}
      {availableAssets.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t(locale, "lightbox.images")}>
          {availableAssets.map((asset) => (
            <button key={asset.id} type="button" aria-pressed={asset.id === active.id} onClick={() => setActiveId(asset.id)} className="filter-option">
              {asset.label}
            </button>
          ))}
        </div>
      )}
      {active.description && <p className="text-caption text-muted">{active.description}</p>}
      {children}

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={active.label}
        closeLabel={t(locale, "actions.close")}
        size={active.compact ? "sm" : "md"}
        headerActions={
          <>
            <a
              href={originalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={actionButton}
              aria-label={t(locale, "cards.assets.openOriginal")}
              title={t(locale, "cards.assets.openOriginal")}
            >
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
            </a>
            <button type="button" onClick={download} disabled={downloading} className={actionButton} aria-label={t(locale, "lightbox.download")} title={t(locale, "lightbox.download")}>
              {downloading ? <SiriusIcon className="" /> : (
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
              )}
            </button>
            <button type="button" onClick={copy} disabled={copyState === "copying"} className={actionButton} aria-label={copyBaseLabel} title={copyLabel}>
              {copyState === "copying" ? <SiriusIcon className="" /> : copyState === "image" || copyState === "link" ? checkIcon : copyState === "error" ? (
                <svg className="text-error" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              ) : (
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
              )}
            </button>
          </>
        }
      >
        <div className={`w-full overflow-hidden rounded border border-divider ${active.video ? "bg-black" : active.transparent ? "transparency-grid bg-track" : "bg-subtle"}`}>
          {active.video ? (
            <GalleryVideoPlayer
              key={`modal:${activeVideoKey}`}
              parts={active.video.parts}
              poster={active.video.poster}
              playLabel={t(locale, "lightbox.play")}
              unavailableLabel={t(locale, "cards.assets.videoUnavailable")}
              partLabel={(partNumber) => t(locale, "cards.assets.videoPart", { index: partNumber })}
              controls
              className="mx-auto max-h-[65vh] w-full object-contain"
              onPartChange={setActiveVideoPart}
            />
          ) : (
            <img className="mx-auto max-h-[65vh] w-full object-contain" src={active.url} alt={active.label} />
          )}
        </div>
      </Modal>
    </div>
  );
}
