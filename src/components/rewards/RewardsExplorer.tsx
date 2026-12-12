"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useServerList } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import BaseFilters, { FilterButton, FilterSection, toggleArrayItem } from "@/components/shared/BaseFilters";
import BannerImage from "@/components/shared/BannerImage";
import RewardChip from "@/components/shared/RewardChip";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import { sortEntries } from "@/lib/filter/list-sort";
import { useListSort } from "@/lib/filter/use-list-sort";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import type { RewardEntryKind, RewardEntrySummary } from "@/lib/rewards/data";
import { getRoutePathById } from "@/lib/route/registry";
import { compareByStartDesc, formatScheduleRange, scheduleStatus, type ScheduleStatus } from "@/lib/schedule";
import { useNow } from "@/lib/schedule/use-now";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  initialEntries: ServerFaceted<RewardEntrySummary>[];
  servers: GameServer[];
}

const kinds: RewardEntryKind[] = ["seasonPass", "monthlyPass", "mission", "loginBonus"];
const statuses: ScheduleStatus[] = ["ongoing", "upcoming", "permanent", "ended"];

export function rewardBannerCrop(kind: RewardEntryKind): string {
  // Login bonus art is a full-screen sheet with its title near the top.
  return kind === "loginBonus" ? "object-top" : "";
}

