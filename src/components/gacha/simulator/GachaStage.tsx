"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import type { AppLocale } from "@/config/locales";
import { storageKeys } from "@/config/storage";
import { t } from "@/i18n";
import BannerImage from "@/components/shared/BannerImage";
import { Icon } from "@/components/shared/icons";
import { FullscreenIcon, SpeakerIcon } from "@/components/tools/story-icons";
import { exitElementFullscreen, FULLSCREEN_CHANGE_EVENTS, getFullscreenElement, isElementFullscreenAvailable, lockLandscape, requestElementFullscreen } from "@/lib/browser/fullscreen";
import { finishMessage, muteMessage, playMessage, readStageMessage, type StagePhase, type StageRequest } from "@/lib/gacha/stage-protocol";
import { useOverlayLayer } from "@/lib/overlay/use-overlay-layer";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

interface Props {
  locale: AppLocale;
  url: URL;
  /** The draw to play; null closes the stage. The page stays loaded, so the next draw starts at once. */
  request: StageRequest | null;
  title: string;
  bannerSrc: string;
  /** The draw's result, shown when the animation is over. */
  children: ReactNode;
  onClose: () => void;
  onAgain: () => void;
}

interface Playback {
  request: string;
  phase: StagePhase;
  progress: number;
  revealed: number;
  total: number;
}

const START_TIMEOUT_MS = 45_000;
const NOT_STARTED: Playback = { request: "", phase: "loading", progress: 0, revealed: 0, total: 0 };

