"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@mui/material/Button";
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
import { pickerDraftActions, togglePickEntry } from "@/lib/music/picker-draft";

export interface MusicSelection {
  song: MusicViewModel;
  difficulty: MusicDifficulty;
}

export interface MusicPickerEntry {
  musicId: number;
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
  /** Require explicit confirmation via the bottom action bar instead of closing immediately on click. */
  confirmSelection?: boolean;
  /** Optional multi-selection mode (e.g. Gekisou Arena song pool) with an explicit confirmation bar. */
  multiple?: {
    entries: readonly MusicPickerEntry[];
    max: number;
    onConfirm: (entries: MusicPickerEntry[]) => void;
  };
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
  confirmSelection = false,
  multiple,
}: MusicSelectDialogProps) {
  const { showSpoiler, now } = useSpoilerSetting();
  const visibleSongs = useMemo(() => {
    if (showSpoiler) return songs;
    return songs.filter((song) => !isSpoiler(song.startAt, now));
  }, [songs, showSpoiler, now]);

  // Lives outside the modal body, so the filters survive closing and reopening.
  const music = useMusicFilters(visibleSongs, locale, sortPage);
  const gridRef = useRef<HTMLUListElement>(null);
  const [draft, setDraft] = useState<MusicSelection | null>(null);
  const [draftEntries, setDraftEntries] = useState<MusicPickerEntry[]>([]);
  /** Initialize the draft once per opening: `multiple`/`current` are rebuilt on every parent render. */
  const draftOpened = useRef(false);

  useEffect(() => {
    if (!open) {
      draftOpened.current = false;
      return;
    }
    if (draftOpened.current) return;
    draftOpened.current = true;
    if (multiple) {
      setDraftEntries([...multiple.entries]);
    } else if (confirmSelection) {
      const matched = current ? songs.find((item) => item.id === current.musicId) : undefined;
      setDraft(matched && current ? { song: matched, difficulty: current.difficulty } : null);
    }
  }, [open, confirmSelection, multiple, current, songs]);

  const currentId = multiple
    ? (draftEntries[0]?.musicId ?? null)
    : confirmSelection
      ? (draft?.song.id ?? current?.musicId ?? null)
      : (current?.musicId ?? null);

  useEffect(() => {
    if (!open || currentId === null) return;
    const frame = requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-song-id="${currentId}"]`)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, currentId]);

  const pick = (song: MusicViewModel, difficulty: MusicDifficulty) => {
    if (multiple) {
      setDraftEntries((prev) => togglePickEntry(prev, { musicId: song.id, difficulty }, multiple.max));
      return;
    }
    if (confirmSelection) {
      setDraft({ song, difficulty });
      return;
    }
    onSelect({ song, difficulty });
    onClose();
  };

  const confirmSingle = (selection: MusicSelection) => {
    onSelect(selection);
    onClose();
  };

  const showConfirmBar = confirmSelection || Boolean(multiple);
  const songTitleResolver = useSongTitle();

  return (
    <Modal isOpen={open} onClose={onClose} title={title ?? t(locale, "music.picker.title")} closeLabel={t(locale, "actions.close")} size="xl">
      <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 lg:sticky lg:top-0">
          <MusicFilters locale={locale} controller={music} variant="card" />
        </div>

        <div className="min-w-0">
          <p className={showConfirmBar ? "mb-2 text-caption text-muted" : "sr-only"}>
            {t(
              locale,
              multiple
                ? "music.picker.multiHint"
                : confirmSelection
                  ? "music.picker.confirmHint"
                  : songOnly
                    ? "music.picker.songHint"
                    : "music.picker.hint",
            )}
          </p>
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
              {music.sorted.map((song) => {
                const entryDiffs = multiple
                  ? draftEntries.filter((entry) => entry.musicId === song.id).map((entry) => entry.difficulty)
                  : [];
                const activeDiff = multiple
                  ? (entryDiffs[0] ?? null)
                  : confirmSelection
                    ? (draft?.song.id === song.id ? draft.difficulty : null)
                    : (song.id === currentId ? current?.difficulty ?? null : null);
                return (
                  <SongOption
                    key={song.id}
                    locale={locale}
                    song={song}
                    current={activeDiff}
                    multiple={Boolean(multiple)}
                    selectedDifficulties={multiple ? entryDiffs : activeDiff ? [activeDiff] : []}
                    preferred={confirmSelection ? (draft?.difficulty ?? current?.difficulty ?? "expert") : (current?.difficulty ?? "expert")}
                    songOnly={songOnly}
                    onPick={(difficulty) => pick(song, difficulty)}
                    onDoubleConfirm={confirmSelection && !multiple ? (difficulty) => confirmSingle({ song, difficulty }) : undefined}
                  />
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {showConfirmBar && (
        <div className="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-divider bg-paper px-3 py-2.5">
          {multiple ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="text-label text-ink">
                  {t(locale, "music.picker.poolSelected", { count: draftEntries.length, max: multiple.max })}
                </p>
                {draftEntries.length > 0 && (
                  <p className="truncate text-caption text-muted">
                    {draftEntries
                      .map((entry) => {
                        const s = songs.find((item) => item.id === entry.musicId);
                        return `${s ? songTitleResolver(s) : entry.musicId} (${entry.difficulty.toUpperCase()})`;
                      })
                      .join(" · ")}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {draftEntries.length > 0 && (
                  <Button variant="text" size="small" onClick={() => setDraftEntries([])}>
                    {t(locale, "music.picker.clear")}
                  </Button>
                )}
                <Button variant="text" size="small" onClick={() => pickerDraftActions(draftEntries, multiple.onConfirm, onClose).cancel()}>
                  {t(locale, "music.picker.cancel")}
                </Button>
                <Button
                  variant="contained"
                  size="small"
                  onClick={() => pickerDraftActions(draftEntries, multiple.onConfirm, onClose).confirm()}
                >
                  {t(locale, "music.picker.confirm")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {draft ? (
                  <>
                    <img className="h-9 w-9 shrink-0 rounded-sm object-cover" src={draft.song.jacketUrl} alt="" />
                    <span className="truncate text-label text-ink">
                      {t(locale, songOnly ? "music.picker.selectedSongOnlyLabel" : "music.picker.selectedLabel", {
                        title: songTitleResolver(draft.song),
                        difficulty: draft.difficulty.toUpperCase(),
                      })}
                    </span>
                  </>
                ) : (
                  <span className="text-caption text-muted">{t(locale, "music.picker.emptySelection")}</span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button variant="text" size="small" onClick={onClose}>
                  {t(locale, "music.picker.cancel")}
                </Button>
                <Button
                  variant="contained"
                  size="small"
                  disabled={!draft}
                  onClick={() => draft && confirmSingle(draft)}
                >
                  {t(locale, "music.picker.confirm")}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

function SongOption({ locale, song, current, multiple, selectedDifficulties, preferred, songOnly, onPick, onDoubleConfirm }: {
  locale: AppLocale;
  song: MusicViewModel;
  current: MusicDifficulty | null;
  multiple: boolean;
  selectedDifficulties: readonly MusicDifficulty[];
  preferred: MusicDifficulty;
  songOnly: boolean;
  onPick: (difficulty: MusicDifficulty) => void;
  onDoubleConfirm?: ((difficulty: MusicDifficulty) => void) | undefined;
}) {
  const coverDifficulty = song.difficulties.some((entry) => entry.difficulty === preferred)
    ? preferred
    : song.difficulties.at(-1)?.difficulty;
  const selected = current !== null || selectedDifficulties.length > 0;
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
        onDoubleClick={() => coverDifficulty && onDoubleConfirm?.(coverDifficulty)}
        aria-label={t(locale, "music.picker.pickSong", { title })}
        aria-pressed={multiple ? Boolean(coverDifficulty && selectedDifficulties.includes(coverDifficulty)) : undefined}
        className="block w-full text-left focus-visible:outline-offset-[-2px]"
      >
        <span className="relative block aspect-square w-full overflow-hidden bg-subtle">
          <img className="h-full w-full object-cover" src={song.jacketUrl} alt="" loading="lazy" />
          {song.bandId > 0 && (
            <img
              className="absolute left-2 top-2 h-5 w-auto object-contain"
              src={getBandSmallIconUrl(song.bandId)}
              alt=""
              aria-hidden="true"
              onError={(event) => { (event.target as HTMLElement).style.display = "none"; }}
            />
          )}
          {selected && (
            <span className="absolute right-1.5 top-1.5 rounded-sm bg-primary px-1.5 py-0.5 text-caption font-medium text-on-primary">
              {t(locale, "music.picker.selectedBadge")}
            </span>
          )}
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
          const isDiffSelected = selectedDifficulties.includes(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPick(key)}
              onDoubleClick={() => onDoubleConfirm?.(key)}
              aria-label={t(locale, "music.picker.pickDifficulty", { title, difficulty: label })}
              aria-pressed={isDiffSelected}
              title={label}
              className={`min-h-10 rounded border py-0.5 text-center hover:underline ${DIFFICULTY_CHIP_CLASSES[key]} ${ isDiffSelected ? "ring-2 ring-primary ring-offset-1 ring-offset-paper" : "" }`}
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
