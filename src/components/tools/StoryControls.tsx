"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { StoryPlayer } from "ournotes-player/story";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import {
  loadStoryVolumes,
  nextStorySpeed,
  saveStoryVolumes,
  STORY_SPEEDS,
  STORY_VOLUME_CATEGORIES,
  storySpeedLabel,
  storyVolumeLevel,
  type StoryVolume,
  type StoryVolumeCategory,
  type StoryVolumes,
} from "@/lib/story/player-settings";
import {
  AutoIcon,
  CloseIcon,
  ControlsIcon,
  FastForwardIcon,
  FullscreenIcon,
  NextLineIcon,
  PauseIcon,
  PlayIcon,
  ReplayIcon,
  SettingsIcon,
  SkipIcon,
  SpeakerIcon,
  VolumeCategoryIcon,
} from "@/components/tools/story-icons";

const IDLE_MS = 2500;

interface PlayerState {
  live: boolean;
  hasSession: boolean;
  started: boolean;
  paused: boolean;
  ended: boolean;
  auto: boolean;
  speed: number;
  line: number;
  lineCount: number;
  video: { time: number; duration: number; seekable: boolean } | null;
}

type Panel = "none" | "settings" | "skip";

export interface StoryControlsProps {
  locale: AppLocale;
  player: StoryPlayer;
  surface: HTMLElement;
  simple: boolean;
  fullscreen: boolean;
  onFullscreen: (() => void) | null;
  nextEpisode: string | null;
  onNextEpisode: () => void;
}

