"use client";

import { useEffect, useMemo, useRef } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import Modal from "@/components/shared/Modal";
import SongLevels from "./SongLevels";
import MusicFilters, { useMusicFilters } from "@/components/music/MusicFilters";
import { useSongTitle } from "@/lib/music/title-preference";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import type { MusicViewModel } from "@/lib/music/data";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";
import {
  DIFFICULTY_CHIP_CLASSES,
  DIFFICULTY_SHORT_LABELS,
  MUSIC_DIFFICULTIES,
  type MusicDifficulty,
} from "@/lib/music/difficulty";

export interface MusicSelection {
  song: MusicViewModel;
  difficulty: MusicDifficulty;
}

interface MusicSelectDialogProps {
  locale: AppLocale;
  songs: readonly MusicViewModel[];
  open: boolean;
  onClose: () => void;
  onSelect: (selection: MusicSelection) => void;
  current?: { musicId: number; difficulty: MusicDifficulty } | null;
  title?: string;
  sortPage?: string;
  songOnly?: boolean;
}

export default function MusicSelectDialog({
  locale,
  songs,
  open,
  onClose,
  onSelect,
  current = null,
  title,
  sortPage = "music-select",
  songOnly = false,
}: MusicSelectDialogProps) {
  const { showSpoiler, now } = useSpoilerSetting();
  const visibleSongs = useMemo(() => {
    if (showSpoiler) return songs;
    return songs.filter((song) => !isSpoiler(song.startAt, now));
  }, [songs, showSpoiler, now]);

  // Lives outside the modal body, so the filters survive closing and reopening.
  const music = useMusicFilters(visibleSongs, locale, sortPage);
  const gridRef = useRef<HTMLUListElement>(null);
  const currentId = current?.musicId ?? null;

  useEffect(() => {
    if (!open || currentId === null) return;
    const frame = requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-song-id="${currentId}"]`)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, currentId]);

  const pick = (song: MusicViewModel, difficulty: MusicDifficulty) => {
    onSelect({ song, difficulty });
    onClose();
  };

  return (
    <Modal isOpen={open} onClose={onClose} title={title ?? t(locale, "music.picker.title")} closeLabel={t(locale, "actions.close")} size="xl">
      <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 lg:sticky lg:top-0">
          <MusicFilters locale={locale} controller={music} variant="card" />
        </div>

        <div className="min-w-0">
          <p className="sr-only">{t(locale, songOnly ? "music.picker.songHint" : "music.picker.hint")}</p>
          {music.sorted.length === 0 ? (
            <div className="py-5 text-center">
              <p className="text-subtitle">{t(locale, "music.emptyTitle")}</p>
              <button
                type="button"
                onClick={music.reset}
                className="button button-flat button-small mt-2"
              >
                {t(locale, "music.reset")}
              </button>
            </div>
          ) : (
            <ul ref={gridRef} aria-label={t(locale, "music.picker.listLabel")} className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {music.sorted.map((song) => (
                <SongOption
                  key={song.id}
                  locale={locale}
                  song={song}
                  current={song.id === currentId ? current?.difficulty ?? null : null}
                  preferred={current?.difficulty ?? "expert"}
                  songOnly={songOnly}
                  onPick={(difficulty) => pick(song, difficulty)}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

function SongOption({ locale, song, current, preferred, songOnly, onPick }: {
  locale: AppLocale;
  song: MusicViewModel;
  current: MusicDifficulty | null;
  preferred: MusicDifficulty;
  songOnly: boolean;
  onPick: (difficulty: MusicDifficulty) => void;
}) {
  const coverDifficulty = song.difficulties.some((entry) => entry.difficulty === preferred)
    ? preferred
    : song.difficulties.at(-1)?.difficulty;
  const selected = current !== null;
  const title = useSongTitle()(song);

  return (
    <li
      data-song-id={song.id}
      className={`list-card @container min-w-0 overflow-hidden ${selected ? "ring-2 ring-primary" : ""}`}
    >
      <button
        type="button"
        disabled={!coverDifficulty}
        onClick={() => coverDifficulty && onPick(coverDifficulty)}
        aria-label={t(locale, "music.picker.pickSong", { title })}
        className="block w-full text-left focus-visible:outline-offset-[-2px]"
      >
        <span className="relative block aspect-square w-full overflow-hidden bg-subtle">
          <img className="h-full w-full object-cover" src={song.jacketUrl} alt="" loading="lazy" />
          <img
            className="absolute left-2 top-2 h-5 w-auto object-contain"
            src={getBandSmallIconUrl(song.bandId)}
            alt=""
            aria-hidden="true"
            onError={(event) => { (event.target as HTMLElement).style.display = "none"; }}
          />
        </span>
        <span className="block px-2 py-1.5">
          <span className={`block truncate text-label ${selected ? "text-primary" : "text-ink"}`}>
            {title}
          </span>
          <span className="block truncate text-caption text-muted">{song.bandName}</span>
        </span>
        {songOnly && (
          <span className="block border-t border-divider py-1.5" aria-hidden="true">
            <SongLevels song={song} locale={locale} />
          </span>
        )}
      </button>

      {!songOnly && <div className="grid grid-cols-2 gap-1 p-1 @min-[160px]:grid-cols-4">
        {MUSIC_DIFFICULTIES.map((key) => {
          const entry = song.difficulties.find((item) => item.difficulty === key);
          if (!entry) return <span key={key} aria-hidden="true" />;
          const label = t(locale, `music.difficultyLevels.${key}`);
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPick(key)}
              aria-label={t(locale, "music.picker.pickDifficulty", { title, difficulty: label })}
              aria-pressed={current === key}
              title={label}
              className={`min-h-10 rounded border py-0.5 text-center hover:underline ${DIFFICULTY_CHIP_CLASSES[key]} ${ current === key ? "ring-2 ring-primary ring-offset-1 ring-offset-paper" : "" }`}
            >
              <DifficultyChipFace difficulty={key} level={entry.displayLevel} />
            </button>
          );
        })}
      </div>}
    </li>
  );
}

function DifficultyChipFace({ difficulty, level }: { difficulty: MusicDifficulty; level: number }) {
  return (
    <>
      <span className="block text-caption">{DIFFICULTY_SHORT_LABELS[difficulty]}</span>
      <span className="block text-caption tabular-nums">{level}</span>
    </>
  );
}
