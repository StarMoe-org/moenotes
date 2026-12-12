"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { HelpCarousels, HelpRichText } from "@/components/help/HelpParts";
import ProgressionReferenceView, { EXP_SOURCES, type ExpSource } from "@/components/help/ProgressionReferenceView";
import BaseFilters, { FilterButton, FilterSection, FilterToggle } from "@/components/shared/BaseFilters";
import PrimaryTabs from "@/components/shared/PrimaryTabs";
import ServerScope from "@/components/shared/ServerScope";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import type { HelpCategoryViewModel, HelpEntryViewModel, HelpTopicViewModel } from "@/lib/help/data";
import { helpTopicPath } from "@/lib/help/paths";
import type { ProgressionReferenceViewModel } from "@/lib/progression/data";
import { readQueryParam, replaceQueryParam } from "@/lib/route/url-state";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useServerList } from "@/lib/servers/use-content-server";

const TABS = ["manual", "tips", "faq", "progression"] as const;
type HelpTab = typeof TABS[number];

interface Props {
  locale: AppLocale;
  servers: GameServer[];
  categories: ServerFaceted<HelpCategoryViewModel>[];
  topics: ServerFaceted<HelpTopicViewModel>[];
  tips: ServerFaceted<HelpEntryViewModel>[];
  faq: ServerFaceted<HelpEntryViewModel>[];
  progressionByServer?: Partial<Record<GameServer, ProgressionReferenceViewModel>>;
}

const isTab = (value: string | null): value is HelpTab => value !== null && (TABS as readonly string[]).includes(value);