export default function GachaStage({ locale, url, request, title, bannerSrc, children, onClose, onAgain }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const requestRef = useRef(request);
  const mutedRef = useRef(false);
  const aliveRef = useRef(false);
  const [wanted, setWanted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [alive, setAlive] = useState(false);
  const [engineProgress, setEngineProgress] = useState(0);
  const [engineReady, setEngineReady] = useState(false);
  const [playback, setPlayback] = useState(NOT_STARTED);
  const [failure, setFailure] = useState<{ engine: boolean; detail: string } | null>(null);
  const [muted, setMuted] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const open = request !== null;
  useOverlayLayer("gacha-stage", open, onClose);

  const post = useCallback((message: object) => {
    if (aliveRef.current) frameRef.current?.contentWindow?.postMessage(message, url.origin);
  }, [url]);

  useEffect(() => {
    const saved = safeGetLocalStorage(storageKeys.gachaStageMuted) === "1";
    mutedRef.current = saved;
    setMuted(saved);
    setCanFullscreen(isElementFullscreenAvailable());
    const onChange = () => {
      const on = getFullscreenElement() !== null && getFullscreenElement() === rootRef.current;
      if (on) lockLandscape();
      setFullscreen(on);
    };
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onChange);
    return () => {
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onChange);
    };
  }, []);

  useEffect(() => {
    requestRef.current = request;
    if (request) {
      setWanted(true);
      setFailure((current) => (current?.engine ? current : null));
      post(muteMessage(mutedRef.current));
      post(playMessage(request));
      return;
    }
    post(muteMessage(true));
    post(finishMessage());
    if (getFullscreenElement() && getFullscreenElement() === rootRef.current) exitElementFullscreen();
  }, [request, post]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow || event.origin !== url.origin) return;
      const message = readStageMessage(event.data);
      if (!message) return;
      if (!aliveRef.current) {
        aliveRef.current = true;
        setAlive(true);
        // The stage page is listening now; it queues what arrives before its engine is up.
        const current = requestRef.current;
        post(muteMessage(mutedRef.current || !current));
        if (current) post(playMessage(current));
      }
      if (message.type === "loader") {
        setEngineProgress(message.progress / 2);
        return;
      }
      if (message.phase === "error" && message.request === "") {
        setFailure({ engine: true, detail: message.error });
        return;
      }
      if (message.request === "") {
        if (message.phase === "ready") setEngineReady(true);
        else setEngineProgress(0.5 + message.progress / 2);
      } else {
        setEngineReady(true);
      }
      setPlayback(message);
      if (message.phase === "error" && message.request === requestRef.current?.id) setFailure({ engine: false, detail: message.error });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [url, post]);

  useEffect(() => {
    if (!open || alive || failure) return;
    const timer = window.setTimeout(() => setFailure({ engine: true, detail: "" }), START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [open, alive, failure, attempt]);

  const retry = () => {
    if (failure?.engine) {
      aliveRef.current = false;
      setAlive(false);
      setEngineReady(false);
      setEngineProgress(0);
      setPlayback(NOT_STARTED);
      setAttempt((current) => current + 1);
    } else if (request) {
      post(playMessage(request));
    }
    setFailure(null);
  };

  const toggleMuted = () => {
    const next = !muted;
    mutedRef.current = next;
    setMuted(next);
    safeSetLocalStorage(storageKeys.gachaStageMuted, next ? "1" : "0");
    post(muteMessage(next));
  };

  const toggleFullscreen = () => {
    if (getFullscreenElement()) exitElementFullscreen();
    else if (rootRef.current) void requestElementFullscreen(rootRef.current).catch(() => undefined);
  };

  const phase = request && playback.request === request.id ? playback.phase : "loading";
  const playing = phase === "intro" || phase === "reveal";
  // A closed stage with nothing left to do is taken out of the layout, which stops its frame loop.
  const asleep = !open && engineReady && ["ready", "complete", "error"].includes(playback.phase);
  const frameSrc = useMemo(() => url.href, [url]);

  if (!wanted) return null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen
      keepMounted
      hideBackdrop
      transitionDuration={0}
      aria-label={t(locale, "gachaSimulator.stage.label")}
      slotProps={{ paper: { className: "gacha-stage" } }}
    >
      <div ref={rootRef} data-phase={failure ? "error" : phase} className="relative h-full w-full overflow-hidden bg-black text-white">
        <iframe
          key={attempt}
          ref={frameRef}
          src={frameSrc}
          title={t(locale, "gachaSimulator.stage.label")}
          allow="autoplay; fullscreen"
          sandbox="allow-scripts allow-same-origin"
          className={`absolute inset-0 h-full w-full border-0 ${asleep ? "hidden" : ""}`}
        />

        {!playing && phase !== "complete" && !failure && (
          <StageCover title={title} bannerSrc={bannerSrc}>
            <LinearProgress
              className="w-full max-w-sm"
              aria-label={t(locale, engineReady ? "gachaSimulator.stage.loadingCards" : "gachaSimulator.stage.loadingEngine")}
              {...(engineReady || engineProgress === 0 ? {} : { variant: "determinate" as const, value: engineProgress * 100 })}
            />
            <p className="text-caption tabular-nums text-white/80" role="status">
              {t(locale, engineReady ? "gachaSimulator.stage.loadingCards" : "gachaSimulator.stage.loadingEngine")}
              {!engineReady && engineProgress > 0 && ` ${Math.round(engineProgress * 100)}%`}
            </p>
          </StageCover>
        )}

        {failure && (
          <StageCover title={title} bannerSrc={bannerSrc}>
            <div role="alert" className="space-y-1 text-center">
              <p className="text-label">{t(locale, failure.engine ? "gachaSimulator.stage.engineFailed" : "gachaSimulator.stage.cardsFailed")}</p>
              {failure.detail && <p className="text-caption text-white/70 [overflow-wrap:anywhere]">{failure.detail}</p>}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={onClose} className="button bg-white/15 text-white">{t(locale, "gachaSimulator.stage.showResult")}</button>
              <button type="button" onClick={retry} className="button button-primary">{t(locale, "gachaSimulator.stage.retry")}</button>
            </div>
          </StageCover>
        )}

        {phase === "complete" && !failure && (
          <div className="absolute inset-0 overflow-y-auto bg-black">
            <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center gap-4 px-4 pb-6 pt-16">
              {children}
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={onClose} className="button bg-white/15 text-white">{t(locale, "gachaSimulator.stage.done")}</button>
                <button type="button" onClick={onAgain} className="button button-primary">{t(locale, "gachaSimulator.stage.again")}</button>
              </div>
            </div>
          </div>
        )}

        {/* The stage draws its own skip button in the top right corner. */}
        <div className="absolute left-2 top-2 flex items-center gap-1 rounded-[2px] bg-black/60 pl-[env(safe-area-inset-left)]">
          <IconButton color="inherit" onClick={onClose} aria-label={t(locale, "actions.close")}><Icon name="close" /></IconButton>
          <IconButton color="inherit" onClick={toggleMuted} aria-pressed={muted} aria-label={t(locale, muted ? "gachaSimulator.stage.unmute" : "gachaSimulator.stage.mute")}>
            <SpeakerIcon className="h-5 w-5" muted={muted} />
          </IconButton>
          {canFullscreen && (
            <IconButton color="inherit" onClick={toggleFullscreen} aria-label={t(locale, fullscreen ? "gachaSimulator.stage.exitFullscreen" : "gachaSimulator.stage.fullscreen")}>
              <FullscreenIcon className="h-5 w-5" exit={fullscreen} />
            </IconButton>
          )}
          {playing && playback.total > 1 && playback.revealed > 0 && (
            <span className="pr-3 text-caption tabular-nums" aria-live="polite">{playback.revealed} / {playback.total}</span>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function StageCover({ title, bannerSrc, children }: { title: string; bannerSrc: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black p-4">
      <BannerImage src={bannerSrc} alt="" fallback={title} className="w-full max-w-sm rounded-[2px]" />
      <p className="max-w-sm text-center text-subtitle">{title}</p>
      {children}
    </div>
  );
}
