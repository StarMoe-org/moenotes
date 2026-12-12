"use client";

import { useListSort } from "@/lib/filter/use-list-sort";
import { sortEntries } from "@/lib/filter/list-sort";
import { useEffect, useMemo, useState, useCallback } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useAssetUrl, useServerList } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import BaseFilters, { BandFilter } from "@/components/shared/BaseFilters";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import type { BandItemViewModel } from "@/lib/band-items/data";
import { describeBandItemEffect, formatBandItemEffectPercent, getBandItemIconUrl } from "@/lib/band-items/assets";
import { parsePositiveIntParam, useQueryOverlay } from "@/lib/overlay/use-query-overlay";
import BandItemOverlay from "./BandItemOverlay";

interface Props {
  locale: AppLocale;
  initialItems: ServerFaceted<BandItemViewModel>[];
  servers: GameServer[];
  initialBandNames: Array<[number, string]>;
}

export default function BandItemsExplorer({ locale, servers, initialItems, initialBandNames }: Props) {
  const memory = useListPageMemory("band-items");
  const { server, items } = useServerList(locale, servers, initialItems);
  const [query, setQuery] = useState("");
  const sort = useListSort("band-items", locale, "");
  const [selectedBands, setSelectedBands] = useState<number[]>([]);
  const isListedItem = useCallback((id: number) => items.some((item) => item.id === id), [items]);
  const { value: activeItemId, open: openItem, close: closeItem } = useQueryOverlay("item", { parse: parsePositiveIntParam, isShown: isListedItem });

  const activeItem = useMemo(
    () => (activeItemId === null ? null : items.find((item) => item.id === activeItemId) ?? null),
    [items, activeItemId],
  );

  useEffect(() => {
    const remembered = parseRememberedFilters(memory.state?.filtersHash);
    setQuery(remembered.query);
    setSelectedBands(remembered.bands);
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
    const filtersHash = JSON.stringify({ query, bands: selectedBands });
    memory.saveState({ scrollY: window.scrollY, filtersHash });
  }, [query, selectedBands, memory]);

  useEffect(() => {
    window.addEventListener("beforeunload", saveCurrentState);
    return () => {
      window.removeEventListener("beforeunload", saveCurrentState);
      saveCurrentState();
    };
  }, [saveCurrentState]);

  const bandNamesMap = useMemo(() => new Map(initialBandNames), [initialBandNames]);

  const bands = useMemo(() => {
    const values = new Set<number>();
    items.forEach((item) => values.add(item.bandId));
    return [...values].sort((a, b) => a - b);
  }, [items]);

  const filteredItems = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items.filter((item) => {
      if (selectedBands.length > 0 && !selectedBands.includes(item.bandId)) return false;
      return !needle || item.searchText.includes(needle);
    });
  }, [items, query, selectedBands]);

  const sortedEntries = useMemo(() => sortEntries(filteredItems, sort.value, locale), [filteredItems, sort.value, locale]);

  const hasActiveFilters = sort.value !== "default" || Boolean(query) || selectedBands.length > 0;

  const resetFilters = () => {
    sort.onChange("default");
    setQuery("");
    setSelectedBands([]);
    memory.clearState();
  };

  const handleBandToggle = (bandId: number) => {
    setSelectedBands((current) => (current.includes(bandId) ? current.filter((id) => id !== bandId) : [...current, bandId]));
  };

  const quickFilterContent = (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, "bandItems.filterTitle")}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "bandItems.searchPlaceholder")}
      resultCount={filteredItems.length}
      totalCount={items.length}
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
        onReset={() => setSelectedBands([])}
      />
    </BaseFilters>
  );

  useQuickFilter(t(locale, "bandItems.filterTitle"), quickFilterContent, [
    sort.value,
    query,
    selectedBands,
    bands,
    hasActiveFilters,
    filteredItems.length,
    items.length,
    locale,
  ]);

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <section className="min-w-0" aria-live="polite">
        {filteredItems.length === 0 ? (
          <EmptyState locale={locale} onReset={resetFilters} />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {sortedEntries.map((item) => (
              <BandItemCard key={item.id} item={item} locale={locale} onOpen={() => openItem(item.id)} />
            ))}
          </div>
        )}
      </section>
      <BandItemOverlay locale={locale} server={server} item={activeItem} onClose={closeItem} />
    </ServerScope>
  );
}

