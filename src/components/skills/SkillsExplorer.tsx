"use client";

import { memo, useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import BaseFilters, { BandFilter, FilterToggle, toggleArrayItem } from "@/components/shared/BaseFilters";
import CollectionToolbar from "@/components/shared/CollectionToolbar";
import PrimaryTabs from "@/components/shared/PrimaryTabs";
import ServerScope from "@/components/shared/ServerScope";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import type { CardViewModel } from "@/lib/cards/data";
import { sortEntries } from "@/lib/filter/list-sort";
import { useListSort } from "@/lib/filter/use-list-sort";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { readQueryParam, replaceQueryParam } from "@/lib/route/url-state";
import { compareByStartDesc } from "@/lib/schedule";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useAssetUrl, useServerList } from "@/lib/servers/use-content-server";
import { useSpoiler } from "@/lib/settings/spoiler";
import type { SkillDictionaryViewModel } from "@/lib/skills/dictionary";
import {
  EMPTY_SKILL_FILTERS,
  SKILL_TABS,
  filterSkills,
  restoreSkills,
  skillRows,
  type SkillFilters,
  type SkillListRow,
  type SkillTab,
} from "@/lib/skills/skill-list";
import SkillDetails from "./SkillDetails";

interface Props {
  locale: AppLocale;
  servers: GameServer[];
  initialCards: ServerFaceted<CardViewModel>[];
  bands: Array<[number, string]>;
  skillDictionaries: Partial<Record<GameServer, SkillDictionaryViewModel>>;
}

const SKILL_SORT_FIELDS = [{ key: "cardCount", labelKey: "skillsDictionary.sortCardCount" }];

function tabId(family: SkillTab) {
  return `skills-tab-${family}`;
}

export default function SkillsExplorer({ locale, servers, initialCards, bands, skillDictionaries }: Props) {
  const memory = useListPageMemory("skills");
  const { now, showSpoiler } = useSpoiler();
  const { server, items: memberCards } = useServerList(locale, servers, initialCards);
  const sort = useListSort("skills", locale, "date", { numeric: SKILL_SORT_FIELDS });
  const [filters, setFilters] = useState(EMPTY_SKILL_FILTERS);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);

  useEffect(() => {
    const saved = restoreSkills(memory.state?.filtersHash, readQueryParam("family"));
    setFilters(saved.filters);
    setExpandedKeys(saved.expandedKeys);
    const top = memory.state?.scrollY;
    if (!top) return;
    const handle = window.requestAnimationFrame(() => window.scrollTo({ top }));
    return () => window.cancelAnimationFrame(handle);
  }, [memory.state?.filtersHash, memory.state?.scrollY]);

  useEffect(() => {
    const tab = document.getElementById(tabId(filters.family));
    const strip = tab?.parentElement;
    if (tab && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
    }
  }, [filters.family]);

  const saveOnExit = useEffectEvent(() => {
    memory.saveState({ scrollY: window.scrollY, filtersHash: JSON.stringify({ ...filters, expandedKeys }) });
  });

  useEffect(() => {
    window.addEventListener("pagehide", saveOnExit);
    return () => {
      window.removeEventListener("pagehide", saveOnExit);
      saveOnExit();
    };
  }, []);

  const dictionary = skillDictionaries[server];
  const rows = useMemo(() => skillRows(dictionary, memberCards, showSpoiler, now), [dictionary, memberCards, showSpoiler, now]);
  const availableBands = useMemo(() => {
    const used = new Set(rows.flatMap((row) => row.cards.map((card) => card.bandId)));
    return bands.filter(([id]) => used.has(id));
  }, [rows, bands]);
  const { results, counts } = useMemo(() => filterSkills(rows, filters), [rows, filters]);
  const sorted = useMemo(() => sort.value === "default"
    ? [...results].sort(compareByStartDesc)
    : sortEntries(results, sort.value, locale), [results, sort.value, locale]);

  const hasActiveFilters = sort.value !== "default" || filters.family !== "all" || Boolean(filters.query.trim())
    || filters.bands.length > 0 || filters.onlyOwned || filters.onlyUpgradable;

  function updateFilters(next: Partial<SkillFilters>) {
    setFilters((current) => ({ ...current, ...next }));
  }

  function changeFamily(family: SkillTab) {
    updateFilters({ family });
    replaceQueryParam("family", family === "all" ? null : family);
  }

  function resetFilters() {
    sort.onChange("default");
    setFilters(EMPTY_SKILL_FILTERS);
    setExpandedKeys([]);
    replaceQueryParam("family", null);
    memory.clearState();
  }

  const toggleSkill = useCallback((key: string) => {
    setExpandedKeys((keys) => toggleArrayItem(keys, key));
  }, []);

  useQuickFilter(t(locale, "skillsDictionary.filterTitle"), (
    <BaseFilters
      locale={locale}
      sort={sort}
      searchValue={filters.query}
      onSearchChange={(query) => updateFilters({ query })}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "skillsDictionary.searchPlaceholder")}
      resultCount={results.length}
      totalCount={rows.length}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
    >
      {availableBands.length > 0 && (
        <BandFilter
          allLabel={t(locale, "search.kinds.all")}
          title={t(locale, "skillsDictionary.bandLabel")}
          bands={availableBands}
          selectedBands={filters.bands}
          onChange={(bands) => updateFilters({ bands })}
        />
      )}
      <div>
        <FilterToggle
          checked={filters.onlyOwned}
          onChange={(onlyOwned) => updateFilters({ onlyOwned })}
          label={t(locale, "skillsDictionary.onlyOwned")}
        />
        <FilterToggle
          checked={filters.onlyUpgradable}
          onChange={(onlyUpgradable) => updateFilters({ onlyUpgradable })}
          label={t(locale, "skillsDictionary.onlyUpgradable")}
        />
      </div>
    </BaseFilters>
  ), [locale, sort.value, filters, availableBands, results.length, rows.length]);

  const tabs = SKILL_TABS.map((value) => ({
    value,
    label: (
      <span>
        {t(locale, `skillsDictionary.families.${value}`)}
        <span className="ml-1 text-caption tabular-nums">{counts[value]}</span>
      </span>
    ),
  }));

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <CollectionToolbar locale={locale} leading={
        <PrimaryTabs
          className="relative min-w-0 flex-1"
          tabs={tabs}
          value={filters.family}
          onChange={changeFamily}
          label={t(locale, "skillsDictionary.familyLabel")}
          tabId={tabId}
          panelId="skills-panel"
        />
      } />
      <section className="min-w-0" role="tabpanel" id="skills-panel" aria-labelledby={tabId(filters.family)}>
        {sorted.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm text-muted" role="status">{t(locale, "skillsDictionary.empty")}</p>
            {hasActiveFilters && (
              <button type="button" onClick={resetFilters} className="button button-flat mt-2">
                {t(locale, "filter.reset")}
              </button>
            )}
          </div>
        ) : (
          <ul className="paper divide-y divide-divider">
            {sorted.map((row) => (
              <SkillRow
                key={row.entry.key}
                locale={locale}
                row={row}
                showFamily={filters.family === "all"}
                expanded={expandedKeys.includes(row.entry.key)}
                onToggle={toggleSkill}
              />
            ))}
          </ul>
        )}
      </section>
    </ServerScope>
  );
}

