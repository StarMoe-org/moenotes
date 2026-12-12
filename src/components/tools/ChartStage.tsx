"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { ChartPlayer, LiveSettingsInput } from "ournotes-player";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import {
  exitElementFullscreen,
  FULLSCREEN_CHANGE_EVENTS,
  getFullscreenElement,
  lockLandscape,
  requestElementFullscreen,
} from "@/lib/browser/fullscreen";
import { formatBytes } from "@/lib/format/bytes";
import { loadLiveSettings, offeredLiveSettings, saveLiveSettings } from "@/lib/music/chart-live-settings";
import { loadChartAssets } from "@/lib/music/chart-preview-client";
import { usePageLock } from "@/lib/overlay/page-lock";
import { customizeControls, type StageControls } from "@/components/tools/chart-player-controls";

type StageStatus =
  | { kind: "booting" }
  | { kind: "loading"; loaded: number; total: number }
  | { kind: "starting" }
  | { kind: "ready" }
  | { kind: "unsupported" }
  | { kind: "error"; missing: boolean; detail: string };

type FullscreenMode = "off" | "native" | "page";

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

const FRAME_CLASSES: Record<FullscreenMode, string> = {
  off: "overflow-hidden rounded-[2px] bg-black",
  native: "flex items-center justify-center bg-black",
  page: "fixed inset-0 z-[1000] m-0 flex items-center justify-center bg-black",
};
const PAGE_PADDING = "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
const FULLSCREEN_WIDTH = "min(100%, calc((100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom)) * 16 / 9))";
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
  const [fullscreen, setFullscreen] = useState<FullscreenMode>("off");
  const [locked, setLocked] = useState(false);
  const [unlockShown, setUnlockShown] = useState(false);
  const lockActive = locked && status.kind === "ready";
  const fullscreenRef = useRef(fullscreen);
  const lockedRef = useRef(lockActive);

  const toggleFullscreen = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    if (getFullscreenElement()) exitElementFullscreen();
    else if (fullscreenRef.current === "page") setFullscreen("off");
    else requestElementFullscreen(frame).catch(() => setFullscreen("page"));
  }, []);

  const revealUnlock = useCallback(() => {
    setUnlockShown(true);
    window.clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = window.setTimeout(() => setUnlockShown(false), UNLOCK_HINT_MS);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!supportsChartPlayer()) {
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
    const onChange = () => {
      const native = getFullscreenElement() === frameRef.current;
      if (native) lockLandscape();
      setFullscreen((mode) => (native ? "native" : mode === "native" ? "off" : mode));
    };
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onChange);
    return () => {
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onChange);
    };
  }, []);

  useEffect(() => {
    if (fullscreen !== "page") return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const viewport = meta?.content ?? "";
    if (meta && !viewport.includes("viewport-fit")) meta.content = `${viewport}, viewport-fit=cover`;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !lockedRef.current) setFullscreen("off");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (meta) meta.content = viewport;
    };
  }, [fullscreen]);

  const guardHistory = fullscreen === "page" || lockActive;
  useEffect(() => {
    if (!guardHistory) return;
    let pushed = false;
    const push = () => {
      window.history.pushState({ modal: true }, "");
      pushed = true;
    };
    const onPopState = () => {
      if (lockedRef.current) push();
      else setFullscreen((mode) => (mode === "page" ? "off" : mode));
    };
    if (!window.history.state?.modal) push();
    const raf = requestAnimationFrame(() => window.addEventListener("popstate", onPopState));
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("popstate", onPopState);
      if (pushed && window.history.state?.modal) window.history.back();
    };
  }, [guardHistory]);

  useEffect(() => {
    lockedRef.current = lockActive;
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

  const still = lockActive || fullscreen !== "off";
  return (
    <>
      {fullscreen === "page" && <div className="aspect-video w-full" aria-hidden="true" />}
      <div
        ref={frameRef}
        role="region"
        aria-label={t(locale, "chartPreview3d.stageLabel")}
        className={`${FRAME_CLASSES[fullscreen]} touch-manipulation [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] ${still ? "select-none" : ""}`}
        style={fullscreen === "page" ? { padding: PAGE_PADDING } : undefined}
      >
        <div className="relative aspect-video w-full" style={fullscreen === "off" ? undefined : { width: FULLSCREEN_WIDTH }}>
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
                  <div role="progressbar" aria-label={t(locale, "chartPreview3d.loading")} aria-valuemax={status.total} aria-valuenow={Math.min(status.loaded, status.total)} className="mt-2 h-1 w-48 max-w-full overflow-hidden bg-white/20">
                    <div className="h-full bg-primary" style={{ width: `${Math.min(100, Math.round((status.loaded / status.total) * 100))}%` }} />
                  </div>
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
        </div>
      </div>
    </>
  );
}

function StageMessage({ children, dim = false }: { children: ReactNode; dim?: boolean }) {
  return (
    <div className={`absolute inset-0 z-10 flex flex-col items-center justify-center-safe overflow-y-auto overscroll-contain p-2 text-center [&>*]:shrink-0 ${dim ? "bg-black/75" : ""}`}>
      {children}
    </div>
  );
}

function supportsChartPlayer(): boolean {
  if (typeof WebGL2RenderingContext === "undefined" || typeof AudioContext === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    // Browsers cap live WebGL contexts per page; release the probe right away.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

function describeFailure(error: unknown): StageStatus {
  const detail = error instanceof Error ? error.message : String(error);
  // AssetStore reports a missing manifest as "<url>: HTTP 404".
  return { kind: "error", missing: /HTTP 404\b/.test(detail), detail };
}
