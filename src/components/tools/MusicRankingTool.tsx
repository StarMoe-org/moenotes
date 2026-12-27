"use client";

import { useEffect, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { PRIMARY_SERVER } from "@/config/servers";
import { moveReleaseUrls } from "@/lib/assets/release";
import { entityServer, type ServerFaceted } from "@/lib/servers/facets";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import MusicRanking from "@/components/music/MusicRanking";
import MusicSelectDialog from "@/components/music/MusicSelectDialog";
import { replaceUrl } from "@/lib/browser/history";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import { getMusicRankingHref, parseMusicRankingSearch } from "@/lib/game-api/links";
import type { DeckCardLookup } from "@/lib/game-api/music-ranking";
import type { MusicViewModel } from "@/lib/music/data";
import { getRoutePathById } from "@/lib/route/registry";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  songs: ServerFaceted<MusicViewModel>[];
  deckCards: DeckCardLookup;
}

export default function MusicRankingTool({ locale, songs: allSongs, deckCards }: Props) {
  const songs = useMemo(() => allSongs.map((song) => moveReleaseUrls(song, entityServer(song, PRIMARY_SERVER))), [allSongs]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const { showSpoiler, now } = useSpoilerSetting();
  const song = useMemo(() => songs.find((entry) => entry.id === selectedId) ?? null, [songs, selectedId]);
  const isUnreleased = Boolean(song?.startAt && isSpoiler(song.startAt, now));

  useEffect(() => {
    const musicId = parseMusicRankingSearch(window.location.search);
    if (musicId !== null && songs.some((entry) => entry.id === musicId)) setSelectedId(musicId);
    setRestored(true);
  }, [songs]);

  useEffect(() => {
    if (!restored || dialogOpen) return;
    replaceUrl(getMusicRankingHref(locale, song?.id));
  }, [restored, dialogOpen, song, locale]);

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
      {song ? (
        <>
          <div className="paper flex flex-wrap items-center gap-2 p-2 sm:px-4">
            <a
              href={localizePath(`${getRoutePathById("music")}/${song.id}`, locale)}
              className="group flex min-w-0 flex-1 basis-48 items-center gap-2"
              title={t(locale, "music.openDetail", { title: song.title })}
            >
              <img className="size-12 shrink-0 rounded-[2px] bg-subtle object-cover" src={song.jacketUrl} alt="" />
              <span className="min-w-0">
                <span className="block truncate text-subtitle text-ink group-hover:text-primary">
                  {song.title}
                </span>
                <span className="mt-1 flex min-w-0 items-center gap-1.5 text-caption text-muted">
                  {song.bandId > 0 && <img className="h-4 w-auto shrink-0 object-contain" src={getBandSmallIconUrl(song.bandId)} alt="" aria-hidden="true" />}
                  <span className="truncate">{song.bandName}</span>
                </span>
              </span>
            </a>
            <ChangeSongButton onClick={openDialog} label={t(locale, "musicRanking.changeSong")} />
          </div>
          <MusicRanking key={song.id} locale={locale} musicId={song.id} cards={deckCards} />
        </>
      ) : (
        <div className="paper p-4 text-center">
          <div className="flex justify-center">
            <ChangeSongButton onClick={openDialog} label={t(locale, "musicRanking.chooseSong")} />
          </div>
        </div>
      )}

      <MusicSelectDialog
        locale={locale}
        songs={songs}
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        current={song ? { musicId: song.id, difficulty: song.difficulties.at(-1)?.difficulty ?? "expert" } : null}
        onSelect={(selection) => setSelectedId(selection.song.id)}
        sortPage="music-ranking"
        songOnly
      />
    </div>
  );
}

function ChangeSongButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="button button-secondary"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 18V6l10-2v12" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" />
      </svg>
      {label}
    </button>
  );
}