interface SkillRowProps {
  locale: AppLocale;
  row: SkillListRow;
  showFamily: boolean;
  expanded: boolean;
  onToggle: (key: string) => void;
}

const SkillRow = memo(function SkillRow({ locale, row, showFamily, expanded, onToggle }: SkillRowProps) {
  const assetUrl = useAssetUrl();
  const { entry, cardCount } = row;
  const preview = entry.levels.findLast((level) => level.description.trim()) ?? entry.levels.at(-1);
  const detailId = `skill-${entry.family}-${entry.id}`;

  return (
    <li className="min-w-0 [overflow-wrap:anywhere]">
      <h2>
        <button
          type="button"
          className="interactive flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left sm:gap-3 sm:px-4"
          aria-expanded={expanded}
          aria-controls={detailId}
          onClick={() => onToggle(entry.key)}
        >
          {entry.iconUrl && (
            <img src={assetUrl(entry.iconUrl)} alt="" loading="lazy" decoding="async" className="size-8 shrink-0 object-contain sm:size-10" />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                <span className="text-subtitle text-ink">{entry.name}</span>
                {showFamily && <span className="text-caption text-primary">{t(locale, `skillsDictionary.families.${entry.family}`)}</span>}
                <span className="text-caption tabular-nums text-muted">#{entry.id}</span>
              </span>
              <span className="text-caption tabular-nums text-muted">{t(locale, "skillsDictionary.ownersCount", { count: cardCount })}</span>
              <Icon name={expanded ? "chevronUp" : "chevronDown"} className="size-5 shrink-0 text-muted" />
            </span>
            {!expanded && preview && (
              <span className="line-clamp-2 text-sm text-muted">
                {entry.levels.length > 1 && (
                  <span className="mr-2 text-caption tabular-nums">{t(locale, "skillsDictionary.levelSingle", { n: preview.level })}</span>
                )}
                {preview.description || "—"}
              </span>
            )}
          </span>
        </button>
      </h2>
      <div id={detailId} hidden={!expanded}>
        {expanded && <SkillDetails locale={locale} row={row} />}
      </div>
    </li>
  );
});