export default function RewardsExplorer({ locale, servers, initialEntries }: Props) {
  const memory = useListPageMemory("rewards");
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const { server, items: entries } = useServerList(locale, servers, initialEntries);
  const [query, setQuery] = useState("");
  const sort = useListSort("rewards", locale, "date");
  const [selectedKinds, setSelectedKinds] = useState<RewardEntryKind[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<ScheduleStatus[]>([]);

  useEffect(() => {
    const remembered = parseRememberedFilters(memory.state?.filtersHash);
    setQuery(remembered.query);
    setSelectedKinds(remembered.kinds);
    setSelectedStatuses(remembered.statuses);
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
    const filtersHash = JSON.stringify({ query, kinds: selectedKinds, statuses: selectedStatuses });
    memory.saveState({ scrollY: window.scrollY, filtersHash });
  }, [query, selectedKinds, selectedStatuses, memory]);

  useEffect(() => {
    window.addEventListener("beforeunload", saveCurrentState);
    return () => {
      window.removeEventListener("beforeunload", saveCurrentState);
      saveCurrentState();
    };
  }, [saveCurrentState]);

  const { showSpoiler } = useSpoiler();
  const visibleEntries = useMemo(() => {
    if (showSpoiler) return entries;
    return entries.filter((entry) => !isSpoiler(entry.startAt, now));
  }, [entries, showSpoiler, now]);

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return visibleEntries.filter((entry) => {
      if (selectedKinds.length > 0 && !selectedKinds.includes(entry.kind)) return false;
      if (selectedStatuses.length > 0 && now !== null && !selectedStatuses.includes(scheduleStatus(entry.startAt, entry.endAt, now))) return false;
      return !needle || entry.searchText.includes(needle);
    });
  }, [visibleEntries, query, selectedKinds, selectedStatuses, now]);

  const sortedEntries = useMemo(
    () => (sort.value === "default" ? [...filteredEntries].sort(compareByStartDesc) : sortEntries(filteredEntries, sort.value, locale)),
    [filteredEntries, sort.value, locale],
  );

  const hasActiveFilters = sort.value !== "default" || Boolean(query) || selectedKinds.length > 0 || selectedStatuses.length > 0;

  const resetFilters = () => {
    sort.onChange("default");
    setQuery("");
    setSelectedKinds([]);
    setSelectedStatuses([]);
    memory.clearState();
  };

  const quickFilterContent = (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, "rewards.filterTitle")}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "rewards.searchPlaceholder")}
      resultCount={filteredEntries.length}
      totalCount={entries.length}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <FilterSection title={t(locale, "rewards.kind")}>
        <div className="flex flex-wrap gap-2">
          <FilterButton active={selectedKinds.length === 0} onClick={() => setSelectedKinds([])}>{t(locale, "search.kinds.all")}</FilterButton>
          {kinds.map((kind) => (
            <FilterButton key={kind} active={selectedKinds.includes(kind)} onClick={() => setSelectedKinds((current) => toggleArrayItem(current, kind))}>
              {t(locale, `rewards.kinds.${kind}`)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>
      <FilterSection title={t(locale, "rewards.status")}>
        <div className="flex flex-wrap gap-2">
          <FilterButton active={selectedStatuses.length === 0} onClick={() => setSelectedStatuses([])}>{t(locale, "search.kinds.all")}</FilterButton>
          {statuses.map((status) => (
            <FilterButton key={status} active={selectedStatuses.includes(status)} onClick={() => setSelectedStatuses((current) => toggleArrayItem(current, status))}>
              {t(locale, `schedule.${status}`)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>
    </BaseFilters>
  );

  useQuickFilter(t(locale, "rewards.filterTitle"), quickFilterContent, [
    sort.value,
    query,
    selectedKinds,
    selectedStatuses,
    hasActiveFilters,
    filteredEntries.length,
    entries.length,
    locale,
  ]);

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <section className="min-w-0" aria-live="polite">
        {filteredEntries.length === 0 ? (
          <div className="paper p-4 text-center sm:p-6">
            <h2 className="text-subtitle text-ink">{t(locale, "rewards.emptyTitle")}</h2>
            <button type="button" onClick={resetFilters} className="button button-secondary mt-4">
              {t(locale, "rewards.reset")}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
            {sortedEntries.map((entry) => <RewardEntryCard key={entry.slug} entry={entry} locale={locale} now={now} timeZone={timeZone} onClick={saveCurrentState} />)}
          </div>
        )}
      </section>
    </ServerScope>
  );
}

function RewardEntryCard({ entry, locale, now, timeZone, onClick }: { entry: RewardEntrySummary; locale: AppLocale; now: number | null; timeZone: string | null; onClick: () => void }) {
  const schedule = formatScheduleRange(entry.startAt, entry.endAt, locale, timeZone) || t(locale, "rewards.alwaysOpen");
  return (
    <a
      href={localizePath(`${getRoutePathById("rewards")}/${entry.slug}`, locale)}
      onClick={onClick}
      className="list-card group flex min-w-0 flex-col overflow-hidden hover:bg-subtle"
      data-list-item-id={entry.slug}
      aria-label={t(locale, "rewards.openDetail", { title: entry.title })}
    >
      <div className="relative border-b border-divider">
        <BannerImage src={entry.bannerUrl} alt="" fallback={entry.title} imageClassName={rewardBannerCrop(entry.kind)} />
        <div className="absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-[2px] border border-divider bg-paper px-2.5 py-1 text-caption text-muted">{t(locale, `rewards.kinds.${entry.kind}`)}</span>
          <ScheduleBadge locale={locale} startAt={entry.startAt} endAt={entry.endAt} now={now} />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-2">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-label leading-5 text-ink group-hover:text-primary">{entry.title}</h3>
          <p className="mt-1 text-caption tabular-nums text-muted">{schedule}</p>
        </div>
        {entry.highlights.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-2 border-t border-divider pt-2">
            {entry.highlights.map((reward) => <RewardChip key={`${reward.kind}:${reward.id}`} reward={reward} locale={locale} variant="icon" linked={false} />)}
          </div>
        )}
      </div>
    </a>
  );
}

function parseRememberedFilters(raw?: string) {
  const fallback = { query: "", kinds: [] as RewardEntryKind[], statuses: [] as ScheduleStatus[] };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<typeof fallback>;
    return {
      query: typeof parsed.query === "string" ? parsed.query : "",
      kinds: Array.isArray(parsed.kinds) ? parsed.kinds.filter((kind) => kinds.includes(kind)) : [],
      statuses: Array.isArray(parsed.statuses) ? parsed.statuses.filter((status) => statuses.includes(status)) : [],
    };
  } catch {
    return fallback;
  }
}
