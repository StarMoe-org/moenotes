"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { StoryPlayer } from "ournotes-player/story";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import {
  exitElementFullscreen,
  FULLSCREEN_CHANGE_EVENTS,
  getFullscreenElement,
  isElementFullscreenAvailable,
  lockLandscape,
  requestElementFullscreen,
} from "@/lib/browser/fullscreen";
import { loadStoryRuntimes, storyPlayerFetch, type StoryRuntimes } from "@/lib/story/player-client";
import { isDirectStoryPoolEnabled, resolveDirectStorySource } from "@/lib/story/pool-direct";
import type { StoryLanguage, StorySiteRegion } from "@/lib/story/player-data";
import { formatStoryLoadingByteLabels, StoryLoadProgress } from "@/lib/story/load-progress";
import { loadStoryVolumes, storyPlayerVolumes } from "@/lib/story/player-settings";
import StoryControls from "@/components/tools/StoryControls";

type StageStatus =
  | { kind: "booting" }
  | { kind: "loading"; loaded: number; total: number }
  | { kind: "initializing" }
  | { kind: "ready" }
  | { kind: "unsupported" }
  | { kind: "refused"; detail: string }
  | { kind: "error"; detail: string };

interface StoryStageProps {
  locale: AppLocale;
  manifest: string;
  language: StoryLanguage;
  title: string;
  simple: boolean;
  nextEpisode: string | null;
  onNextEpisode: () => void;
  onReady?: (player: StoryPlayer, runtimes: StoryRuntimes) => void;
  region?: StorySiteRegion;
  advId?: number;
  fetchFn?: typeof fetch;
}

