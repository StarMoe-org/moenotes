"use client";

import { useEffect, useMemo, useState } from "react";
import { FilterButton } from "@/components/shared/BaseFilters";
import RewardChip from "@/components/shared/RewardChip";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import ScheduleCountdown from "@/components/shared/ScheduleCountdown";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getArenaRankMedalUrl } from "@/lib/arena/assets";
import {
  buildArenaDeckQuery,
  nextArenaTransitionAt,
  selectActiveLeagueRuleIndex,
  selectDefaultArenaSeason,
  type ArenaCatalogViewModel,
  type ArenaLeagueViewModel,
  type ArenaRangeRewardViewModel,
  type ArenaRuleViewModel,
} from "@/lib/arena/data";
import { getBandSmallIconUrl, getCardTypeIconUrl, type CardType } from "@/lib/cards/assets";
import { getArenaRankingHref } from "@/lib/game-api/links";
import { getRoutePathById } from "@/lib/route/registry";
import { formatMasterDate, formatScheduleRange } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import { useAssetUrl, useContentServerScope } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  catalog: ArenaCatalogViewModel | undefined;
  query?: string;
  selectedSeasonId?: number | null;
  onSelectSeasonId?: (id: number) => void;
  selectedBandIds?: readonly number[];
}

const REWARD_TABS = ["ranks", "daily", "season"] as const;
type RewardTab = (typeof REWARD_TABS)[number];

function isCardType(value: number): value is CardType {
  return value >= 1 && value <= 5;
}

