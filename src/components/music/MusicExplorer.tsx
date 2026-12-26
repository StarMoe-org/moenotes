"use client";

import { useEffect, useCallback, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import { FilterButton, FilterSection } from "@/components/shared/BaseFilters";
import CollectionToolbar from "@/components/shared/CollectionToolbar";
import CollectionViewSwitch, { useCollectionView } from "@/components/shared/CollectionViewSwitch";
import AudioPlayButton from "@/components/shared/AudioPlayButton";
import type { ServerFaceted } from "@/lib/servers/facets";
import { serverOnlyLabel, useServerAssetUrl, useServerList } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { setQueue } from "@/lib/audio/player";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import type { MusicViewModel } from "@/lib/music/data";
import SongLevels from "./SongLevels";
import { parseMusicFilters, serializeMusicFilters } from "@/lib/music/filter";
import { formatBpm, formatDuration } from "@/lib/music/metrics";
import { useSongTitle } from "@/lib/music/title-preference";
import { songQueue, songTrack } from "@/lib/music/tracks";
import { useChartMetrics } from "@/lib/music/use-chart-metrics";
import MusicFilters, { chartMetricsOf, useMusicFilters, type MusicFiltersController } from "@/components/music/MusicFilters";
import MusicProgressView, { PROGRESS_FILTERS } from "@/components/music/MusicProgressView";
import type { SongProgressFilter } from "@/lib/music/song-progress";
import MusicTable, { songHref } from "@/components/music/MusicTable";
import SongCard from "@/components/music/SongCard";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  initialSongs: ServerFaceted<MusicViewModel>[];
  servers: GameServer[];
  categories?: Array<[number, string]>;
}

const VIEWS = ["grid", "list", "table", "progress"] as const;

export default function MusicExplorer({ locale, servers, initialSongs, categories = [] }: Props) {
  const memory = useListPageMemory("music");
  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const [view, setView] = useCollectionView("music", VIEWS, "grid");
  const [progressFilter, setProgressFilter] = useState<SongProgressFilter>("all");

  const { server, items: songs } = useServerList(locale, servers, initialSongs);
  const visibleSongs = useMemo(() => {
    if (showSpoiler) return songs;
    return songs.filter((song) => !isSpoiler(song.startAt, now));
  }, [songs, showSpoiler, now]);
  const { index: metrics } = useChartMetrics(locale, server);
  const categoryNames = useMemo(() => new Map(categories), [categories]);
  const music = useMusicFilters(visibleSongs, locale, "music", { metrics, categories: categoryNames });
  const { filters, setFilters } = music;
  const titleOf = useSongTitle();
  const assetUrl = useServerAssetUrl(server);
  const timeZone = useDisplayTimeZone();

  useEffect(() => {
    setFilters(parseMusicFilters(memory.state?.filtersHash));
  }, [memory.state?.filtersHash, setFilters]);

  useEffect(() => {
    if (!memory.state?.scrollY) return;
    const targetY = memory.state.scrollY;

    const handle = window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY });
    });

    return () => {
      window.cancelAnimationFrame(handle);
    };
  }, [memory.state?.scrollY]);

  const saveCurrentState = useCallback(() => {
    memory.saveState({ scrollY: window.scrollY, filtersHash: serializeMusicFilters(filters) });
  }, [filters, memory]);

  useEffect(() => {
    window.addEventListener("beforeunload", saveCurrentState);
    return () => {
      window.removeEventListener("beforeunload", saveCurrentState);
      saveCurrentState();
    };
  }, [saveCurrentState]);

  const resetFilters = () => {
    music.reset();
    setProgressFilter("all");
    memory.clearState();
  };

  const quickFilterContent = (
    <MusicFilters
      locale={locale}
      controller={music}
      extraActive={view === "progress" && progressFilter !== "all"}
      onReset={resetFilters}
    >
      {view === "progress" && (
        <FilterSection title={t(locale, "songProgress.filterLabel")}>
          <div className="flex flex-wrap gap-2">
            {PROGRESS_FILTERS.map((item) => (
              <FilterButton
                key={item}
                active={progressFilter === item}
                onClick={() => setProgressFilter(item)}
              >
                {t(locale, `songProgress.filters.${item}`)}
              </FilterButton>
            ))}
          </div>
        </FilterSection>
      )}
    </MusicFilters>
  );

  useQuickFilter(t(locale, "music.filterTitle"), quickFilterContent, [
    view,
    progressFilter,
    music.sort.value,
    filters,
    music.bands,
    music.hasOtherBand,
    music.levelBounds,
    music.categories,
    music.credits,
    music.hasActiveFilters,
    music.filtered.length,
    music.songs.length,
    locale,
  ]);

  const queue = useMemo(() => songQueue(music.sorted, titleOf, assetUrl), [music.sorted, titleOf, assetUrl]);
  const playAll = (
    <button
      type="button"
      onClick={() => setQueue(queue)}
      disabled={queue.length === 0}
      className="button button-flat button-small"
    >
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
      {t(locale, "music.playAll", { count: queue.length })}
    </button>
  );

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <CollectionToolbar locale={locale} leading={playAll}>
        <CollectionViewSwitch locale={locale} views={VIEWS} value={view} onChange={setView} />
      </CollectionToolbar>
      <section className="min-w-0" aria-live="polite">
        {music.filtered.length === 0 ? (
          <EmptyState locale={locale} onReset={resetFilters} />
        ) : view === "progress" ? (
          <MusicProgressView
            locale={locale}
            server={server}
            songs={music.sorted}
            focusDifficulty={music.focus}
            progressFilter={progressFilter}
            onProgressFilterChange={setProgressFilter}
            titleOf={titleOf}
            assetUrl={assetUrl}
            onOpen={saveCurrentState}
          />
        ) : view === "table" ? (
          <MusicTable
            locale={locale}
            songs={music.sorted}
            metrics={metrics}
            focus={music.focus}
            titleOf={titleOf}
            assetUrl={assetUrl}
            categoryName={(id) => categoryNames.get(id) ?? `#${id}`}
            timeZone={timeZone}
            sort={music.sort.value}
            onSort={music.sort.onChange}
            onOpen={saveCurrentState}
          />
        ) : view === "list" ? (
          <MusicList locale={locale} music={music} titleOf={titleOf} assetUrl={assetUrl} onOpen={saveCurrentState} servers={servers} />
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 3xl:grid-cols-6">
            {music.sorted.map((song) => (
              <SongCard key={song.id} song={song} locale={locale} onClick={saveCurrentState} badge={serverOnlyLabel(locale, song, servers)} playable />
            ))}
          </div>
        )}
      </section>
    </ServerScope>
  );
}