function storyAdvIdFromManifest(manifest: string): number | null {
  const match = /(?:^|\/)(\d+)\.json(?:$|[?#])/.exec(manifest);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export default function StoryStage({ locale, manifest, region, advId, fetchFn, language, title, simple, nextEpisode, onNextEpisode, onReady }: StoryStageProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<StageStatus>({ kind: "booting" });
  const [player, setPlayer] = useState<StoryPlayer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  const attachFrame = useCallback((node: HTMLDivElement | null) => {
    frameRef.current = node;
    setFrame(node);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!supportsWebGL2()) {
      setStatus({ kind: "unsupported" });
      return;
    }
    const controller = new AbortController();
    let created: StoryPlayer | null = null;
    // A language switch loads again with progress events: the stage's loading screen is for the first load only.
    let loaded = false;
    let sessionDisposable: { dispose(): void } | null = null;
    const directRequested = isDirectStoryPoolEnabled() && Boolean(advId ?? storyAdvIdFromManifest(manifest));
    const tracker = directRequested && !fetchFn
      ? new StoryLoadProgress({
          onUpdate: (update) => {
            if (loaded || controller.signal.aborted) return;
            if (update.phase === "initializing") setStatus({ kind: "initializing" });
            else setStatus({ kind: "loading", loaded: update.loaded, total: update.total });
          },
        })
      : null;
    setStatus({ kind: "booting" });
    (async () => {
      const runtimes = await loadStoryRuntimes();
      if (controller.signal.aborted) {
        tracker?.dispose();
        return;
      }
      const { StoryPlayer, StoryCommandError } = await import("ournotes-player/story");
      if (controller.signal.aborted) {
        tracker?.dispose();
        return;
      }
      setStatus({ kind: "loading", loaded: 0, total: 0 });
      try {
        let source: { src: string; fetch: typeof fetch };
        if (directRequested && !fetchFn) {
          // Direct browser pool path: Stage 2 media-map assembly straight from static pool + release CDNs.
          const resolvedAdvId = advId ?? storyAdvIdFromManifest(manifest);
          if (!resolvedAdvId) throw new Error(`Cannot determine advId from manifest: ${manifest}`);
          const directSession = await resolveDirectStorySource({
            advId: resolvedAdvId,
            region: region ?? "tw",
            language,
            signal: controller.signal,
            ...(tracker ? { progressTracker: tracker } : {}),
          });
          if (controller.signal.aborted) {
            directSession.dispose();
            tracker?.dispose();
            return;
          }
          sessionDisposable = directSession;
          source = { src: directSession.src, fetch: directSession.fetch };
        } else {
          source = { src: manifest, fetch: fetchFn ?? storyPlayerFetch };
        }
        if (controller.signal.aborted) {
          tracker?.dispose();
          return;
        }
        // Player byte progress for the direct path is already tracked byte-by-byte across packs + loose files
        // by `tracker`; forwarding AssetStore's file-count bytes here would double-count pack-served slices.
        tracker?.markPlayerLoadStarted();
        created = await StoryPlayer.create(host, {
          src: source.src,
          lang: language,
          controls: false,
          volumes: storyPlayerVolumes(loadStoryVolumes()),
          fetch: source.fetch,
          signal: controller.signal,
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          on: {
            progress: (event) => {
              if (loaded || controller.signal.aborted || tracker) return;
              const { loaded: nextLoaded, total: nextTotal } = event.detail;
              if (nextTotal > 0 && nextLoaded >= nextTotal) setStatus({ kind: "initializing" });
              else setStatus({ kind: "loading", loaded: nextLoaded, total: nextTotal });
            },
          },
        });
      } catch (error) {
        tracker?.dispose();
        if (controller.signal.aborted) return;
        const detail = error instanceof Error ? error.message : String(error);
        setStatus(error instanceof StoryCommandError ? { kind: "refused", detail } : { kind: "error", detail });
        return;
      }
      tracker?.markPlayerReady();
      if (controller.signal.aborted) {
        void created.dispose().catch(() => undefined);
        sessionDisposable?.dispose();
        sessionDisposable = null;
        return;
      }
      created.addEventListener("error", (event) => {
        if (!controller.signal.aborted) setStatus({ kind: "error", detail: event.detail.error instanceof Error ? event.detail.error.message : String(event.detail.error) });
      });
      loaded = true;
      setPlayer(created);
      setStatus({ kind: "ready" });
      onReady?.(created, runtimes);
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) setStatus({ kind: "error", detail: error instanceof Error ? error.message : String(error) });
    });
    return () => {
      controller.abort();
      tracker?.dispose();
      setPlayer(null);
      if (created) void created.dispose().catch(() => undefined);
      sessionDisposable?.dispose();
      sessionDisposable = null;
      host.replaceChildren();
    };
    // The language only matters for the first load (later changes are the player's); onReady may be a fresh closure.
  }, [manifest, region, advId, fetchFn, attempt]);

  useEffect(() => {
    setCanFullscreen(isElementFullscreenAvailable());
    const onChange = () => {
      const on = getFullscreenElement() === frameRef.current;
      if (on) lockLandscape();
      setFullscreen(on);
    };
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onChange);
    return () => {
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onChange);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const element = frameRef.current;
    if (!element) return;
    if (getFullscreenElement()) exitElementFullscreen();
    else void requestElementFullscreen(element).catch(() => undefined);
  }, []);

  return (
    <div
      ref={attachFrame}
      role="region"
      data-state={status.kind}
      aria-label={t(locale, "storyPlayer.stageLabel")}
      className={`overflow-hidden bg-black [container-type:inline-size] [-webkit-tap-highlight-color:transparent] ${fullscreen ? "" : "rounded-[2px]"}`}
    >
      <div
        className={`relative select-none ${fullscreen ? "h-screen w-screen" : "w-full"}`}
        style={fullscreen ? undefined : { height: "min(calc(100cqw * 6 / 13), 85vh)" }}
      >
        <div ref={hostRef} className="absolute inset-0" />

        {player && frame && status.kind === "ready" && (
          <StoryControls
            locale={locale}
            player={player}
            surface={frame}
            simple={simple}
            fullscreen={fullscreen}
            onFullscreen={canFullscreen ? toggleFullscreen : null}
            nextEpisode={nextEpisode}
            onNextEpisode={onNextEpisode}
          />
        )}

        {status.kind === "booting" && (
          <StageMessage>
            <SiriusLoader locale={locale} compact label={t(locale, "storyPlayer.preparing")} />
          </StageMessage>
        )}

        {status.kind === "initializing" && (
          <StageMessage>
            {title && <p className="max-w-md text-subtitle text-white">{title}</p>}
            <SiriusLoader locale={locale} compact label={t(locale, "storyPlayer.initializing")} />
            <div role="progressbar" aria-label={t(locale, "storyPlayer.initializing")} className="mx-auto mt-2 h-1 w-48 max-w-full overflow-hidden bg-white/20">
              <div className="h-full w-1/2 animate-pulse bg-primary" />
            </div>
          </StageMessage>
        )}

        {status.kind === "loading" && (
          <StageMessage>
            {title && <p className="max-w-md text-subtitle text-white">{title}</p>}
            <SiriusLoader locale={locale} compact label={t(locale, "storyPlayer.loading")} />
            {status.total > 0 ? (
              <>
                <div role="progressbar" aria-label={t(locale, "storyPlayer.loading")} aria-valuemax={status.total} aria-valuenow={Math.min(status.loaded, Math.max(0, status.total - 1))} className="mx-auto mt-2 h-1 w-48 max-w-full overflow-hidden bg-white/20">
                  <div className="h-full bg-primary transition-[width] duration-150 ease-out" style={{ width: `${Math.min(99.5, (status.loaded / status.total) * 100)}%` }} />
                </div>
                <p className="mt-2 font-mono text-caption text-white/80">{formatStoryLoadingByteLabels(status.loaded, status.total).join(" / ")}</p>
              </>
            ) : (
              <div role="progressbar" aria-label={t(locale, "storyPlayer.loading")} className="mx-auto mt-2 h-1 w-48 max-w-full overflow-hidden bg-white/20">
                <div className="h-full w-1/2 animate-pulse bg-primary" />
              </div>
            )}
          </StageMessage>
        )}

        {(status.kind === "error" || status.kind === "unsupported" || status.kind === "refused") && (
          <StageMessage>
            <h3 className="text-subtitle text-white">{t(locale, `storyPlayer.${status.kind}Title`)}</h3>
            <p className="mx-auto mt-2 max-w-md text-caption leading-6 text-white/80 sm:text-sm">{t(locale, `storyPlayer.${status.kind}Description`)}</p>
            {status.kind !== "unsupported" && <p className="mx-auto mt-2 max-w-md break-all font-mono text-caption text-white/80">{status.detail}</p>}
            {status.kind === "error" && (
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="button button-secondary mt-2"
              >
                {t(locale, "storyPlayer.retry")}
              </button>
            )}
          </StageMessage>
        )}
      </div>
    </div>
  );
}

function StageMessage({ children }: { children: ReactNode }) {
  return <div className="absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-black/85 p-2 text-center"><div className="min-w-0">{children}</div></div>;
}

function supportsWebGL2(): boolean {
  try {
    return typeof WebGL2RenderingContext !== "undefined" && Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}
