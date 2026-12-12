"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import EventBanner from "@/components/events/EventBanner";
import ArenaOverviewPanel from "@/components/events/ArenaOverviewPanel";
import ServerScope from "@/components/shared/ServerScope";
import BaseFilters, { BandFilter, FilterButton, FilterSection, toggleArrayItem } from "@/components/shared/BaseFilters";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import type { ArenaCatalogViewModel } from "@/lib/arena/data";
import { getCharacterFaceIconUrl } from "@/lib/cards/assets";
import type { EventCharacter, EventViewModel } from "@/lib/events/data";
import { sortEntries } from "@/lib/filter/list-sort";
import { useListSort } from "@/lib/filter/use-list-sort";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { eventPath } from "@/lib/events/links";
import { readQueryParam, replaceQueryParam } from "@/lib/route/url-state";
import { compareByStartDesc, formatScheduleRange, scheduleStatus, type ScheduleStatus } from "@/lib/schedule";
import { useNow } from "@/lib/schedule/use-now";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useAssetUrl, useServerList } from "@/lib/servers/use-content-server";
import { useSpoiler } from "@/lib/settings/spoiler";
import { SPOILER_REFERENCE_NOW } from "@/lib/settings/spoiler-reference";

interface Props {
  locale: AppLocale;
  initialEvents: ServerFaceted<EventViewModel>[];
  servers: GameServer[];
  bands: Array<[number, string]>;
  arenaCatalogs?: Partial<Record<GameServer, ArenaCatalogViewModel>>;
}

const ALL_STATUSES: ScheduleStatus[] = ["ongoing", "upcoming", "ended"];
const EVENT_TABS = ["events", "arena"] as const;
type EventExplorerTab = (typeof EVENT_TABS)[number];

