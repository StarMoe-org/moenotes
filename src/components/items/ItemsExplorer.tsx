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
import BaseFilters, { FilterSection } from "@/components/shared/BaseFilters";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import Popover from "@/components/shared/Popover";
import { useListPageMemory } from "@/lib/scroll/use-list-page-memory";
import {
  type ItemViewModel,
} from "@/lib/items/data";
import { getItemIconUrl } from "@/lib/items/assets";
import { localizePath } from "@/i18n/routing";
import { entityLinkPath } from "@/lib/route/entity-link";

interface Props {
  locale: AppLocale;
  initialItems: ServerFaceted<ItemViewModel>[];
  servers: GameServer[];
}

const displayGroups = [0, 1, 2, 3];

export default function ItemsExplorer({ locale, servers, initialItems }: Props) {
  const memory = useListPageMemory("items");
  const { server, items } = useServerList(locale, servers, initialItems);
  const [query, setQuery] = useState("");
  const sort = useListSort("items", locale, "");
  const [selectedGroups, setSelectedGroups] = useState<number[]>([]);

  useEffect(() => {
    const remembered = parseRememberedFilters(memory.state?.filtersHash);
    setQuery(remembered.query);
    setSelectedGroups(remembered.groups);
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
      groups: selectedGroups,
    });
    memory.saveState({ scrollY: window.scrollY, filtersHash });
  }, [query, selectedGroups, memory]);

  useEffect(() => {
    window.addEventListener("beforeunload", saveCurrentState);
    return () => {
      window.removeEventListener("beforeunload", saveCurrentState);
      saveCurrentState();
    };
  }, [saveCurrentState]);

  const filteredItems = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items.filter((item) => {
      if (selectedGroups.length > 0 && !selectedGroups.includes(item.group)) return false;
      return !needle || item.searchText.includes(needle);
    });
  }, [items, query, selectedGroups]);

  const sortedEntries = useMemo(() => sortEntries(filteredItems, sort.value, locale), [filteredItems, sort.value, locale]);

  const hasActiveFilters = sort.value !== "default" || Boolean(query) || selectedGroups.length > 0;

  const resetFilters = () => {
    sort.onChange("default");
    setQuery("");
    setSelectedGroups([]);
    memory.clearState();
  };

  const quickFilterContent = (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, "items.filterTitle")}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "items.searchPlaceholder")}
      resultCount={filteredItems.length}
      totalCount={items.length}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <FilterSection title={t(locale, "nav.items.items")}>
        <div className="relative mt-2">
          <Popover
            matchTriggerWidth
            trigger={({ ref, onClick, ...aria }) => (
              <button
                ref={ref as React.Ref<HTMLButtonElement>}
                type="button"
                className="interactive flex min-h-10 w-full items-center justify-between gap-2 rounded border border-divider px-3 py-1.5 text-left text-sm"
                onClick={onClick}
                {...aria}
              >
                {selectedGroups.length === 0 ? t(locale, "items.allGroups") : t(locale, `items.groups.${selectedGroups[0]}`)}
                <svg className="h-4 w-4 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
            )}
          >
            {({ close: closePopover }) => (
              <div>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={selectedGroups.length === 0}
                  className="menu-item"
                  onClick={() => {
                    setSelectedGroups([]);
                    closePopover();
                  }}
                >
                  {t(locale, "items.allGroups")}
                </button>
                {displayGroups.map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selectedGroups.includes(value)}
                    className="menu-item"
                    onClick={() => {
                      setSelectedGroups([value]);
                      closePopover();
                    }}
                  >
                    {t(locale, `items.groups.${value}`)}
                  </button>
                ))}
              </div>
            )}
          </Popover>
        </div>
      </FilterSection>
    </BaseFilters>
  );

  useQuickFilter(t(locale, "items.filterTitle"), quickFilterContent, [
    sort.value,
    query,
    selectedGroups,
    displayGroups,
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
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 3xl:grid-cols-6 4xl:grid-cols-7 5xl:grid-cols-8">
            {sortedEntries.map((item) => (
              <ItemCard key={item.id} item={item} locale={locale} onOpen={saveCurrentState} />
            ))}
          </div>
        )}
      </section>
    </ServerScope>
  );
}

function ItemCard({ item, locale, onOpen }: { item: ItemViewModel; locale: AppLocale; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  const source = useAssetUrl()(getItemIconUrl(item.imagePath, locale));

  return (
    <a
      className="list-card flex min-w-0 flex-col overflow-hidden"
      href={localizePath(entityLinkPath({ routeId: "items", detailId: item.id }), locale)}
      onClick={onOpen}
      data-list-item-id={item.id}
    >
      <div className="grid h-24 place-items-center bg-paper p-2 sm:h-28">
        {!failed ? (
          <img
            className="size-20 object-contain"
            src={source}
            alt={item.name}
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="grid h-full place-items-center text-center text-caption text-muted">
            {item.name}
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2 sm:p-3">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-label [overflow-wrap:anywhere]" title={item.name}>
            {item.name}
          </h3>
          <p className="mt-0.5 line-clamp-3 text-caption text-muted [overflow-wrap:anywhere]" title={item.desc}>
            {item.desc}
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 border-t border-divider pt-1.5 text-caption tabular-nums text-muted">
          <span>#{item.id}</span>
          <span>
            {t(locale, `items.groups.${item.group}`)}
          </span>
        </div>
      </div>
    </a>
  );
}

function EmptyState({ locale, onReset }: { locale: AppLocale; onReset: () => void }) {
  return (
    <div className="py-6 text-center">
      <h3 className="text-subtitle text-ink">{t(locale, "items.emptyTitle")}</h3>
      <button
        type="button"
        onClick={onReset}
        className="button button-flat mt-2"
      >
        {t(locale, "items.reset")}
      </button>
    </div>
  );
}

function parseRememberedFilters(raw?: string) {
  const fallback = {
    query: "",
    groups: [] as number[],
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<typeof fallback>;
    return {
      query: typeof parsed.query === "string" ? parsed.query : "",
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
    };
  } catch {
    return fallback;
  }
}
