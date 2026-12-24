"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChartPlayer, LiveSettingsInput } from "ournotes-player";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { supportsWebPlayers } from "@/lib/browser/player-support";
import { useStageFullscreen } from "@/lib/browser/use-stage-fullscreen";
import { formatBytes } from "@/lib/format/bytes";
import { loadLiveSettings, offeredLiveSettings, saveLiveSettings } from "@/lib/music/chart-live-settings";
import { loadChartAssets } from "@/lib/music/chart-preview-client";
import { usePageLock } from "@/lib/overlay/page-lock";
import { customizeControls, type StageControls } from "@/components/tools/chart-player-controls";
import StageFrame, { StageMessage, StageProgress } from "@/components/tools/StageFrame";

type StageStatus =
  | { kind: "booting" }
  | { kind: "loading"; loaded: number; total: number }
  | { kind: "starting" }
  | { kind: "ready" }
  | { kind: "unsupported" }
  | { kind: "error"; missing: boolean; detail: string };

interface ChartStageProps {
  locale: AppLocale;
  manifestUrl: string;
  onPlayer?: (player: ChartPlayer | null) => void;
}

interface ViewerState {
  speed: number;
  music: boolean;
  se: boolean;
}

const UNLOCK_HINT_MS = 2500;

export default function ChartStage({ locale, manifestUrl, onPlayer }: ChartStageProps) {
  const onPlayerRef = useRef(onPlayer);
  onPlayerRef.current = onPlayer;
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const unlockRef = useRef<HTMLButtonElement>(null);
  const playerRef = useRef<ChartPlayer | null>(null);
  const controlsRef = useRef<StageControls | null>(null);
  const viewerRef = useRef<ViewerState>({ speed: 1, music: true, se: true });
  const unlockTimerRef = useRef(0);
  const [status, setStatus] = useState<StageStatus>({ kind: "booting" });
  const [attempt, setAttempt] = useState(0);
  const [locked, setLocked] = useState(false);
  const [unlockShown, setUnlockShown] = useState(false);
  const lockActive = locked && status.kind === "ready";
  const { fullscreen, toggle: toggleFullscreen } = useStageFullscreen(frameRef, lockActive);
  const fullscreenRef = useRef(fullscreen);

  const revealUnlock = useCallback(() => {
    setUnlockShown(true);
    window.clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = window.setTimeout(() => setUnlockShown(false), UNLOCK_HINT_MS);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!supportsWebPlayers()) {
      setStatus({ kind: "unsupported" });
      return;
    }
    const controller = new AbortController();
    let player: ChartPlayer | null = null;
    let controls: StageControls | null = null;
    const fail = (error: unknown) => {
      if (!controller.signal.aborted) setStatus(describeFailure(error));
    };
    setStatus({ kind: "booting" });
    loadChartAssets(manifestUrl, controller.signal, (loaded, total) => {
      if (!controller.signal.aborted) setStatus({ kind: "loading", loaded, total });
    })
      .then(async (assets) => {
        if (controller.signal.aborted) return null;
        const { ChartPlayer, LiveSettingsError } = await import("ournotes-player");
        if (controller.signal.aborted) return null;
        setStatus({ kind: "starting" });
        const create = (settings: LiveSettingsInput | null) => ChartPlayer.create(host, {
          assets,
          autoplay: true,
          signal: controller.signal,
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          lang: locale,
          settings,
          ...viewerRef.current,
        });
        const saved = loadLiveSettings();
        try {
          return await create(saved);
        } catch (error) {
          if (!(error instanceof LiveSettingsError) || controller.signal.aborted) throw error;
          const created = await create(null);
          const offered = offeredLiveSettings(created, saved);
          if (Object.keys(offered).length) void created.setSettings(offered).catch(() => undefined);
          return created;
        }
      })
      .then((created) => {
        if (!created) return;
        if (controller.signal.aborted) {
          void created.dispose();
          return;
        }
        player = created;
        created.addEventListener("error", (event) => fail(event.detail.error));
        created.addEventListener("settingschange", (event) => saveLiveSettings(created, event.detail.changed));
        controls = customizeControls(created, {
          lock: t(locale, "chartPreview3d.lock"),
          fullscreen: t(locale, "chartPreview3d.fullscreen"),
          exitFullscreen: t(locale, "chartPreview3d.exitFullscreen"),
        }, {
          onLock: () => setLocked(true),
          onFullscreen: toggleFullscreen,
        });
        controls.setFullscreen(fullscreenRef.current !== "off");
        playerRef.current = created;
        controlsRef.current = controls;
        setStatus({ kind: "ready" });
        onPlayerRef.current?.(created);
        created.root.focus({ preventScroll: true });
      }, fail);
    return () => {
      controller.abort();
      controls?.dispose();
      playerRef.current = null;
      onPlayerRef.current?.(null);
      controlsRef.current = null;
      if (player) {
        viewerRef.current = { speed: player.speed, music: player.music, se: player.se };
        void player.dispose();
      }
    };
  }, [manifestUrl, attempt, locale, toggleFullscreen]);

  useEffect(() => {
    fullscreenRef.current = fullscreen;
    controlsRef.current?.setFullscreen(fullscreen !== "off");
  }, [fullscreen]);

  useEffect(() => {
    const player = playerRef.current;
    player?.root.classList.toggle("locked", lockActive);
    if (lockActive) {
      unlockRef.current?.focus({ preventScroll: true });
      revealUnlock();
    } else {
      player?.root.focus({ preventScroll: true });
    }
  }, [lockActive, revealUnlock]);

  useEffect(() => () => window.clearTimeout(unlockTimerRef.current), []);

  usePageLock(lockActive ? "locked" : fullscreen === "off" ? "off" : "fullscreen", frameRef);

  return (
    <StageFrame
      frameRef={frameRef}
      label={t(locale, "chartPreview3d.stageLabel")}
      fullscreen={fullscreen}
      still={lockActive || fullscreen !== "off"}
    >
      <div ref={hostRef} className="absolute inset-0" inert={lockActive} />

      {lockActive && (
        <>
          <div className="absolute inset-0 z-20 touch-none" aria-hidden="true" onPointerDown={revealUnlock} />
          <button
            ref={unlockRef}
            type="button"
            onClick={() => setLocked(false)}
            onFocus={revealUnlock}
            className={`button bg-black/75 text-white button-small absolute bottom-2 right-2 z-30 hover:opacity-100 focus-visible:opacity-100 ${unlockShown ? "opacity-100" : "opacity-40"}`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            {t(locale, "chartPreview3d.unlock")}
          </button>
        </>
      )}

      {status.kind === "booting" && (
        <StageMessage>
          <SiriusLoader locale={locale} compact label={t(locale, "chartPreview3d.preparing")} />
        </StageMessage>
      )}

      {status.kind === "loading" && (
        <StageMessage>
          <SiriusLoader locale={locale} compact label={t(locale, "chartPreview3d.loading")} />
          {status.total > 0 && (
            <>
              <StageProgress label={t(locale, "chartPreview3d.loading")} value={status.loaded} max={status.total} />
              <p className="mt-2 font-mono text-caption text-white/80">{formatBytes(status.loaded)} / {formatBytes(status.total)}</p>
            </>
          )}
        </StageMessage>
      )}

      {(status.kind === "error" || status.kind === "unsupported") && (
        <StageMessage dim>
          <h3 className="text-subtitle text-white">
            {t(locale, status.kind === "unsupported" ? "chartPreview3d.unsupportedTitle" : "chartPreview3d.loadErrorTitle")}
          </h3>
          <p className="mt-2 max-w-md text-caption leading-6 text-white/80 sm:text-sm">
            {t(locale, status.kind === "unsupported"
              ? "chartPreview3d.unsupportedDescription"
              : status.missing ? "chartPreview3d.missingDescription" : "chartPreview3d.loadErrorDescription")}
          </p>
          {status.kind === "error" && (
            <>
              <p className="mt-2 max-w-md break-all font-mono text-caption text-white/80">{status.detail}</p>
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="button button-secondary mt-2"
              >
                {t(locale, "chartPreview3d.retry")}
              </button>
            </>
          )}
        </StageMessage>
      )}
    </StageFrame>
  );
}

function describeFailure(error: unknown): StageStatus {
  const detail = error instanceof Error ? error.message : String(error);
  // AssetStore reports a missing manifest as "<url>: HTTP 404".
  return { kind: "error", missing: /HTTP 404\b/.test(detail), detail };
}
