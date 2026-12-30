"use client";

import { useCallback } from "react";
import { RankingLoading } from "@/components/music/RankingList";
import { ArenaNotice } from "@/components/events/arena-ranking/shared";
import { useArenaLoad } from "@/components/events/arena-ranking/use-arena-load";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import type { ArenaLeagueViewModel, ArenaSeasonViewModel } from "@/lib/arena/data";
import type { ArenaRankDistribution } from "@/lib/game-api/arena-ranking";
import { groupArenaRankDistribution } from "@/lib/game-api/arena-ranking";
import { fetchArenaRankDistribution } from "@/lib/game-api/client";
import { formatAge } from "@/lib/game-api/server";

interface Props {
  locale: AppLocale;
  server: GameServer;
  season: ArenaSeasonViewModel;
  league: ArenaLeagueViewModel;
  live: boolean;
}

export default function ArenaDistributionPanel({ locale, server, season, league, live }: Props) {
  const request = useCallback(
    (signal: AbortSignal) => fetchArenaRankDistribution(server, season.id, league.bandId, signal),
    [server, season.id, league.bandId],
  );
  const { load, retry } = useArenaLoad<ArenaRankDistribution>(request, live ? 60_000 : null);

  if (load.state === "loading") return <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />;
  if (load.state === "error") return <ArenaNotice locale={locale} kind={load.kind} onRetry={retry} compact />;

  const data = load.data.data;
  const groups = groupArenaRankDistribution(data, league.ranks);
  if (groups.length === 0) {
    return <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.distribution.empty")}</p>;
  }

  const totalPlayers = groups[0]!.totalPlayers;
  const numbers = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption tabular-nums text-muted">
        <span>{t(locale, "arenaRanking.distribution.total", { count: numbers.format(totalPlayers) })}</span>
        {data.fetchedAt > 0 && (
          <span>{t(locale, "music.ranking.updatedAgo", { time: formatAge(data.fetchedAt, load.data.serverTime ?? Date.now(), locale) })}</span>
        )}
      </div>

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {groups.map((group) => (
          <li key={group.rank} className="rounded-[2px] border border-divider p-2">
            <div className="text-caption text-muted">
              {t(locale, "arenaRanking.distribution.rankLabel", { rank: group.rank })}
            </div>
            <div className="truncate text-label text-ink">
              {group.name || t(locale, "arenaRanking.rankFallback", { rank: group.rank })}
            </div>
            <div className="mt-1 font-mono text-subtitle tabular-nums text-ink">{numbers.format(group.count)}</div>
            <div className="text-caption tabular-nums text-muted">{percent.format(group.share)}</div>
            {group.minLp !== null && (
              <div className="text-caption tabular-nums text-muted">
                {t(locale, "arenaRanking.distribution.minLp", { lp: numbers.format(group.minLp) })}
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="space-y-4">
        {groups.map((group) => (
          <section key={group.rank} aria-labelledby={`arena-rank-group-${group.rank}`}>
            <h3 id={`arena-rank-group-${group.rank}`} className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-label text-ink">
              <span>{group.name || t(locale, "arenaRanking.rankFallback", { rank: group.rank })}</span>
              <span className="font-mono text-caption tabular-nums text-muted">
                {numbers.format(group.count)} · {percent.format(group.share)}
              </span>
            </h3>
            <ol className="space-y-2">
              {group.divisions.map((division) => {
                const share = totalPlayers > 0 ? division.count / totalPlayers : 0;
                const width = Math.min(100, Math.max(0, share * 100));
                return (
                  <li key={division.rankId} className="grid gap-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                      <span className="min-w-0 truncate text-caption text-ink">
                        {division.name || t(locale, "arenaRanking.divisionFallback", { rank: division.rank, division: division.division })}
                      </span>
                      <span className="font-mono text-caption tabular-nums text-ink">
                        {numbers.format(division.count)} <span className="text-muted">({percent.format(share)})</span>
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-[1px] bg-track" aria-hidden="true">
                      <div className="h-full bg-primary" style={{ width: `${width}%` }} />
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-caption tabular-nums text-muted">
                      <span>{t(locale, "arenaRanking.distribution.minLp", { lp: numbers.format(division.minLp) })}</span>
                      {division.rankStart !== null && division.rankEnd !== null && (
                        <span>
                          {t(locale, "arenaRanking.distribution.rankRange", {
                            from: numbers.format(division.rankStart),
                            to: numbers.format(division.rankEnd),
                          })}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
