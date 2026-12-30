"use client";

import { useCallback, useEffect, useState } from "react";
import { RankingLoading } from "@/components/music/RankingList";
import { ArenaNotice } from "@/components/events/arena-ranking/shared";
import { useArenaLoad } from "@/components/events/arena-ranking/use-arena-load";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { getArenaRankMedalUrl } from "@/lib/arena/assets";
import type { ArenaLeagueViewModel, ArenaSeasonViewModel } from "@/lib/arena/data";
import type {
  ArenaMajorRankSummary,
  ArenaRankDistribution,
  ArenaRankDistributionSnapshots,
} from "@/lib/game-api/arena-ranking";
import { buildArenaDonutSlices, groupArenaRankDistribution } from "@/lib/game-api/arena-ranking";
import { fetchArenaRankDistribution, fetchArenaRankDistributionSnapshots } from "@/lib/game-api/client";
import { formatAge, formatServerTime } from "@/lib/game-api/server";
import { usePollTick } from "@/lib/game-api/use-poll";

interface Props {
  locale: AppLocale;
  server: GameServer;
  season: ArenaSeasonViewModel;
  league: ArenaLeagueViewModel;
  live: boolean;
  assetUrl: (url: string | undefined | null) => string;
}

// Fixed tier colors from the theme palette, so both light and dark themes keep the same rank meaning.
const RANK_COLORS: Readonly<Record<number, string>> = {
  5: "var(--category3)",
  4: "var(--category5)",
  3: "var(--category2)",
  2: "var(--category4)",
  1: "var(--control)",
};
const FALLBACK_RANK_COLORS = ["var(--primary)", "var(--secondary)", "var(--tertiary)"] as const;

function arenaRankColor(rank: number): string {
  return RANK_COLORS[rank] ?? FALLBACK_RANK_COLORS[Math.abs(rank) % FALLBACK_RANK_COLORS.length]!;
}

