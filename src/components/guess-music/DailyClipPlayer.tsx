"use client";

import CircularProgress from "@mui/material/CircularProgress";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { pause as pauseSitePlayer } from "@/lib/audio/player";
import GuessIcon from "./GuessIcon";

const SILENCE =
  "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";

export interface DailyClipPlayerProps {
  locale: AppLocale;
  src: string | null;
  clipSeconds: number;
  failed: boolean;
  loadProgress?: number | undefined;
  onRetry: () => void;
  autoPlay: boolean;
  onUnlock?: (() => void) | undefined;
}

export default function DailyClipPlayer({ locale, src, clipSeconds, failed, loadProgress, onRetry, autoPlay, onUnlock }: DailyClipPlayerProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, `guessMusic.${key}`, params);
  const audioRef = useRef<HTMLAudioElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(clipSeconds);

  const [prevSrc, setPrevSrc] = useState(src);
  if (prevSrc !== src) {
    setPrevSrc(src);
    setPosition(0);
    setPlaying(false);
    setBlocked(false);
  }

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const audio = audioRef.current;
      if (audio) setPosition(Math.floor(audio.currentTime * 10) / 10);
    }, 100);
    return () => clearInterval(timer);
  }, [playing]);

  const isSilence = () => audioRef.current?.getAttribute("src") === SILENCE;

  const play = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !audio.src || audio.getAttribute("src") === SILENCE) return;
    audio.currentTime = 0;
    setPosition(0);
    try {
      await audio.play();
      setBlocked(false);
    } catch (error) {
      if ((error as { name?: string })?.name === "NotAllowedError") setBlocked(true);
    }
  }, []);

  const playSilence = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return false;
    audio.src = SILENCE;
    try {
      await audio.play();
      return true;
    } catch (error) {
      return (error as { name?: string })?.name !== "NotAllowedError";
    } finally {
      // The clip may have taken the element over meanwhile (its key came back first): leave it playing.
      if (audio.getAttribute("src") === SILENCE) audio.pause();
    }
  }, []);

  const unlockRef = useRef(onUnlock);
  useEffect(() => {
    unlockRef.current = onUnlock;
  });
  const locked = Boolean(onUnlock) && !src && !failed;

  useEffect(() => {
    if (!locked) return;
    let cancelled = false;
    void playSilence().then((allowed) => {
      if (cancelled) return;
      if (allowed) unlockRef.current?.();
      else setBlocked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [locked, playSilence]);

  // Read when the clip loads only: the reveal turning autoplay off must not restart it.
  const autoPlayRef = useRef(autoPlay);
  useEffect(() => {
    autoPlayRef.current = autoPlay;
  });

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!src) {
      if (!isSilence()) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      return;
    }
    audio.src = src;
    audio.load();
    if (autoPlayRef.current) {
      audio.play().catch((error: { name?: string }) => {
        if (error?.name === "NotAllowedError") setBlocked(true);
      });
    }
    return () => audio.pause();
  }, [src]);

  useEffect(() => {
    if (!blocked) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body) buttonRef.current?.focus({ preventScroll: true });
  }, [blocked]);

  // In the tap itself: playing the silence there lets this element play the clip once its key is in.
  const onButton = () => {
    if (failed) {
      onRetry();
    } else if (locked) {
      setBlocked(false);
      void playSilence();
      unlockRef.current?.();
    } else {
      void play();
    }
  };

  const ready = Boolean(src) && !failed;
  const waitingForTap = locked && blocked;
  const loading = !failed && !ready && !waitingForTap;
  const total = duration > 0 ? duration : clipSeconds;
  const fraction = loading ? (loadProgress ?? 0) : total > 0 ? Math.min(1, position / total) : 0;
  const label = failed
    ? "player.failed"
    : waitingForTap
      ? "player.tapToStart"
      : loading
        ? "player.loading"
        : blocked
          ? "player.tapToPlay"
          : playing
            ? "player.playing"
            : position > 0
              ? "player.ended"
              : "player.ready";

  return (
    <section className="paper gm-panel gm-player" aria-label={tr("player.label")}>
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => {
          if (isSilence()) return;
          pauseSitePlayer();
          setPlaying(true);
          setBlocked(false);
        }}
        onPause={() => {
          if (!isSilence()) setPlaying(false);
        }}
        onEnded={() => {
          if (isSilence()) return;
          setPlaying(false);
          setPosition(total);
        }}
        // load() stops playback without a pause event.
        onEmptied={() => setPlaying(false)}
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          if (!isSilence() && Number.isFinite(value) && value > 0) setDuration(value);
        }}
      />
      {loading ? (
        <CircularProgress size={32} aria-label={tr("player.loading")} />
      ) : (
        <button
          ref={buttonRef}
          type="button"
          className={`gm-play interactive${playing ? " is-playing" : ""}`}
          onClick={onButton}
          aria-label={tr(failed ? "player.retry" : playing || position > 0 ? "player.replay" : "player.play")}
        >
          <GuessIcon name={failed ? "refresh" : playing ? "playing" : position > 0 ? "replay" : "play"} size={30} />
        </button>
      )}
      <div className="gm-player-body">
        <div className="gm-between">
          <span className="gm-player-state" aria-live="polite">{tr(label)}</span>
          {!loading && <span className="gm-muted gm-num">{tr("player.position", { elapsed: Math.min(position, total).toFixed(1), total: clipSeconds })}</span>}
        </div>
        <div className="gm-bar" role="progressbar" aria-label={tr(loading ? "player.loading" : "player.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
          <span style={{ width: `${fraction * 100}%` }} />
        </div>
      </div>
    </section>
  );
}