function BandItemCard({ item, locale, onOpen }: { item: BandItemViewModel; locale: AppLocale; onOpen: () => void }) {
  const [level, setLevel] = useState(item.maxLevel);
  const effect = item.skillEffects.find((entry) => entry.level === level) ?? item.skillEffects.at(-1) ?? null;
  const effectText = effect ? describeBandItemEffect(item.description, effect.value, locale) : "";
  const maxLevel = item.maxLevel;
  const artUrl = useAssetUrl()(getBandItemIconUrl(item, locale));
  const [artFailed, setArtFailed] = useState(false);

  return (
    <div
      className="list-card flex min-w-0 flex-col overflow-hidden"
      data-list-item-id={item.id}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2 sm:p-3">
        <button
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          className="interactive flex min-w-0 items-center gap-2 text-left hover:text-primary"
        >
          {artUrl && !artFailed ? (
            <img
              src={artUrl}
              alt=""
              loading="lazy"
              width={270}
              height={516}
              className="h-16 w-auto shrink-0 object-contain"
              onError={() => setArtFailed(true)}
            />
          ) : null}
          <span className="min-w-0">
            <span className="line-clamp-2 text-label [overflow-wrap:anywhere]" title={item.name}>
              {item.name}
            </span>
            <span className="block text-caption text-muted" title={item.bandName}>
              {item.bandName}
            </span>
            <span className="sr-only">
              {t(locale, "bandItems.openDetail")}
            </span>
          </span>
        </button>
        {effectText ? (
          <p className="text-caption text-muted [overflow-wrap:anywhere]" title={effectText}>
            {effectText}
          </p>
        ) : null}

        {maxLevel > 1 && effect ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 text-caption tabular-nums text-muted">
              <span>{t(locale, "bandItems.level", { level })}</span>
              <span>{t(locale, "bandItems.effectValue", { value: formatBandItemEffectPercent(effect.value, locale) })}</span>
            </div>
            <input
              type="range"
              min={1}
              max={maxLevel}
              value={level}
              onChange={(event) => setLevel(Number(event.target.value))}
              className="range mt-1 w-full"
              style={{ "--range-progress": `${maxLevel > 1 ? ((level - 1) / (maxLevel - 1)) * 100 : 0}%` } as React.CSSProperties}
              aria-label={t(locale, "bandItems.level", { level })}
            />
          </div>
        ) : null}

        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 border-t border-divider pt-1.5 text-caption tabular-nums text-muted">
          <span>#{item.id}</span>
          <span>
            {t(locale, "bandItems.maxLevel", { level: maxLevel })}
          </span>
        </div>
      </div>
    </div>
  );
}

function EmptyState({ locale, onReset }: { locale: AppLocale; onReset: () => void }) {
  return (
    <div className="py-6 text-center">
      <h3 className="text-subtitle text-ink">{t(locale, "bandItems.emptyTitle")}</h3>
      <button
        type="button"
        onClick={onReset}
        className="button button-flat mt-2"
      >
        {t(locale, "bandItems.reset")}
      </button>
    </div>
  );
}

function parseRememberedFilters(raw?: string) {
  const fallback = { query: "", bands: [] as number[] };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<typeof fallback>;
    return {
      query: typeof parsed.query === "string" ? parsed.query : "",
      bands: Array.isArray(parsed.bands) ? parsed.bands : [],
    };
  } catch {
    return fallback;
  }
}
