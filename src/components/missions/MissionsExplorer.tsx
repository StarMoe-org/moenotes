"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import BannerImage from "@/components/shared/BannerImage";
import RewardChip from "@/components/shared/RewardChip";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import ServerAvailabilityBadge from "@/components/shared/ServerAvailabilityBadge";
import ServerScope from "@/components/shared/ServerScope";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import type { LimitedMissionGroupSummary } from "@/lib/masterdata/build-missions";
import { missionCategoryKey, parseMissionsDeepLink, type MissionCategoryViewModel, type RegularMissionViewModel } from "@/lib/missions/data";
import { entityLinkPath } from "@/lib/route/entity-link";
import { replaceQueryParam } from "@/lib/route/url-state";
import { compareByStartDesc, formatScheduleRange } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useServerList } from "@/lib/servers/use-content-server";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  categories: ServerFaceted<MissionCategoryViewModel>[];
  limitedGroups: ServerFaceted<LimitedMissionGroupSummary>[];
  servers: GameServer[];
}

type Tab = number | "limited";

export default function MissionsExplorer({ locale, servers, categories: initialCategories, limitedGroups: initialGroups }: Props) {
  const { server, items: categories } = useServerList(locale, servers, initialCategories);
  const groups = useMemo(() => initialGroups.filter((group) => group.servers.includes(server)), [initialGroups, server]);
  const { showSpoiler, now } = useSpoilerSetting();

  const visibleCategories = useMemo(() => {
    if (showSpoiler) return categories;
    return categories.map((cat) => ({
      ...cat,
      missions: cat.missions.filter((mission) => !isSpoiler(mission.startAt, now)),
    }));
  }, [categories, showSpoiler, now]);

  const visibleGroups = useMemo(() => {
    const base = showSpoiler ? groups : groups.filter((group) => !isSpoiler(group.startAt, now));
    return [...base].sort(compareByStartDesc);
  }, [groups, showSpoiler, now]);

  const [tab, setTab] = useState<Tab | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const pendingScroll = useRef<string | null>(null);

  useEffect(() => {
    const { mode, id } = parseMissionsDeepLink(window.location.search);
    if (mode === "limited") {
      setTab("limited");
      const group = id === null ? undefined : visibleGroups.find((entry) => entry.id === id || entry.missionIds.includes(id));
      if (group) setHighlight(`limited-${group.id}`);
    } else if (mode === "regular" || id !== null) {
      const category = id === null ? undefined : visibleCategories.find((entry) => entry.missions.some((mission) => mission.id === id));
      if (category) {
        setTab(category.id);
        setHighlight(`mission-${id}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    pendingScroll.current = highlight;
  }, [highlight]);

  const activeTab: Tab = tab ?? visibleCategories[0]?.id ?? "limited";
  const active = typeof activeTab === "number" ? visibleCategories.find((category) => category.id === activeTab) : undefined;

  useEffect(() => {
    const target = pendingScroll.current;
    if (!target) return;
    const handle = window.requestAnimationFrame(() => {
      const element = document.getElementById(target);
      if (!element) return;
      element.scrollIntoView({ block: "center" });
      pendingScroll.current = null;
    });
    return () => window.cancelAnimationFrame(handle);
  }, [activeTab, highlight, visibleCategories, visibleGroups]);

  const pick = (next: Tab) => {
    setTab(next);
    setHighlight(null);
    replaceQueryParam("mode", next === "limited" ? "limited" : "regular");
    replaceQueryParam("id", null);
  };

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <nav aria-label={t(locale, "missions.tabs")} className="tabs">
        {visibleCategories.map((category) => (
          <button key={category.id} type="button" onClick={() => pick(category.id)} aria-pressed={activeTab === category.id} className="tab">
            {t(locale, `missions.categories.${missionCategoryKey(category.id)}`)}
            <span className="ml-2 font-mono text-caption opacity-70">{category.missions.length}</span>
          </button>
        ))}
        <button type="button" onClick={() => pick("limited")} aria-pressed={activeTab === "limited"} className="tab">
          {t(locale, "missions.limited")}
          <span className="ml-2 font-mono text-caption opacity-70">{visibleGroups.length}</span>
        </button>
      </nav>

      <div className="mt-4" aria-live="polite">
        {activeTab === "limited" ? (
          <LimitedGroups locale={locale} groups={visibleGroups} servers={servers} highlight={highlight} />
        ) : active ? (
          <MissionList locale={locale} category={active} highlight={highlight} />
        ) : (
          <p className="paper p-4 text-center text-sm text-muted">{t(locale, "missions.empty")}</p>
        )}
      </div>
    </ServerScope>
  );
}

function MissionList({ locale, category, highlight }: { locale: AppLocale; category: MissionCategoryViewModel; highlight: string | null }) {
  if (!category.missions.length) return <p className="paper p-4 text-center text-sm text-muted">{t(locale, "missions.empty")}</p>;
  return (
    <div className="paper overflow-hidden">
      <div className="hidden grid-cols-[minmax(0,1fr)_6rem_minmax(0,16rem)] gap-4 border-b border-divider px-4 py-2 text-caption text-muted md:grid">
        <span>{t(locale, "missions.columns.mission")}</span>
        <span className="text-right">{t(locale, "missions.columns.goal")}</span>
        <span>{t(locale, "missions.columns.rewards")}</span>
      </div>
      <ol className="divide-y divide-divider">
        {category.missions.map((mission) => <MissionRow key={mission.id} locale={locale} mission={mission} highlighted={highlight === `mission-${mission.id}`} />)}
      </ol>
    </div>
  );
}

function MissionRow({ locale, mission, highlighted }: { locale: AppLocale; mission: RegularMissionViewModel; highlighted: boolean }) {
  return (
    <li
      id={`mission-${mission.id}`}
      className={`grid scroll-mt-28 gap-2 p-2 sm:px-4 md:grid-cols-[minmax(0,1fr)_6rem_minmax(0,16rem)] md:items-center md:gap-4 ${highlighted ? "bg-primary-light ring-2 ring-inset ring-primary" : ""}`}
      aria-current={highlighted ? "true" : undefined}
    >
      <div className="min-w-0">
        <p className="whitespace-pre-line text-sm leading-6 text-ink">{mission.description}</p>
        <span className="mt-0.5 block font-mono text-caption text-muted">#{mission.id}</span>
      </div>
      <span className="font-mono text-label tabular-nums text-primary md:text-right">
        <span className="mr-2 font-sans text-caption text-muted md:hidden">{t(locale, "missions.columns.goal")}</span>
        {mission.goal.toLocaleString(locale)}
      </span>
      <div className="flex min-w-0 flex-col gap-2">
        {mission.rewards.length ? mission.rewards.map((reward, index) => <RewardChip key={`${reward.kind}:${reward.id}:${index}`} reward={reward} locale={locale} />) : <span className="text-caption text-muted">—</span>}
      </div>
    </li>
  );
}

function LimitedGroups({ locale, groups, servers, highlight }: { locale: AppLocale; groups: ServerFaceted<LimitedMissionGroupSummary>[]; servers: GameServer[]; highlight: string | null }) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  if (!groups.length) return <p className="paper p-4 text-center text-sm text-muted">{t(locale, "missions.noLimited")}</p>;
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
      {groups.map((group) => {
        const highlighted = highlight === `limited-${group.id}`;
        return (
          <li key={group.id} id={`limited-${group.id}`} className="min-w-0 scroll-mt-28">
            <a
              href={localizePath(entityLinkPath({ routeId: "rewards", detailId: group.slug }), locale)}
              className={`list-card group flex h-full min-w-0 flex-col overflow-hidden hover:bg-subtle ${highlighted ? "ring-2 ring-primary" : ""}`}
              aria-current={highlighted ? "true" : undefined}
            >
              <div className="relative border-b border-divider">
                <BannerImage src={group.bannerUrl} alt="" fallback={group.title} />
                <div className="absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-1.5">
                  <ScheduleBadge locale={locale} startAt={group.startAt} endAt={group.endAt} now={now} />
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-1 p-2">
                <h3 className="line-clamp-2 text-label leading-5 text-ink group-hover:text-primary">{group.title}</h3>
                <p className="text-caption tabular-nums text-muted">{formatScheduleRange(group.startAt, group.endAt, locale, timeZone) || t(locale, "rewards.alwaysOpen")}</p>
                <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-caption text-muted">
                  <span>{t(locale, "rewards.missionCount", { count: group.missionCount })}</span>
                  <ServerAvailabilityBadge locale={locale} entity={group} servers={servers} />
                </div>
              </div>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
