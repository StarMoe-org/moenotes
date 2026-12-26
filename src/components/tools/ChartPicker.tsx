"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { PRIMARY_SERVER } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { moveReleaseUrls } from "@/lib/assets/release";
import { replaceUrl } from "@/lib/browser/history";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import type { MusicViewModel } from "@/lib/music/data";
import { DIFFICULTY_CHIP_CLASSES, MUSIC_DIFFICULTIES, type MusicDifficulty } from "@/lib/music/difficulty";
import { parseChartPreviewSearch, type ChartPreviewTarget } from "@/lib/music/chart-preview";
import { getRoutePathById } from "@/lib/route/registry";
import { entityServer, type ServerFaceted } from "@/lib/servers/facets";
import MusicSelectDialog from "@/components/music/MusicSelectDialog";
import { useSongTitle } from "@/lib/music/title-preference";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  songs: ServerFaceted<MusicViewModel>[];
  /** The page's own address, with the chart that is open. */
  getHref: (locale: AppLocale, target?: ChartPreviewTarget) => string;
  /** The chart cannot be changed now. */
  disabled?: boolean;
  children: (song: MusicViewModel, difficulty: MusicDifficulty) => ReactNode;
}

/** A page around one chart: the song and difficulty in its address, a bar to change them, and `children` below. */
export default function ChartPicker({ locale, songs: allSongs, getHref, disabled = false, children }: Props) {
  const songs = useMemo(() => allSongs.map((song) => moveReleaseUrls(song, entityServer(song, PRIMARY_SERVER))), [allSongs]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [preferred, setPreferred] = useState<MusicDifficulty>("expert");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const { showSpoiler, now } = useSpoilerSetting();

  const song = useMemo(() => songs.find((entry) => entry.id === selectedId) ?? null, [songs, selectedId]);
  const difficulty = song ? resolveDifficulty(song, preferred) : null;
  const isUnreleased = Boolean(song?.startAt && isSpoiler(song.startAt, now));

  useEffect(() => {
    const { musicId, difficulty: requested } = parseChartPreviewSearch(window.location.search);
    if (musicId !== null && songs.some((entry) => entry.id === musicId)) {
      setSelectedId(musicId);
      if (requested) setPreferred(requested);
    }
    setRestored(true);
  }, [songs]);

  useEffect(() => {
    if (!restored || dialogOpen) return;
    replaceUrl(song && difficulty ? getHref(locale, { musicId: song.id, difficulty }) : getHref(locale));
  }, [restored, dialogOpen, song, difficulty, locale, getHref]);

  const openDialog = () => setDialogOpen(true);

  if (!showSpoiler && isUnreleased) {
    return (
      <div className="space-y-2">
        <SpoilerNotice locale={locale} />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {song && difficulty ? (
        <>
          <ChartHeader locale={locale} song={song} difficulty={difficulty} disabled={disabled} onDifficulty={setPreferred} onChangeSong={openDialog} />
          {children(song, difficulty)}
        </>
      ) : (
        <StageEmpty locale={locale} onChooseSong={openDialog} />
      )}
      <p className="px-1 text-right text-caption text-muted">{t(locale, "chartPreview3d.credit")}</p>

      <MusicSelectDialog
        locale={locale}
        songs={songs}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        current={song && difficulty ? { musicId: song.id, difficulty } : null}
        onSelect={(selection) => {
          setSelectedId(selection.song.id);
          setPreferred(selection.difficulty);
        }}
      />
    </div>
  );
}

function ChartHeader({ locale, song, difficulty, disabled, onDifficulty, onChangeSong }: {
  locale: AppLocale;
  song: MusicViewModel;
  difficulty: MusicDifficulty;
  disabled: boolean;
  onDifficulty: (difficulty: MusicDifficulty) => void;
  onChangeSong: () => void;
}) {
  const current = song.difficulties.find((entry) => entry.difficulty === difficulty);
  const title = useSongTitle()(song);
  return (
    <div className="paper flex flex-wrap items-center gap-2 p-2 sm:px-4">
      <a
        href={localizePath(`${getRoutePathById("music")}/${song.id}`, locale)}
        className="group flex min-w-0 flex-1 basis-48 items-center gap-2"
        title={t(locale, "music.openDetail", { title })}
      >
        <img
          className="size-12 shrink-0 rounded-[2px] bg-subtle object-cover"
          src={song.jacketUrl}
          alt=""
        />
        <span className="min-w-0">
          <span className="block truncate text-subtitle text-ink group-hover:text-primary">
            {title}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-1.5 text-caption text-muted">
            <img className="h-4 w-auto shrink-0 object-contain" src={getBandSmallIconUrl(song.bandId)} alt="" aria-hidden="true" />
            <span className="truncate">{song.bandName}</span>
            {current && <span className="shrink-0">· {t(locale, "music.notesCount", { count: current.notesCount })}</span>}
          </span>
        </span>
      </a>

      <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
        <div role="radiogroup" aria-label={t(locale, "chartPreview3d.difficulty")} className="grid min-w-0 flex-1 grid-cols-4 gap-1">
          {MUSIC_DIFFICULTIES.map((key) => {
            const entry = song.difficulties.find((item) => item.difficulty === key);
            const checked = key === difficulty;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={checked}
                disabled={!entry || (disabled && !checked)}
                onClick={() => onDifficulty(key)}
                className={`min-w-0 rounded-[2px] border px-1 py-1 text-center [overflow-wrap:anywhere] sm:min-w-16 disabled:cursor-not-allowed disabled:opacity-35 ${DIFFICULTY_CHIP_CLASSES[key]} ${ checked ? "ring-2 ring-inset ring-primary" : "hover:border-primary" }`}
              >
                <span className="block text-caption">{t(locale, `music.difficultyLevels.${key}`)}</span>
                <span className="block font-mono text-label">{entry ? entry.displayLevel : "-"}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onChangeSong}
          disabled={disabled}
          className="button button-secondary"
        >
          <MusicGlyph />
          {t(locale, "chartPreview3d.changeSong")}
        </button>
      </div>
    </div>
  );
}

function StageEmpty({ locale, onChooseSong }: { locale: AppLocale; onChooseSong: () => void }) {
  return (
    <div className="paper grid min-h-40 place-items-center p-4">
      <div className="relative">
        <button
          type="button"
          onClick={onChooseSong}
          className="button button-primary"
        >
          <MusicGlyph />
          {t(locale, "chartPreview3d.chooseSong")}
        </button>
      </div>
    </div>
  );
}

function MusicGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 18V6l10-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" />
    </svg>
  );
}

function resolveDifficulty(song: MusicViewModel, preferred: MusicDifficulty): MusicDifficulty | null {
  if (song.difficulties.some((entry) => entry.difficulty === preferred)) return preferred;
  return song.difficulties.at(-1)?.difficulty ?? null;
}
