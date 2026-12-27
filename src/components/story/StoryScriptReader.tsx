"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { ParsedStoryScript, StoryLine, StoryVideo } from "@/lib/story/parser";
import {
  createStoryAudioPackResolver,
  type StoryAudioPackProgress,
  type StoryAudioPackResolver,
} from "@/lib/story/audio-pack";
import StoryAudioPackProgressBar from "./StoryAudioPackProgressBar";
import { isDirectStoryPoolEnabled } from "@/lib/story/pool-direct";
import {
  isStoryPoolReaderMediaActive,
  loadStoryPoolReaderImages,
  storyReaderPreloadVoiceUrls,
} from "@/lib/story/pool-media";
import type { RawStoryCharacter } from "@/lib/story/data";
import type { RawText } from "@/lib/cards/data";
import { getCharacterFaceIconUrl } from "@/lib/cards/assets";
import { moveReleaseUrls } from "@/lib/assets/release";
import { useAssetUrl, useContentServerScope } from "@/lib/servers/use-content-server";
import { localizeMasterText } from "@/lib/masterdata/localize-text";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

const SHOW_BACKGROUNDS_KEY = "moenotes.story.showBackgrounds";

function findCharacterId(
  speakerName: string,
  speakerId: string,
  characters: RawStoryCharacter[],
  textMap: Map<string, RawText>,
  locale: AppLocale
): number | null {
  if (!speakerName) return null;

  if (speakerId) {
    const directMatch = characters.find(
      (c) => c.nameTextID === speakerId || c.shortNameTextID === speakerId
    );
    if (directMatch) return directMatch.id;
  }

  const nameToCompare = speakerName.trim().toLowerCase();
  const resolveText = (id: string) => localizeMasterText(textMap.get(id), locale);

  for (const c of characters) {
    const shortName = resolveText(c.shortNameTextID).trim().toLowerCase();
    if (shortName && (shortName === nameToCompare || nameToCompare.includes(shortName) || shortName.includes(nameToCompare))) {
      return c.id;
    }

    const fullName = resolveText(c.nameTextID).trim().toLowerCase();
    if (fullName && (fullName === nameToCompare || fullName.replace(/\s+/g, "") === nameToCompare.replace(/\s+/g, "") || fullName.includes(nameToCompare) || nameToCompare.includes(fullName))) {
      return c.id;
    }
  }

  if (speakerId) {
    const idToCompare = speakerId.toLowerCase();
    for (const c of characters) {
      const charPart = c.shortNameTextID.split("_").pop()?.toLowerCase();
      if (charPart && (idToCompare.includes(charPart) || charPart.includes(idToCompare))) {
        return c.id;
      }
    }
  }

  return null;
}

type StoryBlock =
  | { kind: "line"; line: number }
  | { kind: "background"; url: string; scene: number; name?: string; telop?: number }
  | { kind: "blank" }
  | { kind: "still"; url: string; caption?: string }
  | { kind: "video"; video: StoryVideo; lines: number[] }
  | { kind: "chat"; thread: number; title: string; lines: number[] };

function buildBlocks(script: ParsedStoryScript): StoryBlock[] {
  const blocks: StoryBlock[] = [];
  let scenes = 0;
  for (const entry of script.timeline) {
    if (entry.kind === "video") {
      blocks.push({ kind: "video", video: entry.video, lines: [] });
      continue;
    }
    if (entry.kind === "background") {
      blocks.push({ ...entry, scene: ++scenes });
      continue;
    }
    if (entry.kind !== "line") {
      blocks.push(entry);
      continue;
    }
    const line = script.lines[entry.line];
    const last = blocks.at(-1);
    if (line?.kind === "telop" && last?.kind === "background" && last.telop === undefined && last.name === line.text.trim()) {
      last.telop = entry.line;
    } else if (line?.videoId !== undefined && last?.kind === "video" && last.video.id === line.videoId) {
      last.lines.push(entry.line);
    } else if (line?.chat && last?.kind === "chat" && last.thread === line.chat.thread) {
      last.lines.push(entry.line);
    } else if (line?.chat) {
      blocks.push({ kind: "chat", thread: line.chat.thread, title: line.chat.title, lines: [entry.line] });
    } else {
      blocks.push(entry);
    }
  }
  return blocks;
}

function backgroundsOfLines(script: ParsedStoryScript): Array<string | undefined> {
  const result: Array<string | undefined> = [];
  let current: string | undefined;
  for (const entry of script.timeline) {
    if (entry.kind === "background") current = entry.url;
    else if (entry.kind === "blank") current = undefined;
    else if (entry.kind === "line") result[entry.line] = current;
  }
  return result;
}

function cueLineAt(lines: StoryLine[], clipLines: number[], time: number): number | undefined {
  return clipLines.find((index) => {
    const cue = lines[index]?.cue;
    return cue !== undefined && cue.start <= time && time < cue.end;
  });
}