function MusicList({ locale, music, titleOf, assetUrl, onOpen, servers }: {
  locale: AppLocale;
  music: MusicFiltersController;
  titleOf: (song: MusicViewModel) => string;
  assetUrl: (url: string) => string;
  onOpen: () => void;
  servers: GameServer[];
}) {
  return (
    <ul className="paper divide-y divide-divider">
      {music.sorted.map((song) => {
        const title = titleOf(song);
        const track = songTrack(song, title, assetUrl);
        const figures = chartMetricsOf(music.metrics, song, music.focus);
        const badge = serverOnlyLabel(locale, song, servers);
        return (
          <li key={song.id} className="flex items-center gap-2 p-2 hover:bg-paper sm:gap-3">
            <a href={songHref(song, locale)} onClick={onOpen} className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 sm:flex sm:gap-3">
              <img className="row-span-2 size-12 shrink-0 object-cover sm:size-14" src={assetUrl(song.jacketUrl)} alt="" loading="lazy" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label text-ink" title={title}>{title}</span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-muted">
                  {song.bandId > 0 && <img className="h-4 w-auto shrink-0 object-contain" src={assetUrl(getBandSmallIconUrl(song.bandId))} alt="" aria-hidden="true" />}
                  <span className="truncate">{song.bandName}</span>
                  {badge && <span className="shrink-0 text-caption text-primary">{badge}</span>}
                </span>
              </span>
              <span className="min-w-0 sm:w-52 sm:shrink-0">
                <SongLevels locale={locale} song={song} />
              </span>
              <span className="hidden w-24 shrink-0 text-right font-mono text-caption leading-5 text-muted md:block">
                <span className="block">{formatDuration(figures?.durationMs)}</span>
                <span className="block">{t(locale, "music.bpmValue", { bpm: formatBpm(figures) })}</span>
              </span>
            </a>
            {track ? <AudioPlayButton locale={locale} track={track} size="sm" /> : <span className="h-8 w-8 shrink-0" aria-hidden="true" />}
          </li>
        );
      })}
    </ul>
  );
}

function EmptyState({ locale, onReset }: { locale: AppLocale; onReset: () => void }) {
  return (
    <div className="py-6 text-center">
      <h2 className="text-subtitle text-ink">
        {t(locale, "music.emptyTitle")}
      </h2>
      <button type="button" onClick={onReset} className="button button-flat mt-2">
        {t(locale, "music.reset")}
      </button>
    </div>
  );
}