export default function ArenaDistributionPanel({ locale, server, season, league, live, assetUrl }: Props) {
  const request = useCallback(
    (signal: AbortSignal) => fetchArenaRankDistribution(server, season.id, league.bandId, signal),
    [server, season.id, league.bandId],
  );
  const { load, retry } = useArenaLoad<ArenaRankDistribution>(request, live ? 60_000 : null);
  const [selectedRank, setSelectedRank] = useState<number | null>(null);
  const [hoveredRank, setHoveredRank] = useState<number | null>(null);
  const [snapshotsData, setSnapshotsData] = useState<ArenaRankDistributionSnapshots | null>(null);
  const [selectedSnapshotAt, setSelectedSnapshotAt] = useState<number | null>(null);
  const snapshotTick = usePollTick(live ? 60_000 : null);

  useEffect(() => {
    const controller = new AbortController();
    fetchArenaRankDistributionSnapshots(server, season.id, league.bandId, undefined, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setSnapshotsData(response.data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [server, season.id, league.bandId, snapshotTick]);

  if (load.state === "loading") return <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />;
  if (load.state === "error") return <ArenaNotice locale={locale} kind={load.kind} onRetry={retry} compact />;

  const data = load.data.data;
  const snapshots = (Array.isArray(snapshotsData?.snapshots) ? snapshotsData.snapshots : [])
    .filter((snapshot) => snapshot && Number.isFinite(snapshot.fetchedAt))
    .sort((a, b) => a.fetchedAt - b.fetchedAt);
  const selectedSnapshot = selectedSnapshotAt !== null
    ? snapshots.find((snapshot) => snapshot.fetchedAt === selectedSnapshotAt) ?? null
    : null;
  const distribution = selectedSnapshot
    ? { divisions: selectedSnapshot.divisions, totalPlayers: selectedSnapshot.totalPlayers }
    : data;
  const groups = groupArenaRankDistribution(distribution, league.ranks);
  if (groups.length === 0) {
    return <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.distribution.empty")}</p>;
  }

  const totalPlayers = groups[0]!.totalPlayers;
  const fetchedAt = selectedSnapshot?.fetchedAt ?? data.fetchedAt;
  const hasSnapshots = snapshots.length > 1;
  const numbers = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 });
  const slices = buildArenaDonutSlices(groups);
  const activeRank = hoveredRank ?? selectedRank;
  const activeGroup = activeRank !== null ? groups.find((group) => group.rank === activeRank) ?? null : null;
  const activeMedalUrl = activeGroup ? getArenaRankMedalUrl(activeGroup.rank, locale) : null;
  const selectedGroup = selectedRank !== null ? groups.find((group) => group.rank === selectedRank) ?? null : null;
  const divisionRows = selectedGroup
    ? selectedGroup.divisions.map((division) => ({ division, color: arenaRankColor(selectedGroup.rank) }))
    : groups.flatMap((group) => group.divisions.map((division) => ({ division, color: arenaRankColor(group.rank) })));
  const chartLabel = t(locale, "arenaRanking.distribution.chartTitle", { count: numbers.format(totalPlayers) });
  const trendTitle = t(locale, "arenaRanking.distribution.trendTitle", { count: numbers.format(snapshots.length) });
  const trendSnapshots = hasSnapshots
    ? snapshots.map((snapshot) => ({
        fetchedAt: snapshot.fetchedAt,
        groups: groupArenaRankDistribution(
          { divisions: snapshot.divisions, totalPlayers: snapshot.totalPlayers },
          league.ranks,
        ),
      }))
    : [];
  const trendRanks = [...new Set(trendSnapshots.flatMap((entry) => entry.groups.map((group) => group.rank)))]
    .sort((a, b) => b - a);

  const groupName = (group: ArenaMajorRankSummary) =>
    group.name || t(locale, "arenaRanking.rankFallback", { rank: group.rank });
  const toggleRank = (rank: number) => setSelectedRank((current) => (current === rank ? null : rank));
  const clearHovered = (rank: number) => setHoveredRank((current) => (current === rank ? null : current));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption tabular-nums text-muted">
        <span>{t(locale, "arenaRanking.distribution.total", { count: numbers.format(totalPlayers) })}</span>
        {fetchedAt > 0 && (
          <span>{t(locale, "music.ranking.updatedAgo", { time: formatAge(fetchedAt, load.data.serverTime ?? Date.now(), locale) })}</span>
        )}
        {hasSnapshots && (
          <label className="flex items-center gap-1.5">
            <span>{t(locale, "arenaRanking.distribution.snapshotLabel")}</span>
            <select
              className="select-field"
              value={selectedSnapshot ? String(selectedSnapshot.fetchedAt) : ""}
              onChange={(event) => setSelectedSnapshotAt(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">{t(locale, "arenaRanking.distribution.snapshotLatest")}</option>
              {[...snapshots.keys()].reverse().map((index) => {
                const snapshot = snapshots[index]!;
                return (
                  <option key={`${snapshot.fetchedAt}:${index}`} value={snapshot.fetchedAt}>
                    {formatServerTime(snapshot.fetchedAt, server, locale)}
                  </option>
                );
              })}
            </select>
          </label>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:items-center">
        <div className="relative mx-auto w-full max-w-[13.5rem]">
          <svg viewBox="0 0 200 200" role="group" aria-label={chartLabel} className="block h-auto w-full">
            <title>{chartLabel}</title>
            <circle cx="100" cy="100" r="72" fill="none" stroke="var(--track)" strokeWidth="32" aria-hidden="true" />
            {slices.map((slice) => {
              if (!slice.path) return null;
              const group = groups.find((entry) => entry.rank === slice.rank);
              if (!group) return null;
              const label = `${groupName(group)} · ${numbers.format(group.count)} · ${percent.format(group.share)}`;
              const active = activeRank === slice.rank;
              return (
                <path
                  key={slice.rank}
                  d={slice.path}
                  fill={arenaRankColor(slice.rank)}
                  stroke="var(--paper)"
                  strokeWidth="1"
                  className="cursor-pointer"
                  style={{ opacity: activeRank === null || active ? 1 : 0.35 }}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  aria-pressed={selectedRank === slice.rank}
                  onMouseEnter={() => setHoveredRank(slice.rank)}
                  onMouseLeave={() => clearHovered(slice.rank)}
                  onFocus={() => setHoveredRank(slice.rank)}
                  onBlur={() => clearHovered(slice.rank)}
                  onClick={() => toggleRank(slice.rank)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggleRank(slice.rank);
                    }
                  }}
                >
                  <title>{label}</title>
                </path>
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="flex w-[58%] flex-col items-center text-center">
              {activeGroup ? (
                <>
                  {activeMedalUrl && (
                    <img src={assetUrl(activeMedalUrl)} alt="" className="mb-0.5 h-8 w-8 object-contain" loading="lazy" />
                  )}
                  <span className="w-full truncate text-caption text-muted">{groupName(activeGroup)}</span>
                  <span className="font-mono text-subtitle tabular-nums text-ink">{numbers.format(activeGroup.count)}</span>
                  <span className="font-mono text-caption tabular-nums text-muted">{percent.format(activeGroup.share)}</span>
                </>
              ) : (
                <>
                  <span className="font-mono text-subtitle tabular-nums text-ink">{numbers.format(totalPlayers)}</span>
                  <span className="text-caption text-muted">{t(locale, "arenaRanking.distribution.centerTotal")}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-label text-ink">{t(locale, "arenaRanking.distribution.legendTitle")}</h3>
            <button
              type="button"
              aria-pressed={selectedRank === null}
              onClick={() => setSelectedRank(null)}
              className="filter-option"
            >
              {t(locale, "arenaRanking.distribution.allRanks")}
            </button>
          </div>
          <ul className="divide-y divide-divider border-y border-divider">
            {groups.map((group) => {
              const selected = selectedRank === group.rank;
              const medalUrl = getArenaRankMedalUrl(group.rank, locale);
              return (
                <li key={group.rank}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleRank(group.rank)}
                    onMouseEnter={() => setHoveredRank(group.rank)}
                    onMouseLeave={() => clearHovered(group.rank)}
                    onFocus={() => setHoveredRank(group.rank)}
                    onBlur={() => clearHovered(group.rank)}
                    className={`flex w-full items-center gap-2.5 px-2 py-1.5 text-left text-caption focus-visible:outline-offset-[-2px] ${
                      selected ? "bg-primary-light text-primary-text" : "hover:bg-subtle"
                    }`}
                  >
                    {medalUrl ? (
                      <img src={assetUrl(medalUrl)} alt="" className="h-6 w-6 shrink-0 object-contain" loading="lazy" />
                    ) : (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-[1px]" style={{ backgroundColor: arenaRankColor(group.rank) }} aria-hidden="true" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-label ${selected ? "text-primary-text" : "text-ink"}`}>
                        {groupName(group)}
                      </span>
                      <span className={`block tabular-nums ${selected ? "text-primary-text" : "text-muted"}`}>
                        {t(locale, "arenaRanking.distribution.rankLabel", { rank: group.rank })}
                        {group.minLp !== null && ` · ${t(locale, "arenaRanking.distribution.minLp", { lp: numbers.format(group.minLp) })}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`block font-mono text-label tabular-nums ${selected ? "text-primary-text" : "text-ink"}`}>
                        {numbers.format(group.count)}
                      </span>
                      <span className={`block font-mono tabular-nums ${selected ? "text-primary-text" : "text-muted"}`}>
                        {percent.format(group.share)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="flex h-2.5 overflow-hidden rounded-[2px] bg-track" aria-hidden="true">
        {groups.map((group) => (
          group.count > 0 ? (
            <div
              key={group.rank}
              style={{ width: `${Math.min(100, Math.max(0, group.share * 100))}%`, backgroundColor: arenaRankColor(group.rank) }}
            />
          ) : null
        ))}
      </div>

      <section aria-labelledby="arena-division-table-title">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="arena-division-table-title" className="text-label text-ink">
            {selectedGroup ? groupName(selectedGroup) : t(locale, "arenaRanking.distribution.allDivisions")}
          </h3>
          {selectedGroup && (
            <span className="font-mono text-caption tabular-nums text-muted">
              {numbers.format(selectedGroup.count)} · {percent.format(selectedGroup.share)}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] border-collapse text-left text-caption">
            <thead className="bg-subtle text-caption text-muted">
              <tr>
                <th className="p-2 font-medium">{t(locale, "arenaRanking.distribution.columns.division")}</th>
                <th className="p-2 text-right font-medium">{t(locale, "arenaRanking.distribution.columns.lpRange")}</th>
                <th className="p-2 text-right font-medium">{t(locale, "arenaRanking.distribution.columns.range")}</th>
                <th className="p-2 text-right font-medium">{t(locale, "arenaRanking.distribution.columns.players")}</th>
                <th className="p-2 text-right font-medium">{t(locale, "arenaRanking.distribution.columns.share")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {divisionRows.map(({ division, color }) => {
                const share = totalPlayers > 0 ? division.count / totalPlayers : 0;
                const medalUrl = getArenaRankMedalUrl(division.rank, locale);
                const lpRange = division.maxLp !== null
                  ? t(locale, "arenaRanking.distribution.lpRange", {
                    from: numbers.format(division.minLp),
                    to: numbers.format(division.maxLp),
                  })
                  : t(locale, "arenaRanking.distribution.lpRangeOpen", { from: numbers.format(division.minLp) });
                return (
                  <tr key={division.rankId} className="hover:bg-paper">
                    <td className="p-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {medalUrl ? (
                          <img src={assetUrl(medalUrl)} alt="" className="h-5 w-5 shrink-0 object-contain" loading="lazy" />
                        ) : (
                          <span className="h-2.5 w-2.5 shrink-0 rounded-[1px]" style={{ backgroundColor: color }} aria-hidden="true" />
                        )}
                        <span className="truncate text-ink">
                          {division.name || t(locale, "arenaRanking.divisionFallback", { rank: division.rank, division: division.division })}
                        </span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap p-2 text-right font-mono tabular-nums text-ink">{lpRange}</td>
                    <td className="p-2 text-right font-mono tabular-nums text-muted">
                      {division.rankStart !== null && division.rankEnd !== null
                        ? t(locale, "arenaRanking.distribution.rankRange", {
                          from: numbers.format(division.rankStart),
                          to: numbers.format(division.rankEnd),
                        })
                        : "—"}
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums text-ink">{numbers.format(division.count)}</td>
                    <td className="p-2 text-right font-mono tabular-nums text-muted">{percent.format(share)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {hasSnapshots && trendRanks.length > 0 && (
        <section aria-labelledby="arena-rank-trend-title">
          <h3 id="arena-rank-trend-title" className="mb-2 text-label text-ink">{trendTitle}</h3>
          <ArenaRankTrendChart
            locale={locale}
            title={trendTitle}
            snapshots={trendSnapshots}
            ranks={trendRanks}
            numbers={numbers}
          />
        </section>
      )}
    </div>
  );
}

interface ArenaRankTrendChartProps {
  locale: AppLocale;
  title: string;
  snapshots: readonly { fetchedAt: number; groups: ArenaMajorRankSummary[] }[];
  ranks: readonly number[];
  numbers: Intl.NumberFormat;
}

function niceAxisMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return step * base;
}

function ArenaRankTrendChart({ locale, title, snapshots, ranks, numbers }: ArenaRankTrendChartProps) {
  const width = 520;
  const height = 176;
  const padLeft = 46;
  const padRight = 12;
  const padTop = 12;
  const padBottom = 26;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const names = new Map<number, string>();
  for (const entry of snapshots) {
    for (const group of entry.groups) {
      if (!names.has(group.rank) && group.name) names.set(group.rank, group.name);
    }
  }
  const series = ranks.map((rank) => ({
    rank,
    color: arenaRankColor(rank),
    values: snapshots.map((entry) => entry.groups.find((group) => group.rank === rank)?.count ?? 0),
  }));
  const maxCount = Math.max(1, ...series.flatMap((entry) => entry.values));
  const axisMax = niceAxisMax(maxCount);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => axisMax * fraction);
  const x = (index: number) =>
    padLeft + (snapshots.length <= 1 ? plotWidth / 2 : (index / (snapshots.length - 1)) * plotWidth);
  const y = (count: number) => padTop + plotHeight * (1 - count / axisMax);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const axisFormat = new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const labelIndices = snapshots.length <= 4
    ? snapshots.map((_, index) => index)
    : [...new Set([0, Math.floor((snapshots.length - 1) / 2), snapshots.length - 1])];
  const rankName = (rank: number) => names.get(rank) || t(locale, "arenaRanking.rankFallback", { rank });

  return (
    <div className="max-w-3xl">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} className="block h-auto w-full">
        <title>{title}</title>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--divider)"
              strokeWidth="1"
            />
            <text
              x={padLeft - 6}
              y={y(tick)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize="10"
              fill="var(--muted)"
            >
              {compact.format(tick)}
            </text>
          </g>
        ))}
        {labelIndices.map((index) => {
          const snapshot = snapshots[index]!;
          const anchor = index === 0 ? "start" : index === snapshots.length - 1 ? "end" : "middle";
          return (
            <text
              key={index}
              x={x(index)}
              y={height - 6}
              textAnchor={anchor}
              fontSize="10"
              fill="var(--muted)"
            >
              {axisFormat.format(snapshot.fetchedAt)}
            </text>
          );
        })}
        {series.map((entry) => (
          <g key={entry.rank}>
            <polyline
              points={entry.values.map((value, index) => `${x(index).toFixed(2)},${y(value).toFixed(2)}`).join(" ")}
              fill="none"
              stroke={entry.color}
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {entry.values.map((value, index) => (
              <circle
                key={index}
                cx={x(index)}
                cy={y(value)}
                r="2.5"
                fill={entry.color}
                stroke="var(--paper)"
                strokeWidth="1"
              >
                <title>
                  {`${rankName(entry.rank)} · ${axisFormat.format(snapshots[index]!.fetchedAt)} · ${numbers.format(value)}`}
                </title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted">
        {ranks.map((rank) => (
          <li key={rank} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[1px]" style={{ backgroundColor: arenaRankColor(rank) }} aria-hidden="true" />
            <span>{rankName(rank)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
