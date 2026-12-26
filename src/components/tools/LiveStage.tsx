"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import SiriusLoader from "@/components/shared/SiriusLoader";
import StageFrame, { StageMessage, StageProgress } from "@/components/tools/StageFrame";
import { supportsWebPlayers } from "@/lib/browser/player-support";
import { useStageFullscreen } from "@/lib/browser/use-stage-fullscreen";
import type { MusicViewModel } from "@/lib/music/data";
import type { MusicDifficulty } from "@/lib/music/difficulty";
import {
  getLivePlayerUrl,
  parseLivePlayerMessage,
  toLivePlayerMessage,
  type LivePlayerCommand,
  type LivePlayerPhase,
  type LiveResult,
} from "@/lib/music/live-player";
import type { LivePlaySettings } from "@/lib/music/live-play-settings";
import { usePageLock } from "@/lib/overlay/page-lock";

type StageView =
  | { kind: "idle" }
  | { kind: "loading"; step: "engine" | "data" | "song"; progress: number }
  | { kind: "playing" }
  | { kind: "result"; result: LiveResult }
  | { kind: "unsupported" }
  | { kind: "error"; detail: string };

interface LiveStageProps {
  locale: AppLocale;
  song: MusicViewModel;
  difficulty: MusicDifficulty;
  auto: boolean;
  settings: LivePlaySettings;
  onBusy: (busy: boolean) => void;
  onResult: (result: LiveResult | null) => void;
}

// A page that is not the player (a 404, say) loads without a word.
const FIRST_MESSAGE_MS = 30_000;

