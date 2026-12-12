"use client";

import { useListSort } from "@/lib/filter/use-list-sort";
import { sortEntries } from "@/lib/filter/list-sort";
import { useEffect, useMemo, useState, useCallback } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useServerFiles, useServerList } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import BaseFilters, {
  BandFilter,
  CharacterFilter,
} from "@/components/shared/BaseFilters";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import CollectibleGrid, { useCollectibleOptions } from "@/components/collectibles/CollectibleGrid";
import CollectibleOverlay from "@/components/collectibles/CollectibleOverlay";
import { imageFileName } from "@/lib/collectibles/image-client";
import { parsePositiveIntParam, useQueryOverlay } from "@/lib/overlay/use-query-overlay";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import type { ComicViewModel } from "@/lib/comics/data";
import { compareByStartDesc } from "@/lib/schedule";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  initialComics: ServerFaceted<ComicViewModel>[];
  servers: GameServer[];
  initialBandNames: Array<[number, string]>;
}

const COMIC_FILES = ["imageUrl"] as const;

export default function ComicsExplorer({ locale, servers, initialComics, initialBandNames }: Props) {
  const memory = useListPageMemory("comics");
  const { server, items: serverItems } = useServerList(locale, servers, initialComics);
  const { showSpoiler, now } = useSpoilerSetting();
  const visibleServerItems = useMemo(() => {
    if (showSpoiler) return serverItems;
    return serverItems.filter((comic) => !isSpoiler(comic.startAt, now));
  }, [serverItems, showSpoiler, now]);
  const comics = useServerFiles(visibleServerItems, server, COMIC_FILES);

  const [query, setQuery] = useState("");
  const sort = useListSort("comics", locale, "date");
  const [selectedBands, setSelectedBands] = useState<number[]>([]);
  const [selectedCharacters, setSelectedCharacters] = useState<number[]>([]);

  const isListed = useCallback((id: number) => comics.some((entry) => entry.id === id), [comics]);
  const overlay = useQueryOverlay("id", { parse: parsePositiveIntParam, isShown: isListed });
  const selectedComic = useMemo(() => (overlay.value === null ? null : comics.find((entry) => entry.id === overlay.value) ?? null), [comics, overlay.value]);
  const toImage = useCallback((entry: ComicViewModel) => ({ src: entry.imageUrl, alt: entry.name, caption: entry.name, downloadName: imageFileName(entry.imageUrl, `comic_${entry.id}.webp`) }), []);

  useEffect(() => {
    const remembered = parseRememberedFilters(memory.state?.filtersHash);
    setQuery(remembered.query);
    setSelectedBands(remembered.bands);
    setSelectedCharacters(remembered.characters);
  }, [memory.state?.filtersHash]);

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
    const filtersHash = JSON.stringify({
      query,
      bands: selectedBands,
      characters: selectedCharacters,
    });
    memory.saveState({ scrollY: window.scrollY, filtersHash });
  }, [query, selectedBands, selectedCharacters, memory]);

  useEffect(() => {
    window.addEventListener("beforeunload", saveCurrentState);
    return () => {
      window.removeEventListener("beforeunload", saveCurrentState);
      saveCurrentState();
    };
  }, [saveCurrentState]);

  const { bands, bandCharacters } = useCollectibleOptions(comics, selectedBands);
  const bandNamesMap = useMemo(() => new Map(initialBandNames), [initialBandNames]);

  const filteredComics = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return comics.filter((comic) => {
      if (selectedBands.length > 0 && !comic.bandIds.some((bId) => selectedBands.includes(bId))) return false;
      if (selectedCharacters.length > 0 && !comic.characterIds.some((cId) => selectedCharacters.includes(cId))) return false;
      return !needle || comic.searchText.includes(needle);
    });
  }, [comics, query, selectedBands, selectedCharacters]);

  const sortedEntries = useMemo(
    () => (sort.value === "default" ? [...filteredComics].sort(compareByStartDesc) : sortEntries(filteredComics, sort.value, locale)),
    [filteredComics, sort.value, locale],
  );

  const hasActiveFilters = sort.value !== "default" || Boolean(query) || selectedBands.length > 0 || selectedCharacters.length > 0;

  const handleBandToggle = (bandId: number) => {
    const nextBands = selectedBands.includes(bandId)
      ? selectedBands.filter((id) => id !== bandId)
      : [...selectedBands, bandId];

    setSelectedBands(nextBands);

    if (nextBands.length === 0) {
      setSelectedCharacters([]);
    } else {
      const validCharIds = new Set<number>();
      comics.forEach((comic) => {
        if (comic.bandIds.some((bId) => nextBands.includes(bId))) {
          comic.characterIds.forEach((cId) => validCharIds.add(cId));
        }
      });
      setSelectedCharacters((prev) => prev.filter((charId) => validCharIds.has(charId)));
    }
  };

  const handleBandReset = () => {
    setSelectedBands([]);
    setSelectedCharacters([]);
  };

  const resetFilters = () => {
    sort.onChange("default");
    setQuery("");
    setSelectedBands([]);
    setSelectedCharacters([]);
    memory.clearState();
  };

  const quickFilterContent = (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, "comics.filterTitle")}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "comics.searchPlaceholder")}
      resultCount={filteredComics.length}
      totalCount={comics.length}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <BandFilter allLabel={t(locale, "search.kinds.all")}
        title={t(locale, "cards.band")}
        bands={bands}
        selectedBands={selectedBands}
        getBandName={(id) => bandNamesMap.get(id) || `Band ${id}`}
        onToggle={handleBandToggle}
        onReset={handleBandReset}
      />

      <CharacterFilter allLabel={t(locale, "search.kinds.all")}
        title={t(locale, "nav.items.characters")}
        characters={bandCharacters}
        selectedCharacters={selectedCharacters}
        onChange={setSelectedCharacters}
      />
    </BaseFilters>
  );

  useQuickFilter(t(locale, "comics.filterTitle"), quickFilterContent, [
    sort.value,
    query,
    selectedBands,
    selectedCharacters,
    bands,
    bandCharacters,
    hasActiveFilters,
    filteredComics.length,
    comics.length,
    locale,
  ]);

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <section className="min-w-0" aria-live="polite">
        {filteredComics.length === 0 ? (
          <EmptyState locale={locale} onReset={resetFilters} />
        ) : (
          <CollectibleGrid
            items={sortedEntries}
            kind="comic"
            onOpen={(id) => {
              saveCurrentState();
              overlay.open(id);
            }}
          />
        )}
      </section>

      <CollectibleOverlay
        locale={locale}
        servers={servers}
        entry={selectedComic}
        onClose={overlay.close}
        title={selectedComic?.name ?? ""}
        closeLabel={t(locale, "actions.close")}
        results={sortedEntries}
        toImage={toImage}
        onNavigate={overlay.open}
        frame="wide"
        characters={selectedComic ? selectedComic.characterIds.map((id, index) => ({ id, name: selectedComic.characterNames[index] ?? "" })) : []}
      />
    </ServerScope>
  );
}

function EmptyState({ locale, onReset }: { locale: AppLocale; onReset: () => void }) {
  return (
    <div className="py-6 text-center">
      <h3 className="text-subtitle">{t(locale, "comics.emptyTitle")}</h3>
      <button type="button" onClick={onReset} className="button button-flat mt-2">
        {t(locale, "comics.reset")}
      </button>
    </div>
  );
}

function parseRememberedFilters(raw?: string) {
  const fallback = {
    query: "",
    bands: [] as number[],
    characters: [] as number[]
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<typeof fallback>;
    return {
      query: typeof parsed.query === "string" ? parsed.query : "",
      bands: Array.isArray(parsed.bands) ? parsed.bands : [],
      characters: Array.isArray(parsed.characters) ? parsed.characters : []
    };
  } catch {
    return fallback;
  }
}