export default function HelpExplorer({
  locale,
  servers,
  categories: allCategories,
  topics: allTopics,
  tips: allTips,
  faq: allFaq,
  progressionByServer,
}: Props) {
  const { server, items: categories } = useServerList(locale, servers, allCategories);
  const topics = useServerList(locale, servers, allTopics).items;
  const tips = useServerList(locale, servers, allTips).items;
  const faq = useServerList(locale, servers, allFaq).items;
  const id = useId();
  const [tab, setTab] = useState<HelpTab>("manual");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [progressionQuery, setProgressionQuery] = useState("");
  const [expSource, setExpSource] = useState<ExpSource>("player");
  const [milestonesOnly, setMilestonesOnly] = useState(true);

  useEffect(() => {
    const fromUrl = readQueryParam("tab");
    if (isTab(fromUrl)) setTab(fromUrl);
    else if (fromUrl !== null) replaceQueryParam("tab", null);
    const category = Number(readQueryParam("category"));
    if (Number.isInteger(category) && category > 0) setCategoryId(category);
  }, []);

  function pickTab(next: HelpTab) {
    setTab(next);
    replaceQueryParam("tab", next === "manual" ? null : next);
  }

  function pickCategory(next: number) {
    setCategoryId(next);
    replaceQueryParam("category", String(next));
  }

  const activeCategory = categories.find((category) => category.id === categoryId) ?? categories[0];
  const topicMap = useMemo(() => new Map(topics.map((topic) => [topic.id, topic])), [topics]);
  const needle = query.trim().toLocaleLowerCase();
  const shownTopics = useMemo(() => {
    if (needle) return topics.filter((topic) => topic.searchText.includes(needle));
    return activeCategory?.topicIds.map((topicId) => topicMap.get(topicId)).filter((topic) => topic !== undefined) ?? [];
  }, [topics, needle, activeCategory, topicMap]);
  const serverProgression = progressionByServer?.[server];
  const tabCount: Record<HelpTab, number> = {
    manual: topics.length,
    tips: tips.length,
    faq: faq.length,
    progression: serverProgression ? Object.values(serverProgression).filter((rows) => rows.length > 0).length : 0,
  };
  const hasProgressionFilter = Boolean(progressionQuery.trim()) || expSource !== "player" || !milestonesOnly;
  const progressionQuickFilter = (
    <BaseFilters
      locale={locale}
      variant="plain"
      title={t(locale, "skillsDictionary.progressionFilterTitle")}
      searchValue={progressionQuery}
      onSearchChange={setProgressionQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "skillsDictionary.progressionSearchPlaceholder")}
      hasActiveFilters={hasProgressionFilter}
      onReset={() => { setProgressionQuery(""); setExpSource("player"); setMilestonesOnly(true); }}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <FilterSection title={t(locale, "progressionRef.calcSource")}>
        <div className="flex flex-wrap gap-2">
          {EXP_SOURCES.map((src) => (
            <FilterButton key={src} active={expSource === src} onClick={() => setExpSource(src)}>
              {t(locale, `progressionRef.expTabs.${src}`)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>
      <FilterToggle checked={milestonesOnly} onChange={setMilestonesOnly} label={t(locale, "progressionRef.milestonesOnly")} />
    </BaseFilters>
  );
  useQuickFilter(
    t(locale, "skillsDictionary.progressionFilterTitle"),
    tab === "progression" ? progressionQuickFilter : null,
    [tab, progressionQuery, expSource, milestonesOnly, hasProgressionFilter, locale],
  );

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <div className="paper min-w-0 [overflow-wrap:anywhere]">
        <PrimaryTabs
          tabs={TABS.map((value) => ({
            value,
            label: <span>{t(locale, `help.tabs.${value}`)} <span className="ml-1 text-caption tabular-nums">{tabCount[value]}</span></span>,
          }))}
          value={tab}
          onChange={pickTab}
          label={t(locale, "help.tabsLabel")}
          tabId={(value) => `${id}-${value}`}
          panelId={`${id}-panel`}
        />
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} tabIndex={0}>
          {tab !== "progression" && !tabCount[tab] ? (
            <Empty text={t(locale, "help.empty")} />
          ) : tab === "manual" ? (
            <>
              <div className="px-4 py-2">
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t(locale, "help.searchPlaceholder")}
                  aria-label={t(locale, "filter.search")}
                  className="text-field"
                />
              </div>
              <div className={needle ? "" : "grid min-w-0 lg:grid-cols-[14rem_minmax(0,1fr)]"}>
                {!needle && (
                  <nav aria-label={t(locale, "help.categories")} className="flex overflow-x-auto border-b border-divider lg:flex-col lg:border-r lg:border-b-0">
                    {categories.map((category) => (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => pickCategory(category.id)}
                        aria-current={category.id === activeCategory?.id ? "true" : undefined}
                        className="menu-item w-auto shrink-0 justify-between border-l-2 border-transparent aria-[current=true]:border-primary lg:w-full"
                      >
                        {category.title}
                        <span className="text-caption tabular-nums">{category.topicIds.length}</span>
                      </button>
                    ))}
                  </nav>
                )}
                <div className="min-w-0">
                  {!needle && activeCategory && <h2 className="sr-only">{activeCategory.title}</h2>}
                  {needle && !shownTopics.length ? (
                    <Empty text={t(locale, "help.noResults")} />
                  ) : (
                    <ul className="divide-y divide-divider">
                      {shownTopics.map((topic) => (
                        <li key={topic.id}>
                          <a href={localizePath(helpTopicPath(topic.id), locale)} className="interactive flex min-h-12 flex-col justify-center px-4 py-2 hover:text-primary">
                            {needle && <span className="text-caption text-muted">{topic.categoryTitle}</span>}
                            <span className="text-label">{topic.title}</span>
                            <span className="mt-1 line-clamp-2 text-sm text-muted">{topic.body.text}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!needle && activeCategory && activeCategory.carousels.length > 0 && (
                    <div className="border-t border-divider p-4">
                      <HelpCarousels locale={locale} carousels={activeCategory.carousels} />
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : tab === "tips" ? (
            <ul className="divide-y divide-divider">
              {tips.map((tip) => (
                <li key={tip.id} className="px-4 py-4">
                  <h2 className="text-subtitle">{tip.title}</h2>
                  <HelpRichText value={tip.body} className="mt-1 text-sm leading-6" />
                </li>
              ))}
            </ul>
          ) : tab === "faq" ? (
            <div className="divide-y divide-divider">
              {faq.map((entry) => (
                <details key={entry.id} className="group">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-label hover:bg-hover">
                    <span>{entry.title}</span>
                    <svg className="size-4 shrink-0 text-muted group-open:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                  </summary>
                  <HelpRichText value={entry.body} className="px-4 pb-4 text-sm leading-6" />
                </details>
              ))}
            </div>
          ) : (
            <ProgressionReferenceView
              locale={locale}
              data={serverProgression}
              query={progressionQuery}
              expSource={expSource}
              onExpSourceChange={setExpSource}
              milestonesOnly={milestonesOnly}
              onMilestonesOnlyChange={setMilestonesOnly}
            />
          )}
        </div>
      </div>
    </ServerScope>
  );
}

function Empty({ text }: { text: string }) {
  return <p role="status" className="p-4 text-sm text-muted">{text}</p>;
}
