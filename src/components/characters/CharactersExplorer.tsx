"use client";

import { useEffect, useMemo, useCallback, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import ServerScope from "@/components/shared/ServerScope";
import BaseFilters, { BandFilter, FilterButton, FilterSection, toggleArrayItem } from "@/components/shared/BaseFilters";
import { listForServer, type ServerFaceted } from "@/lib/servers/facets";
import { useAssetUrl, useContentServer, useServerAssetUrl } from "@/lib/servers/use-content-server";
import { localizePath } from "@/i18n/routing";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { useListSort } from "@/lib/filter/use-list-sort";
import { sortEntries } from "@/lib/filter/list-sort";
import { entityLinkPath } from "@/lib/route/entity-link";
import {
  getBandSmallIconUrl,
  getCharacterThumbnailUrl,
} from "@/lib/cards/assets";
import { type CharacterViewModel } from "@/lib/characters/data";
import {
  EMPTY_CHARACTER_FILTERS,
  birthdaySortValue,
  hasCharacterFilters,
  matchesCharacterFilters,
  parseCharacterFilterState,
  positionOptions,
  schoolOptions,
  toggleSchool,
  type CharacterFilterState,
} from "@/lib/characters/list-filter";

interface Props {
  locale: AppLocale;
  initialCharacters: {
    characters: ServerFaceted<CharacterViewModel>[];
    bands: ServerFaceted<BandModel>[];
  };
  servers: GameServer[];
}

interface BandModel {
  id: number;
  name: string;
  description: string;
  color: string;
}

const SORT_FIELDS = [{ key: "birthday", labelKey: "characters.list.sortBirthday", initialDirection: "asc" as const }];
const SORT_READERS = { birthday: birthdaySortValue };
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export default function CharactersExplorer({ locale, servers, initialCharacters }: Props) {
  const memory = useListPageMemory("characters");
  const server = useContentServer(locale, servers);
  const assetUrl = useServerAssetUrl(server);
  const data = useMemo(() => ({
    characters: listForServer(initialCharacters.characters, server),
    bands: listForServer(initialCharacters.bands, server),
  }), [initialCharacters, server]);
  const [filters, setFilters] = useState<CharacterFilterState>(EMPTY_CHARACTER_FILTERS);
  const sort = useListSort("characters", locale, "", { numeric: SORT_FIELDS });

  useEffect(() => {
    setFilters(parseCharacterFilterState(memory.state?.filtersHash));
  }, [memory.state?.filtersHash]);

  const filtered = useMemo(() => data.characters.filter((char) => matchesCharacterFilters(char, filters)), [data.characters, filters]);
  const sorted = useMemo(() => sortEntries(filtered, sort.value, locale, { numeric: SORT_READERS }), [filtered, sort.value, locale]);
  const grouped = sort.value === "default";
  const positions = useMemo(() => positionOptions(data.characters), [data.characters]);
  const schools = useMemo(() => schoolOptions(data.characters), [data.characters]);
  const monthName = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
    return (month: number) => format.format(new Date(Date.UTC(2024, month - 1, 1)));
  }, [locale]);
  const hasActiveFilters = sort.value !== "default" || hasCharacterFilters(filters);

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
    memory.saveState({ scrollY: window.scrollY, filtersHash: JSON.stringify(filters) });
  }, [memory, filters]);

  const resetFilters = () => {
    sort.onChange("default");
    setFilters(EMPTY_CHARACTER_FILTERS);
    memory.clearState();
  };

  const toggle = (field: "positions", value: string) => setFilters((current) => ({ ...current, [field]: toggleArrayItem(current[field], value) }));

  useQuickFilter(t(locale, "characters.filterTitle"), (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, "characters.filterTitle")}
      searchValue={filters.query}
      onSearchChange={(query) => setFilters((current) => ({ ...current, query }))}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "characters.searchPlaceholder")}
      resultCount={filtered.length}
      totalCount={data.characters.length}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <BandFilter allLabel={t(locale, "search.kinds.all")}
        title={t(locale, "characters.band")}
        bands={data.bands.map((band): [number, string] => [band.id, band.name])}
        selectedBands={filters.bands}
        onChange={(bands) => setFilters((current) => ({ ...current, bands }))}
      />
      <FilterSection title={t(locale, "characters.list.position")}>
        <div className="flex flex-wrap gap-1">
          <FilterButton active={filters.positions.length === 0} onClick={() => setFilters((current) => ({ ...current, positions: [] }))}>{t(locale, "search.kinds.all")}</FilterButton>
          {positions.map((part) => <FilterButton key={part} active={filters.positions.includes(part)} onClick={() => toggle("positions", part)}>{part}</FilterButton>)}
        </div>
      </FilterSection>
      <FilterSection title={t(locale, "characters.list.school")}>
        <div className="flex flex-wrap gap-1">
          <FilterButton active={filters.schools.length === 0} onClick={() => setFilters((current) => ({ ...current, schools: [] }))}>{t(locale, "search.kinds.all")}</FilterButton>
          {schools.map((school) => <FilterButton key={school.name} active={school.keys.some((key) => filters.schools.includes(key))} onClick={() => setFilters((current) => ({ ...current, schools: toggleSchool(current.schools, school.keys) }))}>{school.name}</FilterButton>)}
        </div>
      </FilterSection>
      <FilterSection title={t(locale, "characters.list.birthMonth")}>
        <div className="flex flex-wrap gap-1">
          <FilterButton active={filters.months.length === 0} onClick={() => setFilters((current) => ({ ...current, months: [] }))}>{t(locale, "search.kinds.all")}</FilterButton>
          {MONTHS.map((month) => (
            <FilterButton key={month} active={filters.months.includes(month)} onClick={() => setFilters((current) => ({ ...current, months: toggleArrayItem(current.months, month) }))}>
              {monthName(month)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>
    </BaseFilters>
  ), [sort.value, filters, filtered.length, data.characters.length, data.bands, positions, schools, hasActiveFilters, locale]);

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      {filtered.length === 0 ? (
        <div className="py-6 text-center">
          <p className="text-sm text-muted">{t(locale, "characters.list.empty")}</p>
          <button type="button" onClick={resetFilters} className="button button-flat mt-2">
            {t(locale, "characters.reset")}
          </button>
        </div>
      ) : !grouped ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
          {sorted.map((char) => <CharacterCard key={char.id} char={char} locale={locale} onClick={saveCurrentState} />)}
        </div>
      ) : (
        <div className="space-y-4">
          {data.bands.map((band) => {
            const bandChars = filtered.filter((char) => char.bandId === band.id);
            if (bandChars.length === 0) return null;

            return (
              <section key={band.id} aria-labelledby={`band-title-${band.id}`}>
                <div className="mb-2 flex items-start gap-2">
                  {band.id > 0 && <img className="h-8 w-auto shrink-0 object-contain" src={assetUrl(getBandSmallIconUrl(band.id))} alt="" />}
                  <div className="min-w-0">
                    <h2 id={`band-title-${band.id}`} className="flex items-center gap-2 text-subtitle">
                      {band.name}
                      <span className="size-2" style={{ backgroundColor: band.color }} aria-hidden="true" />
                    </h2>
                    {band.description && <p className="text-caption text-muted">{band.description}</p>}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                  {bandChars.map((char) => (
                    <CharacterCard key={char.id} char={char} locale={locale} onClick={saveCurrentState} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </ServerScope>
  );
}

function CharacterCard({ char, locale, onClick }: { char: CharacterViewModel; locale: AppLocale; onClick: () => void }) {
  const assetUrl = useAssetUrl();
  return (
    <a
      href={localizePath(entityLinkPath({ routeId: "characters", detailId: char.id }), locale)}
      onClick={onClick}
      className="list-card block min-w-0 overflow-hidden"
      aria-label={char.name}
    >
      {char.isNonPlayable ? (
        <div
          className="grid aspect-[1/2.8] w-full select-none place-items-center bg-track text-heading text-muted"
          aria-hidden="true"
        >
          {Array.from(char.name.trim())[0]?.toUpperCase() ?? "?"}
        </div>
      ) : (
        <img
          className="aspect-[1/2.8] w-full select-none object-cover object-top"
          style={{ backgroundColor: char.mainColor }}
          src={assetUrl(getCharacterThumbnailUrl(char.id))}
          alt=""
          loading="lazy"
        />
      )}
      <div className="px-2 py-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-1">
          <span className="truncate text-label" title={char.name}>{char.name}</span>
          <span className="text-caption text-muted">{char.bandPart}</span>
        </div>
        {char.enName && char.enName !== char.name && <span className="block truncate text-caption text-muted" title={char.enName}>{char.enName}</span>}
      </div>
    </a>
  );
}