export default function StoryScriptReader({ locale, script: neutralScript, characters, texts, layer, renderHeader, advId, region }: {
  locale: AppLocale;
  script: ParsedStoryScript;
  characters: RawStoryCharacter[];
  texts: RawText[];
  layer: "page" | "modal";
  renderHeader?: (controls: ReactNode) => ReactNode;
  advId?: number;
  region?: string;
}) {
  const { server } = useContentServerScope();
  const poolRegion = (region ?? server) === "jp" ? "jp" : "tw";
  const poolMediaActive = isStoryPoolReaderMediaActive(advId);
  const script = useMemo(() => moveReleaseUrls(neutralScript, server), [neutralScript, server]);
  const [activeLineIndex, setActiveLineIndex] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAutoplayMode, setIsAutoplayMode] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showBackgrounds, setShowBackgrounds] = useState(false);
  const [drivingClip, setDrivingClip] = useState<number | null>(null);
  const [poolImageUrls, setPoolImageUrls] = useState<Record<string, string>>({});
  const [packDownload, setPackDownload] = useState<StoryAudioPackProgress | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRefs = useRef(new Map<number, HTMLVideoElement>());

  const activeLineIndexRef = useRef<number | null>(null);
  const isAutoplayModeRef = useRef(false);
  const isPlayingRef = useRef(false);
  const scriptRef = useRef<ParsedStoryScript>(script);
  const drivingClipRef = useRef<number | null>(null);
  const audioPackResolverRef = useRef<StoryAudioPackResolver | null>(null);
  const packDownloadRef = useRef(false);
  const autoplayAbortRef = useRef<AbortController | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const playSeqRef = useRef(0);

  const blocks = useMemo(() => buildBlocks(script), [script]);
  const lineBackgrounds = useMemo(() => backgroundsOfLines(script), [script]);
  const clipLines = useMemo(() => {
    const byClip = new Map<number, number[]>();
    script.lines.forEach((line, index) => {
      if (line.videoId !== undefined && line.cue) byClip.set(line.videoId, [...(byClip.get(line.videoId) ?? []), index]);
    });
    return byClip;
  }, [script]);
  const textMap = useMemo(() => new Map(texts.map((entry) => [entry.id, entry])), [texts]);
  const characterIds = useMemo(
    () => script.lines.map((line) => findCharacterId(line.speaker, line.speakerId, characters, textMap, locale)),
    [script, characters, textMap, locale],
  );
  const hasBackgrounds = blocks.some((block) => block.kind === "background");

  useEffect(() => {
    activeLineIndexRef.current = activeLineIndex;
  }, [activeLineIndex]);

  useEffect(() => {
    isAutoplayModeRef.current = isAutoplayMode;
  }, [isAutoplayMode]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    scriptRef.current = script;
  }, [script]);

  useEffect(() => {
    setShowBackgrounds(safeGetLocalStorage(SHOW_BACKGROUNDS_KEY) === "1");
  }, []);

  useEffect(() => {
    const videos = videoRefs.current;
    return () => {
      isAutoplayModeRef.current = false;
      isPlayingRef.current = false;
      activeLineIndexRef.current = null;
      drivingClipRef.current = null;
      playSeqRef.current += 1;
      autoplayAbortRef.current?.abort();
      autoplayAbortRef.current = null;
      voiceAbortRef.current?.abort();
      voiceAbortRef.current = null;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
      }
      for (const video of videos.values()) video.pause();
    };
  }, []);

  useEffect(() => {
    audioPackResolverRef.current?.dispose();
    audioPackResolverRef.current = null;
    if (!advId || !isDirectStoryPoolEnabled()) return;
    const resolver = createStoryAudioPackResolver({ advId, region: poolRegion });
    audioPackResolverRef.current = resolver;
    return () => {
      playSeqRef.current += 1;
      voiceAbortRef.current?.abort();
      voiceAbortRef.current = null;
      autoplayAbortRef.current?.abort();
      autoplayAbortRef.current = null;
      packDownloadRef.current = false;
      setPackDownload(null);
      if (audioPackResolverRef.current === resolver) audioPackResolverRef.current = null;
      resolver.dispose();
    };
  }, [advId, poolRegion, script.scriptName]);

  // Resolve stills/backgrounds/chat icons from the pool media map BEFORE rendering <img> so the releaseRoot webp
  // URLs (`Adv/Still`, `Adv/Stage`, `Adv/Chat/Icon` are 404 on storage-next/current) are never requested.
  // Packed small textures (whose loose assets were pruned) are sliced from verified MNPK/1 packs and revoked on cleanup.
  useEffect(() => {
    setPoolImageUrls({});
    if (!poolMediaActive || !advId) return;
    const urls = [...new Set([
      ...script.timeline.flatMap((entry) =>
        entry.kind === "background" || entry.kind === "still" ? [entry.url] : []),
      ...script.lines.flatMap((line) => line.chat?.iconUrl ? [line.chat.iconUrl] : []),
    ])];
    if (urls.length === 0) return;
    let cancelled = false;
    let disposeImages: (() => void) | null = null;
    loadStoryPoolReaderImages(advId, poolRegion, urls).then(
      (result) => {
        if (cancelled) {
          result.dispose();
          return;
        }
        disposeImages = result.dispose;
        setPoolImageUrls(result.urls);
      },
      () => { if (!cancelled) setPoolImageUrls({}); },
    );
    return () => {
      cancelled = true;
      disposeImages?.();
      disposeImages = null;
    };
  }, [advId, poolMediaActive, poolRegion, script]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
    for (const video of videoRefs.current.values()) video.playbackRate = playbackRate;
  }, [playbackRate, activeLineIndex, isPlaying]);

  const setDriving = (videoId: number | null) => {
    drivingClipRef.current = videoId;
    setDrivingClip(videoId);
  };

  // Stops the clip driving playback; cleared first so its pause event is not taken for the user's.
  const stopClip = () => {
    const videoId = drivingClipRef.current;
    if (videoId === null) return;
    setDriving(null);
    videoRefs.current.get(videoId)?.pause();
  };

  const updateAutoplayMode = (next: boolean) => {
    isAutoplayModeRef.current = next;
    setIsAutoplayMode(next);
  };

  const clearVoiceRequest = () => {
    playSeqRef.current += 1;
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
  };

  const cancelPackPreparation = () => {
    autoplayAbortRef.current?.abort();
    autoplayAbortRef.current = null;
    packDownloadRef.current = false;
    setPackDownload(null);
  };

  const finishPlayback = () => {
    clearVoiceRequest();
    setIsPlaying(false);
    isPlayingRef.current = false;
    updateAutoplayMode(false);
    setActiveLineIndex(null);
    activeLineIndexRef.current = null;
  };

  const stopAutoplay = () => {
    cancelPackPreparation();
    clearVoiceRequest();
    isPlayingRef.current = false;
    activeLineIndexRef.current = null;
    updateAutoplayMode(false);
    setIsPlaying(false);
    setActiveLineIndex(null);
    stopClip();
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
  };

  const startAutoplay = async () => {
    const startIndex = activeLineIndexRef.current ?? 0;
    updateAutoplayMode(true);
    if (!poolMediaActive || !advId) {
      playLine(startIndex);
      return;
    }
    let resolver = audioPackResolverRef.current;
    if (!resolver) {
      resolver = createStoryAudioPackResolver({ advId, region: poolRegion });
      audioPackResolverRef.current = resolver;
    }
    cancelPackPreparation();
    clearVoiceRequest();
    if (audioRef.current) audioRef.current.pause();
    stopClip();

    const controller = new AbortController();
    autoplayAbortRef.current = controller;
    packDownloadRef.current = true;
    setPackDownload({ loadedBytes: 0, totalBytes: 0 });
    isPlayingRef.current = false;
    setIsPlaying(false);

    try {
      // Fetches the episode's story audio pack(s) with real streaming wire-byte progress.
      // Missing/unavailable packs resolve gracefully so playback falls back to loose per-line voices.
      await resolver.ensureAudioPacks({
        signal: controller.signal,
        onProgress: (next) => {
          if (controller.signal.aborted || autoplayAbortRef.current !== controller) return;
          setPackDownload(next);
        },
      });
    } catch {
      // Aborted, cancelled, unmounted or story switched: never start stale playback.
      return;
    }
    if (controller.signal.aborted || autoplayAbortRef.current !== controller || !isAutoplayModeRef.current) return;
    autoplayAbortRef.current = null;
    packDownloadRef.current = false;
    setPackDownload(null);
    playLine(startIndex);
  };

  const advanceLine = () => {
    const currentIndex = activeLineIndexRef.current;
    const currentScript = scriptRef.current;
    if (currentIndex === null) return;
    const nextIndex = currentIndex + 1;
    if (nextIndex < currentScript.lines.length) {
      playLine(nextIndex);
    } else {
      finishPlayback();
    }
  };

  useEffect(() => {
    if (activeLineIndex === null || !isPlaying || !isAutoplayMode) return;
    const line = script.lines[activeLineIndex];
    if (!line || line.voiceUrls.length > 0) return;
    if (line.videoId !== undefined && line.videoId === drivingClip) return;

    const charCount = line.text.length;
    const delay = Math.max(2000, charCount * 80);
    const timer = setTimeout(() => {
      if (activeLineIndexRef.current === activeLineIndex && isAutoplayModeRef.current) {
        advanceLine();
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [activeLineIndex, isPlaying, isAutoplayMode, script, drivingClip]);

  useEffect(() => {
    if (activeLineIndex === null) return;
    const line = script.lines[activeLineIndex];
    if (line?.videoId !== undefined && line.videoId === drivingClip) return;
    const timer = setTimeout(() => {
      const element = document.getElementById(`story-line-${activeLineIndex}`);
      if (element) {
        element.scrollIntoView({ block: "center" });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [activeLineIndex, drivingClip, script]);

  const playClipLine = (video: HTMLVideoElement, line: StoryLine, index: number) => {
    const cue = line.cue!;
    const first = clipLines.get(line.videoId!)?.[0] === index;
    const start = first ? 0 : cue.start;
    if (video.ended || video.currentTime < start || video.currentTime >= cue.end) video.currentTime = start;
    audioRef.current?.pause();
    if (drivingClipRef.current !== line.videoId) {
      stopClip();
      video.scrollIntoView({ block: "center" });
    }
    setDriving(line.videoId!);
    video.playbackRate = playbackRate;
    isPlayingRef.current = true;
    setIsPlaying(true);
    video.play().catch((err) => {
      // An unpublished clip: its subtitles fall back to text timing.
      console.error("Clip playback failed", err);
      setDriving(null);
    });
  };

  const playLine = (index: number) => {
    clearVoiceRequest();
    const seq = playSeqRef.current;
    const voiceController = new AbortController();
    voiceAbortRef.current = voiceController;
    // Stop any currently sounding voice immediately rather than waiting for URL resolution.
    if (audioRef.current) audioRef.current.pause();

    activeLineIndexRef.current = index;
    setActiveLineIndex(index);
    const line = scriptRef.current.lines[index];
    if (!line) return;

    const video = line.videoId !== undefined && line.cue ? videoRefs.current.get(line.videoId) : undefined;
    if (video) {
      playClipLine(video, line, index);
      return;
    }
    stopClip();

    if (line.voiceUrls[0]) {
      const audio = audioRef.current;
      const fallbackUrl = line.voiceUrls[0];
      const isCurrent = () => Boolean(
        audio && audioRef.current === audio && playSeqRef.current === seq
        && !voiceController.signal.aborted && activeLineIndexRef.current === index,
      );
      const startAudio = (url: string) => {
        if (!isCurrent() || !audio) return;
        if (!url) {
          isPlayingRef.current = false;
          setIsPlaying(false);
          if (isAutoplayModeRef.current) {
            setTimeout(() => {
              if (isAutoplayModeRef.current && activeLineIndexRef.current === index) advanceLine();
            }, 0);
          } else {
            activeLineIndexRef.current = null;
            setActiveLineIndex(null);
          }
          return;
        }
        audio.src = url;
        audio.load();
        audio.play()
          .then(() => {
            if (!isCurrent()) return;
            isPlayingRef.current = true;
            setIsPlaying(true);
          })
          .catch((err) => {
            if (!isCurrent()) return;
            console.error("Playback failed", err);
            isPlayingRef.current = false;
            setIsPlaying(false);
          });
      };
      const voiceCue = line.voiceCues?.[0];
      const resolver = audioPackResolverRef.current;
      if (voiceCue && resolver && poolMediaActive) {
        void resolver.resolveVoiceUrl(voiceCue, fallbackUrl, voiceController.signal)
          .then((url) => startAudio(url))
          .catch(() => startAudio(""));
      } else if (poolMediaActive && /\/Cri\/Sound\//.test(fallbackUrl)) {
        startAudio("");
      } else {
        startAudio(fallbackUrl);
      }
    } else {
      isPlayingRef.current = true;
      setIsPlaying(true);
    }
  };

  const handleTogglePlay = (index: number) => {
    // Clicking a single dialogue line while Auto-Play pack download is running cancels the preparation
    // and plays just that single line directly (without waiting on or triggering any .pack fetch).
    if (packDownloadRef.current) {
      cancelPackPreparation();
      updateAutoplayMode(false);
    }
    if (activeLineIndexRef.current === index) {
      if (isPlayingRef.current) {
        clearVoiceRequest();
        const audio = audioRef.current;
        const line = scriptRef.current.lines[index];
        if (audio && line?.voiceUrls[0]) {
          audio.pause();
          audio.currentTime = 0;
        }
        stopClip();
        isPlayingRef.current = false;
        setIsPlaying(false);
        if (!isAutoplayModeRef.current) {
          activeLineIndexRef.current = null;
          setActiveLineIndex(null);
        }
      } else {
        playLine(index);
      }
    } else {
      playLine(index);
    }
  };

  const pausePlayback = () => {
    clearVoiceRequest();
    isPlayingRef.current = false;
    setIsPlaying(false);
    if (audioRef.current) audioRef.current.pause();
    stopClip();
  };

  const handleTogglePlayState = () => {
    if (packDownloadRef.current) return;
    if (isPlayingRef.current) {
      pausePlayback();
    } else {
      const startIndex = activeLineIndexRef.current !== null ? activeLineIndexRef.current : 0;
      playLine(startIndex);
    }
  };

  const handleAudioEnded = () => {
    if (isAutoplayModeRef.current) {
      const nextIndex = (activeLineIndexRef.current ?? 0) + 1;
      const currentScript = scriptRef.current;
      if (nextIndex < currentScript.lines.length) {
        setTimeout(() => {
          if (isAutoplayModeRef.current) {
            playLine(nextIndex);
          }
        }, 800);
      } else {
        finishPlayback();
      }
    } else {
      isPlayingRef.current = false;
      setIsPlaying(false);
      activeLineIndexRef.current = null;
      setActiveLineIndex(null);
    }
  };

  const clipEvents = {
    onTimeUpdate: (videoId: number, time: number) => {
      if (drivingClipRef.current !== videoId) return;
      const index = cueLineAt(scriptRef.current.lines, clipLines.get(videoId) ?? [], time);
      if (index !== undefined && index !== activeLineIndexRef.current) {
        activeLineIndexRef.current = index;
        setActiveLineIndex(index);
      }
    },
    onPlay: (videoId: number) => {
      if (drivingClipRef.current === videoId) return;
      clearVoiceRequest();
      audioRef.current?.pause();
      if (!isAutoplayModeRef.current) return;
      stopClip();
      setDriving(videoId);
      isPlayingRef.current = true;
      setIsPlaying(true);
    },
    onPause: (videoId: number, ended: boolean) => {
      if (drivingClipRef.current !== videoId || ended) return;
      isPlayingRef.current = false;
      setIsPlaying(false);
    },
    // Autoplay continues after the clip's last subtitle once the clip (often a whole live song) ends.
    onEnded: (videoId: number) => {
      if (drivingClipRef.current !== videoId) return;
      setDriving(null);
      if (!isAutoplayModeRef.current) {
        isPlayingRef.current = false;
        setIsPlaying(false);
        activeLineIndexRef.current = null;
        setActiveLineIndex(null);
        return;
      }
      const next = (clipLines.get(videoId)?.at(-1) ?? activeLineIndexRef.current ?? -1) + 1;
      if (next < scriptRef.current.lines.length) playLine(next);
      else finishPlayback();
    },
    register: (videoId: number, video: HTMLVideoElement | null) => {
      if (video) videoRefs.current.set(videoId, video);
      else videoRefs.current.delete(videoId);
    },
  };

  const preloadVoiceUrls = storyReaderPreloadVoiceUrls(script, activeLineIndex, poolMediaActive);
  const resolveReaderImage = (url: string | undefined): string | undefined =>
    (url ? (poolMediaActive ? poolImageUrls[url] : url) : undefined);

  const immersive = layer === "page" && isAutoplayMode && activeLineIndex !== null && packDownload === null;
  const immersiveBackground = immersive ? resolveReaderImage(lineBackgrounds[activeLineIndex]) : undefined;
  const nextBackground = immersive
    ? resolveReaderImage(lineBackgrounds.slice(activeLineIndex + 1).find((url) => url && resolveReaderImage(url) !== immersiveBackground))
    : undefined;

  const toggleBackgrounds = () => {
    setShowBackgrounds((shown) => {
      safeSetLocalStorage(SHOW_BACKGROUNDS_KEY, shown ? "0" : "1");
      return !shown;
    });
  };

  const controls = (!isAutoplayMode || hasBackgrounds) && <div className="flex flex-wrap items-center gap-2">
    {!isAutoplayMode && (
      <button
        type="button"
        onClick={() => {
          void startAutoplay();
        }}
        className="button button-primary"
      >
        <svg className="fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
        {t(locale, "story.ui.autoplay")}
      </button>
    )}
    {hasBackgrounds && (
      <button
        type="button"
        aria-pressed={showBackgrounds}
        onClick={toggleBackgrounds}
        className="button button-outline"
      >
        <svg className="fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 4H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1zm-1 12.6-4.3-4.3a1 1 0 0 0-1.4 0L10 15.6l-1.3-1.3a1 1 0 0 0-1.4 0L5 16.6V6h14v10.6zM8.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z" />
        </svg>
        {t(locale, "story.ui.showBackgrounds")}
      </button>
    )}
  </div>;

  const lineProps = (index: number) => ({
    index,
    line: script.lines[index]!,
    characterId: characterIds[index] ?? null,
    isActive: activeLineIndex === index,
    isPlaying: activeLineIndex === index && isPlaying,
    locale,
    onToggle: () => handleTogglePlay(index),
  });

  return <div className={`relative flex min-w-0 flex-col ${isAutoplayMode ? "pb-28" : ""}`} data-immersive={immersive || undefined}>
    <audio
      ref={audioRef}
      preload="none"
      onEnded={handleAudioEnded}
    />

    {(preloadVoiceUrls.length > 0 || nextBackground) && (
      <div className="hidden" aria-hidden="true">
        {preloadVoiceUrls.map((url) => (
          <audio key={url} src={url} preload="auto" />
        ))}
        {nextBackground && <img src={nextBackground} alt="" />}
      </div>
    )}

    {immersiveBackground && (
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        <img src={immersiveBackground} alt="" className="size-full object-cover" />
        <div className="absolute inset-0 bg-page/60" />
      </div>
    )}

    {renderHeader
      ? renderHeader(controls || null)
      : controls && <div className="mb-2 border-b border-divider pb-2">{controls}</div>}

    <div className="divide-y divide-divider rounded-[2px] bg-paper [overflow-wrap:anywhere]">{blocks.map((block, blockIndex) => {
      switch (block.kind) {
        case "background":
          return <SceneBackground
            key={`bg-${blockIndex}`}
            url={resolveReaderImage(block.url) ?? ""}
            label={block.name ?? t(locale, "story.ui.scene", { n: block.scene })}
            expanded={showBackgrounds}
            line={block.telop}
            isActive={block.telop !== undefined && activeLineIndex === block.telop}
          />;
        case "blank":
          return null;
        case "still":
          return <SceneStill key={`still-${blockIndex}`} url={resolveReaderImage(block.url) ?? ""} caption={block.caption} />;
        case "video":
          return <ClipBlock
            key={`video-${blockIndex}`}
            video={block.video}
            lineIndices={block.lines}
            lineProps={lineProps}
            locale={locale}
            events={clipEvents}
          />;
        case "chat":
          return <ChatBlock key={`chat-${blockIndex}`} title={block.title} locale={locale}>
            {block.lines.map((index) => {
              const line = script.lines[index]!;
              return <ChatBubble
                key={index}
                {...lineProps(index)}
                chatIconUrl={poolMediaActive ? resolveReaderImage(line.chat?.iconUrl) : line.chat?.iconUrl}
              />;
            })}
          </ChatBlock>;
        default:
          return script.lines[block.line]?.kind === "telop"
            ? <TelopLine key={`line-${block.line}`} {...lineProps(block.line)} />
            : <DialogueLine key={`line-${block.line}`} {...lineProps(block.line)} />;
      }
    })}</div>

    {packDownload !== null && (
      <StoryAudioPackProgressBar
        locale={locale}
        layer={layer}
        progress={packDownload}
        onCancel={() => {
          cancelPackPreparation();
          updateAutoplayMode(false);
        }}
      />
    )}

    {isAutoplayMode && activeLineIndex !== null && packDownload === null && (
      <div
        className={`fixed inset-x-2 bottom-[max(8px,env(safe-area-inset-bottom))] mx-auto max-w-[480px] overflow-hidden rounded-[2px] bg-paper shadow-floating ${layer === "modal" ? "z-[60]" : "z-[33]"}`}
        role="group"
        aria-label={t(locale, "story.ui.autoplay")}
      >
        <div className="h-1 bg-divider" aria-hidden="true">
          <div className="h-full bg-primary" style={{ width: `${((activeLineIndex + 1) / script.lines.length) * 100}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 p-1">
          <div className="flex items-center">
            <button
              type="button"
              disabled={activeLineIndex === 0}
              onClick={() => activeLineIndex > 0 && playLine(activeLineIndex - 1)}
              className="icon-button"
              aria-label={t(locale, "storyPlayer.previous")}
            >
              <svg className="fill-current" viewBox="0 0 24 24">
                <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>
              </svg>
            </button>

            <button
              type="button"
              onClick={handleTogglePlayState}
              className="icon-button button-primary"
              aria-label={t(locale, isPlaying ? "storyPlayer.controls.pause" : "storyPlayer.controls.play")}
            >
              {isPlaying ? (
                <svg className="fill-current" viewBox="0 0 24 24">
                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                </svg>
              ) : (
                <svg className="fill-current" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              disabled={activeLineIndex === script.lines.length - 1}
              onClick={() => activeLineIndex < script.lines.length - 1 && playLine(activeLineIndex + 1)}
              className="icon-button"
              aria-label={t(locale, "storyPlayer.controls.next")}
            >
              <svg className="fill-current" viewBox="0 0 24 24">
                <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/>
              </svg>
            </button>
          </div>

          <div className="order-first flex min-w-0 basis-full flex-wrap justify-center gap-x-2 text-center sm:order-none sm:basis-auto sm:flex-col">
            <span className="text-caption text-primary">
              {isPlaying ? t(locale, "story.ui.playing") : t(locale, "story.ui.paused")}
            </span>
            <span className="text-caption tabular-nums text-ink">
              {t(locale, "story.ui.line", { current: activeLineIndex + 1, total: script.lines.length })}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setPlaybackRate((prev) => {
                  if (prev === 1) return 1.25;
                  if (prev === 1.25) return 1.5;
                  if (prev === 1.5) return 2;
                  return 1;
                });
              }}
              className="button button-flat button-small min-w-12 tabular-nums"
            >
              {playbackRate}×
            </button>

            <button
              type="button"
              onClick={stopAutoplay}
              className="icon-button"
              aria-label={t(locale, "actions.close")}
            >
              <svg className="fill-current" viewBox="0 0 24 24">
                <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    )}
  </div>;
}

interface LineViewProps {
  index: number;
  line: StoryLine;
  characterId: number | null;
  isActive: boolean;
  isPlaying: boolean;
  locale: AppLocale;
  onToggle: () => void;
}

function RichText({ line }: { line: StoryLine }) {
  if (!line.rich) return <>{line.text}</>;
  return <>{line.rich.map((run, index) => {
    const className = [run.bold && "font-medium", run.italic && "italic", run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ");
    return <span key={index} className={className || undefined} style={run.scale ? { fontSize: `${run.scale}em`, lineHeight: 1.3 } : undefined}>
      {run.ruby ? <ruby>{run.text}<rp>(</rp><rt className="text-[0.55em]">{run.ruby}</rt><rp>)</rp></ruby> : run.text}
    </span>;
  })}</>;
}

function speakerLabel(line: StoryLine, locale: AppLocale): string {
  if (!line.speaker) return "";
  if (line.speakerStatus === 1) return t(locale, "story.ui.speakerMasked", { name: line.speaker });
  if (line.speakerStatus === 2) return t(locale, "story.ui.speakerHidden", { name: line.speaker });
  return line.speaker;
}

function DialogueLine({ index, line, characterId, isActive, isPlaying, locale, onToggle }: LineViewProps) {
  const assetUrl = useAssetUrl();
  return (
    <button
      type="button"
      id={`story-line-${index}`}
      onClick={onToggle}
      aria-current={isActive ? "true" : undefined}
      className="interactive block w-full p-2 text-left aria-[current=true]:bg-primary-light sm:px-4"
    >
      <span className="mb-1 flex min-h-6 items-center gap-2">
        {characterId && <img src={assetUrl(getCharacterFaceIconUrl(characterId))} alt="" className="size-6 shrink-0 rounded-full object-cover" />}
        <span className={`min-w-0 flex-1 text-label ${isActive ? "text-primary" : "text-muted"}`}>
          {speakerLabel(line, locale) || t(locale, "story.ui.narration")}
        </span>
        {line.voiceUrls[0] && (
          <>
            <span className="sr-only">{t(locale, isPlaying ? "storyPlayer.controls.pause" : "storyPlayer.controls.play")}</span>
            <svg className="size-5 shrink-0 fill-current text-primary" viewBox="0 0 24 24" aria-hidden="true">
              <path d={isPlaying ? "M6 19h4V5H6v14zm8-14v14h4V5h-4z" : "M8 5v14l11-7z"} />
            </svg>
          </>
        )}
      </span>
      <span className="block whitespace-pre-wrap text-base leading-6 text-ink"><RichText line={line} /></span>
    </button>
  );
}

function useImageFailed(url: string) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const onError = () => setFailedUrl(url);
  const ref = (image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) onError();
  };
  return [failedUrl === url, onError, ref] as const;
}

function SceneBackground({ url, label, expanded, line, isActive }: { url: string; label: string; expanded: boolean; line: number | undefined; isActive: boolean }) {
  const [opened, setOpened] = useState(false);
  const [failed, onError, ref] = useImageFailed(url);
  const id = line === undefined ? undefined : `story-line-${line}`;
  if (!url) {
    return <div id={id} className="py-1" aria-hidden="true"><span className="block h-px bg-divider/60" /></div>;
  }
  if (!failed && (expanded || opened)) {
    return <figure id={id} className={`relative overflow-hidden bg-track ${isActive ? "outline-2 outline-primary" : ""}`}>
      <img
        ref={ref}
        src={url}
        alt={label}
        loading="lazy"
        decoding="async"
        onError={onError}
        className="aspect-[3/1] w-full object-cover"
      />
      {!expanded && <button type="button" className="absolute inset-0 cursor-zoom-out" aria-label={label} aria-expanded onClick={() => setOpened(false)} />}
      <figcaption className="pointer-events-none absolute bottom-2 left-2 rounded-[2px] bg-black/75 px-2 py-1 text-caption text-white">{label}</figcaption>
    </figure>;
  }
  return <div id={id} className="flex items-center gap-2 py-1">
    <span className="h-px flex-1 bg-divider/60" aria-hidden="true" />
    <button
      type="button"
      disabled={failed}
      aria-expanded={false}
      onClick={() => setOpened(true)}
      className={`button button-small max-w-[80%] ${isActive ? "button-primary" : "button-secondary"}`}
    >
      <svg className="fill-current" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 4H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1zm-1 12.6-4.3-4.3a1 1 0 0 0-1.4 0L10 15.6l-1.3-1.3a1 1 0 0 0-1.4 0L5 16.6V6h14v10.6zM8.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z" />
      </svg>
      <span className="truncate">{label}</span>
    </button>
    <span className="h-px flex-1 bg-divider/60" aria-hidden="true" />
  </div>;
}

function TelopLine({ index, line, isActive, onToggle }: LineViewProps) {
  return (
    <button
      id={`story-line-${index}`}
      type="button"
      onClick={onToggle}
      aria-current={isActive ? "true" : undefined}
      className="interactive block min-h-10 w-full whitespace-pre-wrap p-2 text-center text-label text-muted aria-[current=true]:bg-primary-light aria-[current=true]:text-primary-text"
    >
      <RichText line={line} />
    </button>
  );
}

function SceneStill({ url, caption }: { url: string; caption: string | undefined }) {
  const [failed, onError, ref] = useImageFailed(url);
  if (!url || failed) return null;
  return <figure className="min-w-0 overflow-hidden">
    <img ref={ref} src={url} alt={caption ?? ""} width={1920} height={1080} loading="lazy" decoding="async" onError={onError} className="h-auto w-full bg-track" />
    {caption && <figcaption className="whitespace-pre-line border-t border-divider p-2 text-sm sm:px-4 leading-6 text-muted">{caption}</figcaption>}
  </figure>;
}

interface ClipEvents {
  onTimeUpdate: (videoId: number, time: number) => void;
  onPlay: (videoId: number) => void;
  onPause: (videoId: number, ended: boolean) => void;
  onEnded: (videoId: number) => void;
  register: (videoId: number, video: HTMLVideoElement | null) => void;
}

function clipSubtitles(lines: StoryLine[]): string {
  const time = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    const pad = (value: number, width = 2) => String(value).padStart(width, "0");
    return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
  };
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n{2,}/g, "\n");
  const cues = lines.flatMap((line) => line.cue && line.cue.end > line.cue.start
    ? [`${time(line.cue.start)} --> ${time(line.cue.end)}\n${line.speaker ? `<v ${escape(line.speaker)}>` : ""}${escape(line.text)}`]
    : []);
  return ["WEBVTT", ...cues].join("\n\n") + "\n";
}

function ClipBlock({ video, lineIndices, lineProps, locale, events }: {
  video: StoryVideo;
  lineIndices: number[];
  lineProps: (index: number) => LineViewProps;
  locale: AppLocale;
  events: ClipEvents;
}) {
  const [failed, setFailed] = useState(false);
  const [trackUrl, setTrackUrl] = useState<string | null>(null);
  const [onScreen, setOnScreen] = useState<number | undefined>(undefined);
  const [listOpen, setListOpen] = useState(false);
  const trackRef = useRef<HTMLTrackElement | null>(null);
  const items = lineIndices.map(lineProps);
  const lines = items.map((item) => item.line);
  const subtitles = clipSubtitles(lines);

  useEffect(() => {
    if (!lines.some((line) => line.cue)) return;
    const url = URL.createObjectURL(new Blob([subtitles], { type: "text/vtt" }));
    setTrackUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [subtitles]);

  // A track added after load is not shown by default.
  useEffect(() => {
    if (trackUrl && trackRef.current) trackRef.current.track.mode = "showing";
  }, [trackUrl]);

  return <section className="min-w-0 overflow-hidden">
    <header className="flex min-w-0 items-center gap-2 border-b border-divider p-2 sm:px-4">
      <svg className="h-4 w-4 shrink-0 fill-current text-primary" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z" />
      </svg>
      <span className="shrink-0 text-caption text-primary">{t(locale, "story.ui.clip")}</span>
      {video.note && <span lang="ja" className="truncate text-caption text-muted">{video.note}</span>}
    </header>
    {failed ? (
      <p className="grid place-items-center bg-track p-4 text-center text-label text-muted" style={{ aspectRatio: `${video.width} / ${video.height}` }}>
        {t(locale, "story.ui.clipUnavailable")}
      </p>
    ) : (
      <video
        src={video.url}
        controls
        playsInline
        preload="metadata"
        onPlay={() => events.onPlay(video.id)}
        onPause={(event) => events.onPause(video.id, event.currentTarget.ended)}
        onEnded={() => events.onEnded(video.id)}
        onTimeUpdate={(event) => {
          const time = event.currentTarget.currentTime;
          setOnScreen(cueLineAt(lines, lines.map((_, position) => position), time));
          events.onTimeUpdate(video.id, time);
        }}
        onError={() => setFailed(true)}
        ref={(element) => {
          events.register(video.id, element);
          // A load that failed before hydration fired no onError.
          if (element?.error) setFailed(true);
        }}
        className="block w-full bg-black"
        style={{ aspectRatio: `${video.width} / ${video.height}` }}
      >
        {trackUrl && <track ref={trackRef} kind="subtitles" srcLang={locale} label={t(locale, "story.ui.subtitles")} src={trackUrl} default />}
      </video>
    )}
    {items.length > 0 && !failed && (
      <div className="flex justify-center border-t border-divider p-1.5">
        <button
          type="button"
          aria-expanded={listOpen}
          onClick={() => setListOpen((open) => !open)}
          className="button button-flat button-small"
        >
          {listOpen ? t(locale, "story.ui.hideSubtitleList") : t(locale, "story.ui.showSubtitleList", { count: items.length })}
          <svg className={`fill-current ${listOpen ? "rotate-180" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
          </svg>
        </button>
      </div>
    )}
    {items.length > 0 && (listOpen || failed) && <ol className="divide-y divide-divider border-t border-divider">
      {items.map((item, position) => <ClipLine key={item.index} {...item} onScreen={onScreen === position} />)}
    </ol>}
  </section>;
}

function ClipLine({ index, line, characterId, isActive, onScreen, onToggle }: LineViewProps & { onScreen: boolean }) {
  const assetUrl = useAssetUrl();
  return (
    <li id={`story-line-${index}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-current={isActive || onScreen ? "true" : undefined}
        className="interactive flex min-h-10 w-full items-start gap-2 p-2 text-left aria-[current=true]:bg-primary-light sm:px-4"
      >
        {characterId && <img src={assetUrl(getCharacterFaceIconUrl(characterId))} alt="" className="size-6 shrink-0 rounded-full object-cover" />}
        <span className="min-w-0 whitespace-pre-wrap text-sm leading-6">
          {line.speaker && <span className="mr-2 font-medium text-primary">{line.speaker}</span>}
          <RichText line={line} />
        </span>
      </button>
    </li>
  );
}

function ChatBlock({ title, locale, children }: { title: string; locale: AppLocale; children: ReactNode }) {
  return <section className="mx-auto w-full max-w-lg bg-subtle">
    <header className="flex items-center gap-2 border-b border-divider bg-paper p-2 sm:px-4">
      <svg className="h-4 w-4 shrink-0 fill-current text-primary" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H8l-4 4V5a1 1 0 0 1 1-1z" />
      </svg>
      <span className="truncate text-label text-ink">{title || t(locale, "story.ui.chat")}</span>
    </header>
    <ol className="space-y-2 p-2">{children}</ol>
  </section>;
}

function ChatBubble({ index, line, characterId, isActive, onToggle, chatIconUrl }: LineViewProps & { chatIconUrl?: string | undefined }) {
  const outgoing = line.chat?.outgoing ?? false;
  const assetUrl = useAssetUrl();
  const avatar = assetUrl(chatIconUrl || (characterId ? getCharacterFaceIconUrl(characterId) : undefined)) || undefined;
  return (
    <li id={`story-line-${index}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-current={isActive ? "true" : undefined}
        className={`flex w-full items-end gap-2 text-left ${outgoing ? "flex-row-reverse" : ""}`}
      >
        <ChatAvatar url={avatar} name={line.speaker} />
        <span className={`flex min-w-0 max-w-[80%] flex-col ${outgoing ? "items-end" : "items-start"}`}>
          {!outgoing && line.speaker && <span className="mb-1 px-1 text-caption text-muted">{line.speaker}</span>}
          <span className={`whitespace-pre-wrap rounded-[2px] p-2 text-sm leading-6 ${outgoing ? "bg-primary-light text-primary-text" : "bg-paper text-ink"} ${isActive ? "outline-2 outline-primary" : ""}`}>
            <RichText line={line} />
          </span>
        </span>
      </button>
    </li>
  );
}

function ChatAvatar({ url, name }: { url: string | undefined; name: string }) {
  const [failed, onError, ref] = useImageFailed(url ?? "");
  const className = "h-8 w-8 shrink-0 rounded-full border border-divider bg-track";
  if (url && !failed) return <img ref={ref} src={url} alt="" loading="lazy" onError={onError} className={`${className} object-cover`} />;
  return <span className={`${className} grid place-items-center text-caption text-muted`} aria-hidden="true">{Array.from(name)[0] ?? ""}</span>;
}