export default function LiveStage({ locale, song, difficulty, auto, settings, onBusy, onResult }: LiveStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<HTMLIFrameElement>(null);
  const phaseRef = useRef<LivePlayerPhase | null>(null);
  const silenceRef = useRef(0);
  const [url, setUrl] = useState<string | null>(null);
  const [view, setView] = useState<StageView>({ kind: "idle" });
  const [silenced, setSilenced] = useState(false);
  const { fullscreen, enter, exit, toggle } = useStageFullscreen(stageRef);
  const busy = view.kind === "loading" || view.kind === "playing";

  const send = useCallback((command: LivePlayerCommand) => {
    if (url) playerRef.current?.contentWindow?.postMessage(toLivePlayerMessage(command), new URL(url).origin);
  }, [url]);

  const close = useCallback((next: StageView) => {
    window.clearTimeout(silenceRef.current);
    phaseRef.current = null;
    setUrl(null);
    setSilenced(false);
    setView(next);
  }, []);

  const play = () => send({ type: "play", musicId: song.id, difficulty, auto, settings });

  const start = () => {
    if (!supportsWebPlayers()) {
      setView({ kind: "unsupported" });
      return;
    }
    onResult(null);
    if (window.matchMedia("(pointer: coarse)").matches) enter();
    if (url && phaseRef.current === "ready") {
      setView({ kind: "loading", step: "song", progress: 0 });
      play();
    } else {
      setView({ kind: "loading", step: "engine", progress: 0 });
      setUrl(getLivePlayerUrl(locale));
    }
  };

  // The player keeps the order until it is ready for it.
  const onPlayerLoad = () => {
    window.clearTimeout(silenceRef.current);
    if (phaseRef.current === null) {
      silenceRef.current = window.setTimeout(() => close({ kind: "error", detail: "" }), FIRST_MESSAGE_MS);
    }
    play();
  };

  useEffect(() => {
    if (!url) return;
    const { origin } = new URL(url);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== playerRef.current?.contentWindow) return;
      const message = parseLivePlayerMessage(event.data);
      if (!message) return;
      window.clearTimeout(silenceRef.current);
      switch (message.kind) {
        case "loader":
          setView({ kind: "loading", step: "engine", progress: message.progress });
          break;
        case "state":
          phaseRef.current = message.phase;
          if (message.phase === "error") close({ kind: "error", detail: message.error });
          else if (message.phase === "booting") setView({ kind: "loading", step: "data", progress: message.progress });
          else if (message.phase === "loading") setView({ kind: "loading", step: "song", progress: message.progress });
          else if (message.phase === "playing") {
            setView({ kind: "playing" });
            playerRef.current?.focus({ preventScroll: true });
          } else setView((current) => (current.kind === "playing" ? { kind: "idle" } : current));
          break;
        case "audio":
          setSilenced(!message.running);
          break;
        case "result":
          if (!message.result.finished) break;
          setView({ kind: "result", result: message.result });
          onResult(message.result);
          break;
        case "rejected":
          if (message.code !== "engine") setView({ kind: "error", detail: message.message });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [url, close, onResult]);

  useEffect(() => () => window.clearTimeout(silenceRef.current), []);

  useEffect(() => onBusy(busy), [busy, onBusy]);

  useEffect(() => {
    setView((current) => (current.kind === "result" || current.kind === "error" ? { kind: "idle" } : current));
    onResult(null);
  }, [song.id, difficulty, onResult]);

  usePageLock(fullscreen === "off" ? "off" : "fullscreen", stageRef);

  return (
    <>
      <StageFrame frameRef={stageRef} label={t(locale, "livePlay.stageLabel")} fullscreen={fullscreen} still={fullscreen !== "off"} fill>
        {url && (
          <iframe
            ref={playerRef}
            src={url}
            title={t(locale, "livePlay.stageLabel")}
            allow="autoplay; fullscreen; screen-wake-lock"
            onLoad={onPlayerLoad}
            className="absolute inset-0 h-full w-full border-0"
          />
        )}

        {view.kind === "playing" && silenced && (
          <p role="status" className="pointer-events-none absolute inset-x-0 top-4 mx-auto w-fit max-w-full bg-black/75 px-4 py-2 text-center text-subtitle text-white">
            {t(locale, "livePlay.tapForSound")}
          </p>
        )}

        {view.kind !== "playing" && (
          <div className="absolute inset-0 bg-black">
            <StageMessage>
              {view.kind === "idle" && (
                <>
                  <button type="button" onClick={start} className="button button-primary">
                    <PlayGlyph />
                    {t(locale, "livePlay.start")}
                  </button>
                  {!url && <p className="mt-2 text-caption text-white/80">{t(locale, "livePlay.firstDownload")}</p>}
                </>
              )}

              {view.kind === "loading" && (
                <>
                  <SiriusLoader locale={locale} compact label={t(locale, `livePlay.loading.${view.step}`)} />
                  <StageProgress label={t(locale, `livePlay.loading.${view.step}`)} value={view.progress} max={1} />
                  <p className="mt-2 hidden text-caption text-white/80 portrait:pointer-coarse:block">{t(locale, "livePlay.rotate")}</p>
                  <button type="button" onClick={() => close({ kind: "idle" })} className="button mt-2 text-white">
                    {t(locale, "livePlay.cancel")}
                  </button>
                </>
              )}

              {view.kind === "result" && (
                <>
                  <p className="text-subtitle text-white">{view.result.rank} · {view.result.score.toLocaleString(locale)}</p>
                  <p className="mt-1 text-caption text-white/80">{comboText(locale, view.result)}</p>
                  <button type="button" onClick={start} className="button button-primary mt-2">{t(locale, "livePlay.again")}</button>
                </>
              )}

              {(view.kind === "error" || view.kind === "unsupported") && (
                <>
                  <h3 className="text-subtitle text-white">{t(locale, `livePlay.${view.kind}Title`)}</h3>
                  <p className="mt-2 max-w-md text-caption leading-6 text-white/80 sm:text-sm">{t(locale, `livePlay.${view.kind}Description`)}</p>
                  {view.kind === "error" && (
                    <>
                      {view.detail && <p className="mt-2 max-w-md break-all font-mono text-caption text-white/80">{view.detail}</p>}
                      <button type="button" onClick={start} className="button mt-2 text-white">{t(locale, "chartPreview3d.retry")}</button>
                    </>
                  )}
                </>
              )}
            </StageMessage>
            {fullscreen !== "off" && (
              <button type="button" onClick={exit} className="button absolute right-2 top-2 z-20 text-white">
                {t(locale, "chartPreview3d.exitFullscreen")}
              </button>
            )}
          </div>
        )}
      </StageFrame>

      <div className="paper flex flex-wrap items-center gap-2 p-2 sm:px-4">
        <p className="min-w-0 flex-1 text-caption text-muted pointer-coarse:invisible">{t(locale, "livePlay.keys")}</p>
        {view.kind === "playing" && (
          <>
            <button type="button" onClick={() => send({ type: "pause" })} className="button button-flat button-small">{t(locale, "livePlay.pause")}</button>
            <button type="button" onClick={() => send({ type: "exit" })} className="button button-flat button-small">{t(locale, "livePlay.exit")}</button>
          </>
        )}
        <button type="button" onClick={toggle} className="button button-outline button-small">{t(locale, "chartPreview3d.fullscreen")}</button>
      </div>
    </>
  );
}

function comboText(locale: AppLocale, result: LiveResult): string {
  if (result.allPerfect) return t(locale, "livePlay.result.allPerfect");
  if (result.fullCombo) return t(locale, "livePlay.result.fullCombo");
  return `${t(locale, "livePlay.result.maxCombo")} ${result.maxCombo.toLocaleString(locale)}`;
}

function PlayGlyph() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg>;
}