function formatDurationLeft(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export default function ArenaOverviewPanel({
  locale,
  catalog,
  query = "",
  selectedSeasonId: controlledSeasonId = null,
  onSelectSeasonId,
  selectedBandIds = [],
}: Props) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const assetUrl = useAssetUrl();
  const { server } = useContentServerScope();
  const seasons = catalog?.seasons ?? [];
  const defaultSeason = useMemo(() => selectDefaultArenaSeason(seasons, now), [seasons, now]);
  const [localSeasonId, setLocalSeasonId] = useState<number | null>(null);
  const [rewardTab, setRewardTab] = useState<RewardTab>("ranks");
  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(null);

  const effectiveSeasonId = controlledSeasonId ?? localSeasonId;
  const pickSeason = (id: number) => {
    setLocalSeasonId(id);
    onSelectSeasonId?.(id);
  };

  const season = useMemo(
    () => seasons.find((entry) => entry.id === effectiveSeasonId) ?? defaultSeason,
    [seasons, effectiveSeasonId, defaultSeason],
  );

  const nextTransition = useMemo(() => nextArenaTransitionAt(season, now), [season, now]);

  if (!season || seasons.length === 0) {
    return (
      <div className="paper p-4 text-center">
        <p className="text-sm text-muted">{t(locale, "arenaOverview.empty")}</p>
      </div>
    );
  }

  const visibleLeagues =
    selectedBandIds.length > 0
      ? season.leagues.filter((entry) => selectedBandIds.includes(entry.bandId))
      : season.leagues;

  const activeRewardLeague =
    visibleLeagues.find((entry) => entry.id === selectedLeagueId) ?? visibleLeagues[0] ?? season.leagues[0] ?? null;

  return (
    <div className="space-y-4">
      <section className="paper flex flex-col gap-2 p-2 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {seasons.length > 1 ? (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t(locale, "arenaOverview.seasonLabel")}>
                {seasons.map((entry) => (
                  <FilterButton
                    key={entry.id}
                    active={entry.id === season.id}
                    onClick={() => pickSeason(entry.id)}
                  >
                    {entry.title}
                  </FilterButton>
                ))}
              </div>
            ) : (
              <h2 className="text-subtitle text-ink">{season.title}</h2>
            )}
            <ScheduleBadge locale={locale} startAt={season.startAt} endAt={season.endAt} now={now} />
            <ScheduleCountdown locale={locale} startAt={season.startAt} endAt={season.endAt} now={now} />
          </div>

          {now !== null && nextTransition !== null && nextTransition > now && (
            <div className="inline-flex items-center gap-2 text-caption text-primary tabular-nums">
              <span>{t(locale, "arenaOverview.nextTransition")}</span>
              <strong>{formatDurationLeft(nextTransition - now)}</strong>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted tabular-nums">
          <span>{formatScheduleRange(season.startAt, season.endAt, locale, timeZone)}</span>
          {season.rankingEndAt && season.rankingEndAt !== season.endAt && (
            <span>
              {t(locale, "arenaOverview.rankingEndAt", {
                time: formatMasterDate(season.rankingEndAt, locale, true, timeZone),
              })}
            </span>
          )}
        </div>
      </section>

      <section className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-2">
        {visibleLeagues.map((league) => (
          <LeagueCard
            key={`${season.id}:${league.id}`}
            locale={locale}
            server={server}
            seasonId={season.id}
            league={league}
            query={query}
            now={now}
            timeZone={timeZone}
            assetUrl={assetUrl}
          />
        ))}
      </section>

      <section className="paper space-y-4 p-2 sm:p-4">
        <div className="space-y-2">
          <h3 className="text-subtitle text-ink">
            {t(locale, "arenaOverview.rewardsHeading")}
          </h3>
          <div className="tabs" role="tablist" aria-label={t(locale, "arenaOverview.rewardsHeading")}>
            {REWARD_TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={rewardTab === key}
                onClick={() => setRewardTab(key)}
                className="tab"
              >
                {t(locale, `arenaOverview.rewardTabs.${key}`)}
              </button>
            ))}
          </div>
        </div>

        {rewardTab === "ranks" ? (
          <div className="space-y-2">
            {visibleLeagues.length > 1 && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t(locale, "arenaOverview.rankBandLabel")}>
                {visibleLeagues.map((league) => (
                  <FilterButton
                    key={league.id}
                    active={activeRewardLeague?.id === league.id}
                    onClick={() => setSelectedLeagueId(league.id)}
                  >
                    {league.bandId > 0 && <img src={assetUrl(getBandSmallIconUrl(league.bandId))} alt="" className="mr-1.5 h-4 w-4 object-contain" />}
                    <span>{league.name}</span>
                  </FilterButton>
                ))}
              </div>
            )}
            {!activeRewardLeague || activeRewardLeague.ranks.length === 0 ? (
              <p className="text-sm text-muted">{t(locale, "arenaOverview.noRewards")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-caption">
                  <thead className="bg-subtle text-caption text-muted">
                    <tr>
                      <th className="p-2 font-medium">{t(locale, "arenaOverview.columns.rank")}</th>
                      <th className="p-2 font-medium text-right">{t(locale, "arenaOverview.columns.lp")}</th>
                      <th className="p-2 font-medium">{t(locale, "arenaOverview.columns.promotion")}</th>
                      <th className="p-2 font-medium">{t(locale, "arenaOverview.columns.daily")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {activeRewardLeague.ranks.map((step) => {
                      const medalUrl = getArenaRankMedalUrl(step.rank, locale);
                      return (
                        <tr key={step.id} className="hover:bg-paper">
                          <td className="p-2 font-medium text-ink">
                            <span className="flex min-w-0 items-center gap-1.5">
                              {medalUrl && (
                                <img src={assetUrl(medalUrl)} alt="" className="h-6 w-6 shrink-0 object-contain" loading="lazy" />
                              )}
                              <span className="truncate">
                                {step.name || `Rank ${step.rank}${step.division > 0 ? `-${step.division}` : ""}`}
                              </span>
                            </span>
                          </td>
                          <td className="p-2 text-right font-mono tabular-nums text-ink">
                            {new Intl.NumberFormat(locale).format(step.lp)}
                          </td>
                          <td className="p-2">
                            <RewardList locale={locale} rewards={step.promotionRewards} />
                          </td>
                          <td className="p-2">
                            <RewardList locale={locale} rewards={step.dailyRewards} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <RangeRewardTable
            locale={locale}
            rows={rewardTab === "daily" ? season.dailyRewards : season.seasonRewards}
          />
        )}
      </section>
    </div>
  );
}

function LeagueCard({
  locale,
  server,
  seasonId,
  league,
  query,
  now,
  timeZone,
  assetUrl,
}: {
  locale: AppLocale;
  server: GameServer;
  seasonId: number;
  league: ArenaLeagueViewModel;
  query: string;
  now: number | null;
  timeZone: string | null;
  assetUrl: (url: string) => string;
}) {
  const needle = query.trim().toLocaleLowerCase();
  const filteredSongs = useMemo(
    () => (needle ? league.songs.filter((song) => song.title.toLocaleLowerCase().includes(needle)) : league.songs),
    [league.songs, needle],
  );
  const liveIndex = useMemo(() => selectActiveLeagueRuleIndex(league.rules, now), [league.rules, now]);
  const [weekIndex, setWeekIndex] = useState<number>(() => Math.max(0, liveIndex));

  useEffect(() => {
    if (liveIndex >= 0) setWeekIndex(liveIndex);
  }, [liveIndex]);

  const rule: ArenaRuleViewModel | null = league.rules[weekIndex] ?? league.rules[0] ?? null;
  const isLiveWeek = weekIndex === liveIndex && liveIndex >= 0;

  const deckBase = localizePath(getRoutePathById("deck"), locale);
  const deckHref = `${deckBase}?${buildArenaDeckQuery({
    leagueId: league.id,
    bandId: league.bandId,
    rule,
    isLiveRule: isLiveWeek,
  })}`;
  const rankingHref = getArenaRankingHref(locale, { server, season: seasonId, band: league.bandId });

  return (
    <article
      className="paper flex flex-col min-w-0 gap-2 p-2 sm:p-4"
      style={league.color ? { borderTopWidth: "2px", borderTopColor: league.color } : undefined}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {league.bandId > 0 && (
            <img
              src={assetUrl(getBandSmallIconUrl(league.bandId))}
              alt=""
              className="h-7 w-7 shrink-0 object-contain"
            />
          )}
          <h3 className="truncate text-subtitle text-ink">{league.name}</h3>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <a href={rankingHref} className="button button-secondary button-small shrink-0">
            {t(locale, "arenaOverview.openRanking")}
          </a>
          <a href={deckHref} className="button button-secondary button-small shrink-0">
            {t(locale, isLiveWeek ? "arenaOverview.openDeck" : "arenaOverview.openDeckWeek")}
          </a>
        </div>
      </header>

      {rule ? (
        <div className="border-t border-divider pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-label text-ink">
                {t(locale, "arenaOverview.weekIndex", { n: weekIndex + 1 })}
              </span>
              {isLiveWeek && (
                <span className="text-caption text-primary">
                  {t(locale, "arenaOverview.liveWeek")}
                </span>
              )}
            </div>
            {league.rules.length > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={weekIndex <= 0}
                  onClick={() => setWeekIndex((idx) => Math.max(0, idx - 1))}
                  aria-label={t(locale, "arenaOverview.prevWeek")}
                  className="icon-button icon-button-small"
                >
                  <Icon name="chevronLeft" className="h-4 w-4" />
                </button>
                <span className="text-caption tabular-nums text-muted">
                  {weekIndex + 1}/{league.rules.length}
                </span>
                <button
                  type="button"
                  disabled={weekIndex >= league.rules.length - 1}
                  onClick={() => setWeekIndex((idx) => Math.min(league.rules.length - 1, idx + 1))}
                  aria-label={t(locale, "arenaOverview.nextWeek")}
                  className="icon-button icon-button-small"
                >
                  <Icon name="chevronRight" className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <p className="mt-1 text-caption tabular-nums text-muted">
            {formatScheduleRange(rule.startAt, rule.endAt, locale, timeZone)}
          </p>

          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between min-w-0 py-1">
              <span className="text-caption text-muted">
                {t(locale, "arenaOverview.musicAttribute")}
              </span>
              <AttributePill locale={locale} musicType={rule.musicType} />
            </div>
            <div className="flex items-center justify-between gap-1.5 min-w-0 py-1">
              <span className="shrink-0 text-caption text-muted">
                {t(locale, "arenaOverview.missionsLabel")}
              </span>
              <div className="flex flex-wrap justify-end gap-1">
                {rule.missions.map((mission, idx) => (
                  <MissionBadge key={idx} locale={locale} slot={idx + 1} mission={mission} />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {league.rules.length > 1 && (
        <details className="group border-t border-divider">
          <summary className="flex cursor-pointer list-none items-center justify-between py-2 text-caption text-muted hover:text-ink">
            <span>{t(locale, "arenaOverview.allRotations", { count: league.rules.length })}</span>
            <Icon name="chevronDown" className="h-4 w-4 group-open:rotate-180" />
          </summary>
          <ul className="divide-y divide-divider/50 border-t border-divider/60 text-caption">
            {league.rules.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setWeekIndex(idx)}
                  className={`flex w-full flex-wrap items-center justify-between gap-2 p-2 text-left ${
                    idx === weekIndex ? "bg-primary-light font-medium text-primary-text" : "hover:bg-paper"
                  }`}
                >
                  <span className="tabular-nums">
                    {t(locale, "arenaOverview.weekIndex", { n: idx + 1 })}
                    {idx === liveIndex ? ` · ${t(locale, "arenaOverview.liveWeek")}` : ""}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <AttributePill locale={locale} musicType={item.musicType} compact />
                    <span className="font-mono text-caption text-muted">
                      {item.missions.map((m) => t(locale, `arenaOverview.missions.${m}`)).join("/")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {filteredSongs.length > 0 && (
        <details open={Boolean(needle)} className="group mt-auto border-t border-divider">
          <summary className="flex cursor-pointer list-none items-center justify-between py-2 text-caption text-muted hover:text-ink">
            <span>{t(locale, "arenaOverview.songPool", { count: filteredSongs.length })}</span>
            <Icon name="chevronDown" className="h-4 w-4 group-open:rotate-180" />
          </summary>
          <div className="max-h-64 divide-y divide-divider overflow-y-auto">
            {filteredSongs.map((song) => (
              <a
                key={song.id}
                href={localizePath(`${getRoutePathById("music")}/${song.id}`, locale)}
                className="flex min-h-10 min-w-0 items-center gap-2 py-1 text-caption text-ink hover:bg-subtle hover:text-primary"
              >
                <img
                  src={assetUrl(song.jacketUrl)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-8 shrink-0 rounded-[2px] object-cover"
                />
                {isCardType(song.musicType) && (
                  <img src={getCardTypeIconUrl(song.musicType)} alt="" className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{song.title}</span>
                {song.expertLevel !== null && (
                  <span className="shrink-0 font-mono text-caption text-muted">EX {song.expertLevel}</span>
                )}
              </a>
            ))}
          </div>
        </details>
      )}
    </article>
  );
}

function AttributePill({
  locale,
  musicType,
  compact = false,
}: {
  locale: AppLocale;
  musicType: number;
  compact?: boolean;
}) {
  if (isCardType(musicType)) {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-ink">
        <img src={getCardTypeIconUrl(musicType)} alt="" className="h-4 w-4 shrink-0" />
        {!compact && <span>{t(locale, `cards.attributes.${musicType}`)}</span>}
      </span>
    );
  }
  const label =
    musicType === 99
      ? t(locale, "arenaOverview.attributeAll")
      : t(locale, "arenaOverview.attributeDefault");
  return <span className="text-caption font-medium text-ink">{label}</span>;
}

function MissionBadge({ locale, slot, mission }: { locale: AppLocale; slot: number; mission: number }) {
  const tone =
    mission === 1
      ? "bg-primary-light text-primary-text"
      : mission === 2
        ? "bg-primary-light text-primary-text"
        : mission === 3
          ? "bg-tertiary-light text-tertiary-text"
          : "bg-hover text-muted";
  return (
    <span
      title={t(locale, "arenaOverview.missionSlot", { n: slot })}
      className={`rounded-[2px] px-1.5 py-0.5 font-mono text-caption ${tone}`}
    >
      {t(locale, `arenaOverview.missions.${mission}`)}
    </span>
  );
}

function RewardList({ locale, rewards }: { locale: AppLocale; rewards: ArenaRangeRewardViewModel["reward"][] }) {
  if (rewards.length === 0) return <span className="text-muted">—</span>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {rewards.map((reward, index) => (
        <li key={`${reward.kind}:${reward.id}:${index}`}>
          <RewardChip locale={locale} reward={reward} />
        </li>
      ))}
    </ul>
  );
}

function RangeRewardTable({
  locale,
  rows,
}: {
  locale: AppLocale;
  rows: readonly ArenaRangeRewardViewModel[];
}) {
  const grouped = useMemo(() => {
    const map = new Map<string, { labelKey: { from: number; to: number }; rewards: ArenaRangeRewardViewModel["reward"][] }>();
    for (const row of rows) {
      const key = `${row.rankId}:${row.from}:${row.to}`;
      const existing = map.get(key);
      if (existing) existing.rewards.push(row.reward);
      else map.set(key, { labelKey: { from: row.from || row.rankId, to: row.to }, rewards: [row.reward] });
    }
    return [...map.values()];
  }, [rows]);

  if (grouped.length === 0) {
    return <p className="text-sm text-muted">{t(locale, "arenaOverview.noRewards")}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-caption">
        <thead className="bg-subtle text-caption text-muted">
          <tr>
            <th className="p-2 font-medium">{t(locale, "arenaOverview.columns.range")}</th>
            <th className="p-2 font-medium">{t(locale, "arenaOverview.columns.reward")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {grouped.map((group, idx) => {
            const { from, to } = group.labelKey;
            const rangeText =
              to > from
                ? t(locale, "arenaOverview.rangeSpan", { from, to })
                : t(locale, "arenaOverview.rangeSingle", { from: from || idx + 1 });
            return (
              <tr key={idx} className="hover:bg-paper">
                <td className="p-2 font-mono tabular-nums text-ink">{rangeText}</td>
                <td className="p-2">
                  <RewardList locale={locale} rewards={group.rewards} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