export default function EventsExplorer({ locale, servers, initialEvents, bands, arenaCatalogs }: Props) {
  const memory = useListPageMemory("event-list");
  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const timeZone = useDisplayTimeZone();
  const { server, items: events } = useServerList(locale, servers, initialEvents);
  const [tab, setTab] = useState<EventExplorerTab>("events");
  const [query, setQuery] = useState("");
  const sort = useListSort("event-list", locale, "date,endingSoon");
  const [selectedStatuses, setSelectedStatuses] = useState<ScheduleStatus[]>([]);
  const [selectedBands, setSelectedBands] = useState<number[]>([]);
  const [arenaQuery, setArenaQuery] = useState("");
  const [arenaSeasonId, setArenaSeasonId] = useState<number | null>(null);
  const [arenaBands, setArenaBands] = useState<number[]>([]);

  useEffect(() => {
    const rawTab = readQueryParam("tab");
    if (rawTab === "arena" || rawTab === "events") {
      setTab(rawTab);
    }
  }, []);

  const pickTab = (next: EventExplorerTab) => {
    setTab(next);
    replaceQueryParam("tab", next === "events" ? null : next);
  };

  const statuses: ScheduleStatus[] = useMemo(() => (showSpoiler ? ALL_STATUSES : ["ongoing", "ended"]), [showSpoiler]);

  useEffect(() => {
    const remembered = parseRememberedFilters(memory.state?.filtersHash);
    setQuery(remembered.query);
    setSelectedStatuses(remembered.statuses);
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
    const filtersHash = JSON.stringify({ query, statuses: selectedStatuses, bands: selectedBands });
    memory.saveState({ scrollY: window.scrollY, filtersHash });
  }, [query, selectedStatuses, selectedBands, memory]);

  useEffect(() => {
    window.addEventListener("beforeunload", saveCurrentState);
    return () => {
      window.removeEventListener("beforeunload", saveCurrentState);
      saveCurrentState();
    };
  }, [saveCurrentState]);

  const eventBands = useMemo(() => {
    const used = new Set(events.flatMap((event) => event.bandIds));
    return bands.filter(([id]) => used.has(id));
  }, [events, bands]);

  const filteredEvents = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return events.filter((event) => {
      // Spoiler filtering: without a live clock yet, use the page's serialized render time (see isSpoiler).
      if (!showSpoiler && scheduleStatus(event.startAt, event.endAt, now ?? SPOILER_REFERENCE_NOW) === "upcoming") return false;
      // Status depends on the visitor's clock, so it only filters once that is known.
      if (selectedStatuses.length > 0 && now !== null && !selectedStatuses.includes(scheduleStatus(event.startAt, event.endAt, now))) return false;
      if (selectedBands.length > 0 && !event.bandIds.some((id) => selectedBands.includes(id))) return false;
      return !needle || event.searchText.includes(needle);
    });
  }, [events, query, selectedStatuses, selectedBands, now, showSpoiler]);

  const sortedEvents = useMemo(
    () => (sort.value === "default" ? [...filteredEvents].sort(compareByStartDesc) : sortEntries(filteredEvents, sort.value, locale, now === null ? {} : { now })),
    [filteredEvents, sort.value, locale, now],
  );

  const hasActiveFilters = sort.value !== "default" || Boolean(query) || selectedStatuses.length > 0 || selectedBands.length > 0;

  const resetFilters = () => {
    sort.onChange("default");
    setQuery("");
    setSelectedStatuses([]);
    setSelectedBands([]);
    memory.clearState();
  };

  const quickFilterContent = (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, "events.filterTitle")}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "events.searchPlaceholder")}
      resultCount={filteredEvents.length}
      totalCount={events.length}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <FilterSection title={t(locale, "events.status")}>
        <div className="flex flex-wrap gap-2">
          <FilterButton active={selectedStatuses.length === 0} onClick={() => setSelectedStatuses([])}>{t(locale, "search.kinds.all")}</FilterButton>
          {statuses.map((status) => (
            <FilterButton key={status} active={selectedStatuses.includes(status)} onClick={() => setSelectedStatuses((current) => toggleArrayItem(current, status))}>
              {t(locale, `schedule.${status}`)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>

      {eventBands.length > 0 && (
        <BandFilter allLabel={t(locale, "search.kinds.all")}
          title={t(locale, "events.band")}
          bands={eventBands}
          selectedBands={selectedBands}
          onChange={setSelectedBands}
        />
      )}
    </BaseFilters>
  );

  const serverArenaCatalog = arenaCatalogs?.[server];
  const arenaSeasons = serverArenaCatalog?.seasons ?? [];
  const arenaSeasonCount = arenaSeasons.length;
  const arenaLeagueBands = useMemo(() => {
    const used = new Set(arenaSeasons.flatMap((s) => s.leagues.map((l) => l.bandId)));
    return bands.filter(([id]) => used.has(id));
  }, [arenaSeasons, bands]);
  const hasActiveArenaFilters = Boolean(arenaQuery.trim()) || arenaSeasonId !== null || arenaBands.length > 0;
  const resetArenaFilters = () => {
    setArenaQuery("");
    setArenaSeasonId(null);
    setArenaBands([]);
  };

  const arenaFilterContent = (
    <BaseFilters
      locale={locale}
      variant="plain"
      title={t(locale, "skillsDictionary.arenaFilterTitle")}
      searchValue={arenaQuery}
      onSearchChange={setArenaQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "skillsDictionary.arenaSearchPlaceholder")}
      hasActiveFilters={hasActiveArenaFilters}
      onReset={resetArenaFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      {arenaSeasons.length > 1 && (
        <FilterSection title={t(locale, "arenaOverview.seasonLabel")}>
          <div className="flex flex-wrap gap-2">
            {arenaSeasons.map((seasonEntry) => (
              <FilterButton
                key={seasonEntry.id}
                active={arenaSeasonId === seasonEntry.id}
                onClick={() => setArenaSeasonId(arenaSeasonId === seasonEntry.id ? null : seasonEntry.id)}
              >
                {seasonEntry.title}
              </FilterButton>
            ))}
          </div>
        </FilterSection>
      )}
      {arenaLeagueBands.length > 0 && (
        <BandFilter allLabel={t(locale, "search.kinds.all")}
          title={t(locale, "events.band")}
          bands={arenaLeagueBands}
          selectedBands={arenaBands}
          onChange={setArenaBands}
        />
      )}
    </BaseFilters>
  );

  useQuickFilter(
    t(locale, tab === "arena" ? "skillsDictionary.arenaFilterTitle" : "events.filterTitle"),
    tab === "events" ? quickFilterContent : arenaFilterContent,
    [
      tab,
      sort.value,
      query,
      selectedStatuses,
      selectedBands,
      eventBands,
      hasActiveFilters,
      filteredEvents.length,
      events.length,
      arenaQuery,
      arenaSeasonId,
      arenaBands,
      arenaSeasons,
      arenaLeagueBands,
      hasActiveArenaFilters,
      locale,
    ],
  );

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <div className="tabs mb-4" role="tablist" aria-label={t(locale, "arenaOverview.tabsLabel")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "events"}
          onClick={() => pickTab("events")}
          className="tab"
        >
          {t(locale, "arenaOverview.tabEvents")}
          <span className="ml-1.5 text-caption tabular-nums opacity-70">{events.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "arena"}
          onClick={() => pickTab("arena")}
          className="tab"
        >
          {t(locale, "arenaOverview.tabArena")}
          {arenaSeasonCount > 0 && (
            <span className="ml-1.5 text-caption tabular-nums opacity-70">{arenaSeasonCount}</span>
          )}
        </button>
      </div>

      <section className="min-w-0" aria-live="polite">
        {tab === "arena" ? (
          <ArenaOverviewPanel
            locale={locale}
            catalog={serverArenaCatalog}
            query={arenaQuery}
            selectedSeasonId={arenaSeasonId}
            onSelectSeasonId={setArenaSeasonId}
            selectedBandIds={arenaBands}
          />
        ) : events.length === 0 ? (
          <p role="status" className="py-6 text-center text-muted">{t(locale, "events.noneOnServer", { server: t(locale, `gameServer.names.${server}`) })}</p>
        ) : filteredEvents.length === 0 ? (
          <EmptyState locale={locale} onReset={resetFilters} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
            {sortedEvents.map((event) => (
              <EventCard key={event.id} event={event} locale={locale} now={now} timeZone={timeZone} onClick={saveCurrentState} />
            ))}
          </div>
        )}
      </section>
    </ServerScope>
  );
}

function EventCard({ event, locale, now, timeZone, onClick }: { event: EventViewModel; locale: AppLocale; now: number | null; timeZone: string | null; onClick: () => void }) {
  return (
    <a
      href={localizePath(eventPath(event.id), locale)}
      onClick={onClick}
      className="list-card group flex min-w-0 flex-col overflow-hidden hover:bg-subtle"
      data-list-item-id={event.id}
      aria-label={t(locale, "events.openDetail", { name: event.name })}
    >
      <div className="relative border-b border-divider">
        <EventBanner event={event} alt="" />
        <div className="absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-1.5">
          <ScheduleBadge locale={locale} startAt={event.startAt} endAt={event.endAt} now={now} />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-2">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-label leading-5 text-ink group-hover:text-primary">{event.name}</h3>
          <p className="mt-1 text-caption tabular-nums text-muted">{formatScheduleRange(event.startAt, event.endAt, locale, timeZone)}</p>
        </div>
        {event.characters.length > 0 && (
          <div className="mt-auto border-t border-divider pt-2">
            <Faces characters={event.characters} label={t(locale, "events.bonus")} />
          </div>
        )}
      </div>
    </a>
  );
}

function Faces({ characters, label }: { characters: EventCharacter[]; label: string }) {
  const assetUrl = useAssetUrl();
  const shown = characters.slice(0, 8);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-caption text-primary">{label}</span>
      <span className="flex min-w-0 flex-wrap items-center" title={characters.map((character) => character.name).join(" / ")}>
        {shown.map((character) => (
          <img
            key={character.id}
            className="size-6 rounded-full object-cover"
            src={assetUrl(getCharacterFaceIconUrl(character.id))}
            alt={character.name}
            loading="lazy"
          />
        ))}
        {characters.length > shown.length && <span className="ml-1 text-caption text-muted">+{characters.length - shown.length}</span>}
      </span>
    </span>
  );
}

function EmptyState({ locale, onReset }: { locale: AppLocale; onReset: () => void }) {
  return (
    <div className="paper p-4 text-center sm:p-6">
      <h2 className="text-subtitle text-ink">{t(locale, "events.emptyTitle")}</h2>
      <button type="button" onClick={onReset} className="button button-secondary mt-4">
        {t(locale, "events.reset")}
      </button>
    </div>
  );
}

function parseRememberedFilters(raw?: string) {
  const fallback = { query: "", statuses: [] as ScheduleStatus[], bands: [] as number[] };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<typeof fallback>;
    return {
      query: typeof parsed.query === "string" ? parsed.query : "",
      statuses: Array.isArray(parsed.statuses) ? parsed.statuses.filter((status) => ALL_STATUSES.includes(status)) : [],
      bands: Array.isArray(parsed.bands) ? parsed.bands : [],
    };
  } catch {
    return fallback;
  }
}