export default function StoryControls({ locale, player, surface, simple, fullscreen, onFullscreen, nextEpisode, onNextEpisode }: StoryControlsProps) {
  const [state, refresh] = usePlayerState(player);
  const [awake, setAwake] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [panel, setPanel] = useState<Panel>("none");
  const [volumes, setVolumes] = useState<StoryVolumes>(loadStoryVolumes);
  const [drag, setDrag] = useState<{ bar: "line" | "video"; value: number } | null>(null);
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const idleRef = useRef(0);
  const seekRef = useRef<{ want: number | null; running: boolean }>({ want: null, running: false });

  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(idleRef.current);
    idleRef.current = window.setTimeout(() => setAwake(false), IDLE_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idleRef.current);
  }, [wake]);

  const holdForDialog = useCallback((open: boolean, resume = true) => {
    const session = player.session;
    if (session && typeof session.setDialogOpen === "function") session.setDialogOpen(open, resume);
  }, [player]);

  const changePanel = useCallback((next: Panel) => {
    setPanel((previous) => {
      if (previous === "skip" && next !== "skip") holdForDialog(false);
      if (next === "skip" && previous !== "skip") holdForDialog(true);
      return next;
    });
  }, [holdForDialog]);

  const togglePlay = () => {
    if (!player.session) return;
    if (!state.started || player.paused) player.play();
    else player.pause();
    refresh();
  };
  const nextLine = () => {
    if (player.session) player.next();
  };
  const toggleAuto = () => {
    player.setAuto(!player.auto);
    refresh();
  };
  const fastForward = () => {
    player.setSpeed(nextStorySpeed(player.speed));
    refresh();
  };
  const confirmSkip = () => {
    setPanel("none");
    holdForDialog(false, false);
    if (player.session) player.skip();
    refresh();
  };

  // Seeks run one at a time; one asked for meanwhile replaces the one waiting.
  const seekLine = useCallback((line: number) => {
    const job = seekRef.current;
    job.want = line;
    setSeekTarget(line);
    if (job.running) return;
    job.running = true;
    void (async () => {
      try {
        while (job.want !== null) {
          const target = job.want;
          job.want = null;
          try {
            await player.seekToLine(target);
          } catch {
            break; // reported by the player's error event
          }
        }
      } finally {
        job.running = false;
        job.want = null;
        setSeekTarget(null);
        refresh();
      }
    })();
  }, [player, refresh]);

  const seekVideo = useCallback((seconds: number) => {
    void player.seekVideo(seconds).catch(() => false).finally(refresh);
  }, [player, refresh]);

  const dragRef = useRef(drag);
  dragRef.current = drag;
  const commitDrag = () => {
    const held = dragRef.current;
    if (!held) return;
    setDrag(null);
    if (held.bar === "line") seekLine(held.value);
    else seekVideo(held.value);
  };

  const changeVolume = (category: StoryVolumeCategory, patch: Partial<StoryVolume>) => {
    const next = { ...volumes, [category]: { ...volumes[category], ...patch } };
    setVolumes(next);
    player.setVolume(category, storyVolumeLevel(next[category]));
    saveStoryVolumes(next);
  };

  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const target = event.target instanceof Element ? event.target : null;
    const onControl = Boolean(target?.closest("button, input, select, textarea, a"));
    if (event.key === "Escape") {
      if (panel !== "none") {
        event.preventDefault();
        changePanel("none");
      }
      return;
    }
    if (panel === "skip") return;
    if (event.key === " " || event.key === "Enter") {
      if (onControl) return;
      event.preventDefault();
      nextLine();
    } else if ((event.key === "a" || event.key === "A") && !simple && state.live) {
      toggleAuto();
      wake();
    } else if ((event.key === "f" || event.key === "F") && !simple && state.live) {
      fastForward();
      wake();
    } else if (event.key === "k" || event.key === "K") {
      togglePlay();
      wake();
    }
  };
  const tapRef = useRef<(event: PointerEvent) => void>(() => undefined);
  tapRef.current = (event) => {
    if (event.button !== 0) return;
    if (panel !== "none") {
      if (panel === "settings") changePanel("none");
      return;
    }
    nextLine();
  };

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && (event.movementX !== 0 || event.movementY !== 0)) wake();
    };
    const onLeave = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      window.clearTimeout(idleRef.current);
      setAwake(false);
    };
    const onKey = (event: KeyboardEvent) => keyRef.current(event);
    const onTap = (event: PointerEvent) => tapRef.current(event);
    const canvas = player.canvas;
    surface.addEventListener("pointermove", onMove);
    surface.addEventListener("pointerleave", onLeave);
    surface.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", onTap);
    return () => {
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerleave", onLeave);
      surface.removeEventListener("keydown", onKey);
      canvas.removeEventListener("pointerdown", onTap);
    };
  }, [surface, player, wake]);

  // A mouse click on a control hands the keys back to the stage; keyboard users keep their place.
  const refocus = (event: { detail: number }) => {
    if (event.detail > 0) player.root.focus({ preventScroll: true });
  };

  const visible = awake || hovered || focused || panel !== "none" || drag !== null || !state.started || state.paused || state.ended;

  useEffect(() => {
    player.root.style.cursor = visible ? "" : "none";
  }, [player, visible]);

  const lastLine = Math.max(0, state.lineCount - 1);
  const lineValue = Math.min(lastLine, drag?.bar === "line" ? drag.value : seekTarget ?? state.line);
  const lineText = state.lineCount ? t(locale, "story.ui.line", { current: lineValue + 1, total: state.lineCount }) : "";
  const video = state.video;
  const videoValue = drag?.bar === "video" ? drag.value : video?.time ?? 0;
  const label = (key: string) => t(locale, `storyPlayer.controls.${key}`);

  return (
    <>
      {!state.started && state.live && (
        <button
          type="button"
          onClick={(event) => {
            togglePlay();
            refocus(event);
          }}
          className="absolute inset-0 z-10 grid place-items-center bg-black/35 pb-12"
        >
          <span className="flex items-center gap-2 rounded-[2px] bg-black/75 px-4 py-2 text-white">
            <span className="grid size-6 place-items-center">
              <PlayIcon className="size-6" />
            </span>
            <span className="text-label">{label("start")}</span>
          </span>
        </button>
      )}

      {state.ended && (
        <div className="absolute inset-0 z-10 grid place-items-center overflow-y-auto bg-black/75 px-2 pb-14 text-center">
          <div className="min-w-0">
            <p className="text-subtitle text-white">{label("ended")}</p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => seekLine(0)} className="button button-secondary">
                <ReplayIcon />
                {label("replay")}
              </button>
              {nextEpisode && (
                <button type="button" onClick={onNextEpisode} className="button button-primary max-w-full">
                  <NextLineIcon />
                  <span className="shrink-0">{label("nextEpisode")}</span>
                  <span className="min-w-0 truncate font-medium opacity-80">{nextEpisode}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {panel === "skip" && (
        <div className="absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-black/65 p-2" role="alertdialog" aria-label={label("skipConfirm")}>
          <div className="paper min-w-0 p-2 text-center @2xl:p-4">
            <p className="text-label">{label("skipConfirm")}</p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={confirmSkip} autoFocus className="button button-primary">
                <SkipIcon />
                {label("skip")}
              </button>
              <button type="button" onClick={() => changePanel("none")} className="button button-secondary">{label("cancel")}</button>
            </div>
          </div>
        </div>
      )}

      {panel === "settings" && (
        <SettingsPanel
          locale={locale}
          simple={simple}
          volumes={volumes}
          speed={state.speed}
          onVolume={changeVolume}
          onSpeed={(speed) => {
            player.setSpeed(speed);
            refresh();
          }}
          onClose={() => changePanel("none")}
        />
      )}

      {!visible && (
        <button
          type="button"
          onClick={wake}
          aria-label={label("show")}
          title={label("show")}
          className="icon-button bg-black/75 text-white icon-button-small absolute right-2 top-2 z-20 [@media(hover:hover)]:hidden"
        >
          <ControlsIcon />
        </button>
      )}

      <div
        className={`absolute inset-x-0 bottom-0 z-20 ${visible ? "" : "pointer-events-none opacity-0"}`}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") setHovered(true);
        }}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => {
          setFocused(true);
          wake();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <div className="bg-black/75 px-1 pb-1 @2xl:px-2">
          <div className="flex items-center gap-2 px-2">
            <input
              type="range"
              min={0}
              max={lastLine}
              step={1}
              value={lineValue}
              aria-label={label("position")}
              aria-valuetext={lineText}
              disabled={state.lineCount < 2 || panel === "skip" || (!state.hasSession && seekTarget === null)}
              onChange={(event) => setDrag({ bar: "line", value: Number(event.target.value) })}
              onPointerUp={commitDrag}
              onKeyUp={commitDrag}
              onBlur={commitDrag}
              className={RANGE}
              style={rangeProgress(lineValue, lastLine)}
            />
            {video && (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <VolumeCategoryIcon category="Movie" className="h-4 w-4 shrink-0 text-white/70" />
                <span className="shrink-0 font-mono text-caption tabular-nums text-white/70">{formatTime(videoValue)} / {formatTime(video.duration)}</span>
                <input
                  type="range"
                  min={0}
                  max={video.duration}
                  step="any"
                  value={videoValue}
                  aria-label={label("video")}
                  aria-valuetext={`${formatTime(videoValue)} / ${formatTime(video.duration)}`}
                  disabled={!video.seekable || panel === "skip"}
                  onChange={(event) => setDrag({ bar: "video", value: Number(event.target.value) })}
                  onPointerUp={commitDrag}
                  onKeyUp={commitDrag}
                  onBlur={commitDrag}
                  className={RANGE}
                  style={rangeProgress(videoValue, video.duration)}
                />
              </div>
            )}
          </div>

          <div className="flex items-center overflow-x-auto @2xl:gap-1">
            <BarButton label={label(!state.started || state.paused ? "play" : "pause")} disabled={!state.live} onClick={(event) => { togglePlay(); refocus(event); }}>
              {!state.started || state.paused ? <PlayIcon /> : <PauseIcon />}
            </BarButton>
            <BarButton label={label("next")} disabled={!state.live} onClick={(event) => { nextLine(); refocus(event); }}>
              <NextLineIcon />
            </BarButton>
            {!simple && (
              <>
                <BarButton label={label("auto")} pressed={state.auto} disabled={!state.live} onClick={(event) => { toggleAuto(); refocus(event); }}>
                  <AutoIcon />
                </BarButton>
                <BarButton label={`${label("fastForward")} ${storySpeedLabel(state.speed)}`} pressed={state.speed !== 10} wide={state.speed !== 10} disabled={!state.live} onClick={(event) => { fastForward(); refocus(event); }}>
                  <FastForwardIcon />
                  {state.speed !== 10 && <span className="font-mono text-caption tabular-nums">{storySpeedLabel(state.speed)}</span>}
                </BarButton>
              </>
            )}
            <BarButton label={label("skip")} disabled={!state.live} onClick={() => changePanel("skip")}>
              <SkipIcon />
            </BarButton>
            {state.lineCount > 0 && (
              <span className="ml-1.5 hidden font-mono text-caption tabular-nums text-white/70 @md:inline">{lineValue + 1} / {state.lineCount}</span>
            )}
            <span className="flex-1" />
            <BarButton label={label("settings")} pressed={panel === "settings"} onClick={() => changePanel(panel === "settings" ? "none" : "settings")}>
              <SettingsIcon />
            </BarButton>
            {onFullscreen && (
              <BarButton label={t(locale, fullscreen ? "storyPlayer.exitFullscreen" : "storyPlayer.fullscreen")} onClick={onFullscreen}>
                <FullscreenIcon exit={fullscreen} />
              </BarButton>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function SettingsPanel({ locale, simple, volumes, speed, onVolume, onSpeed, onClose }: {
  locale: AppLocale;
  simple: boolean;
  volumes: StoryVolumes;
  speed: number;
  onVolume: (category: StoryVolumeCategory, patch: Partial<StoryVolume>) => void;
  onSpeed: (speed: typeof STORY_SPEEDS[number]) => void;
  onClose: () => void;
}) {
  const title = t(locale, "storyPlayer.controls.settings");
  return (
    <div
      role="dialog"
      aria-label={title}
      className="absolute inset-0 z-30 overflow-y-auto overscroll-contain bg-black/90 p-2 text-white @2xl:inset-auto @2xl:bottom-16 @2xl:right-2 @2xl:max-h-[calc(100%-4.5rem)] @2xl:w-80 @2xl:rounded-[2px]"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-label">{title}</p>
        <button type="button" onClick={onClose} aria-label={t(locale, "actions.close")} title={t(locale, "actions.close")} className="icon-button icon-button-small text-white/75">
          <CloseIcon />
        </button>
      </div>

      <p className="mt-2 text-caption text-white/80">{t(locale, "storyPlayer.volume.title")}</p>
      <div className="mt-1.5 space-y-1.5">
        {STORY_VOLUME_CATEGORIES.map((category) => {
          const volume = volumes[category];
          const name = t(locale, `storyPlayer.volume.${category}`);
          const toggle = t(locale, volume.muted ? "storyPlayer.volume.unmute" : "storyPlayer.volume.mute", { name });
          return (
            <div key={category} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onVolume(category, { muted: !volume.muted })}
                aria-pressed={volume.muted}
                aria-label={toggle}
                title={toggle}
                className={`icon-button icon-button-small ${volume.muted ? "bg-white/10 text-white/70" : "text-white/85"}`}
              >
                {volume.muted ? <SpeakerIcon muted /> : <VolumeCategoryIcon category={category} />}
              </button>
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <span className="w-12 shrink-0 truncate text-caption">{name}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume.level}
                  onChange={(event) => onVolume(category, { level: Number(event.target.value), muted: false })}
                  className={RANGE}
                  style={rangeProgress(volume.level, 1)}
                />
              </label>
              <span className="w-9 shrink-0 text-right font-mono text-caption tabular-nums text-white/80">{storyVolumeLevel(volume) === 0 ? 0 : Math.round(volume.level * 100)}%</span>
            </div>
          );
        })}
      </div>

      {!simple && (
        <>
          <p className="mt-3 text-caption text-white/80">{t(locale, "storyPlayer.controls.speed")}</p>
          <div role="radiogroup" aria-label={t(locale, "storyPlayer.controls.speed")} className="mt-1.5 grid grid-cols-4 gap-1.5">
            {STORY_SPEEDS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={speed === value}
                onClick={() => onSpeed(value)}
                className={`min-h-9 rounded-[2px] font-mono text-caption ${speed === value ? "bg-primary text-on-primary" : "bg-white/10 text-white/80 hover:bg-white/20"}`}
              >
                {storySpeedLabel(value)}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-caption leading-4 text-white/80">{t(locale, "storyPlayer.controls.speedHint")}</p>
        </>
      )}
    </div>
  );
}

function BarButton({ label, pressed, wide = false, disabled = false, onClick, children }: {
  label: string;
  pressed?: boolean;
  wide?: boolean;
  disabled?: boolean;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`icon-button icon-button-small ${pressed ? "button-primary" : "text-white/85 disabled:text-white/35"} ${wide ? "w-auto gap-1 px-1.5" : ""}`}
    >
      {children}
    </button>
  );
}

const RANGE = "range min-w-0 flex-1 disabled:cursor-default";
const rangeProgress = (value: number, max: number) => ({ "--range-progress": `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }) as CSSProperties;

function usePlayerState(player: StoryPlayer): [PlayerState, () => void] {
  const [state, setState] = useState<PlayerState>(() => readState(player, null));
  const currentRef = useRef(state);
  const refresh = useCallback(() => {
    const next = readState(player, currentRef.current);
    if (sameState(currentRef.current, next)) return;
    currentRef.current = next;
    setState(next);
  }, [player]);

  useEffect(() => {
    const types = ["ready", "play", "pause", "line", "ended", "error"] as const;
    for (const type of types) player.addEventListener(type, refresh);
    const timer = window.setInterval(refresh, 250);
    refresh();
    return () => {
      for (const type of types) player.removeEventListener(type, refresh);
      window.clearInterval(timer);
    };
  }, [player, refresh]);

  return [state, refresh];
}

function readState(player: StoryPlayer, previous: PlayerState | null): PlayerState {
  const session = player.session;
  const video = player.video;
  return {
    live: Boolean(session) && !player.ended,
    // The ended session still restarts at a line (the line bar stays usable at the end).
    hasSession: Boolean(session),
    // While a seek replaces the session, the story stays started and keeps its line count.
    started: session ? session.started : previous?.started ?? false,
    paused: player.paused,
    ended: player.ended,
    auto: player.auto,
    speed: player.speed,
    line: session ? Math.max(0, player.line) : previous?.line ?? 0,
    lineCount: player.lineCount || previous?.lineCount || 0,
    video: video ? { time: video.time, duration: video.duration, seekable: video.seekable } : null,
  };
}

function sameState(a: PlayerState, b: PlayerState): boolean {
  return a.live === b.live && a.hasSession === b.hasSession && a.started === b.started && a.paused === b.paused && a.ended === b.ended && a.auto === b.auto
    && a.speed === b.speed && a.line === b.line && a.lineCount === b.lineCount
    && (a.video === b.video || (a.video !== null && b.video !== null && a.video.time === b.video.time
      && a.video.duration === b.video.duration && a.video.seekable === b.video.seekable));
}

function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds + 1e-6));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
