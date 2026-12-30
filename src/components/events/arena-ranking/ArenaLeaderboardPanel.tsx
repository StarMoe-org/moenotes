"use client";

import RankingList, { RankingLoading } from "@/components/music/RankingList";
import { ArenaNotice } from "@/components/events/arena-ranking/shared";
import type { ArenaLoad } from "@/components/events/arena-ranking/use-arena-load";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { getArenaRankMedalUrl, resolveArenaRankByLp } from "@/lib/arena/assets";
import type { ArenaLeagueViewModel } from "@/lib/arena/data";
import {
  ARENA_TIER_CUTOFF_RANKS,
  arenaTierCutoffs,
  toArenaRankingRows,
  type ArenaLatest,
  type DeckPowerLookup,
} from "@/lib/game-api/arena-ranking";
import type { DeckCardLookup } from "@/lib/game-api/music-ranking";

interface Props {
  locale: AppLocale;
  server: GameServer;
  league: ArenaLeagueViewModel;
  latestLoad: ArenaLoad<ArenaLatest>;
  retry: () => void;
  deckCards: DeckCardLookup;
  deckPower: DeckPowerLookup;
  assetUrl: (url: string | undefined | null) => string;
  finalQuality: string | null;
}

export default function ArenaLeaderboardPanel({ locale, server, league, latestLoad, retry, deckCards, deckPower, assetUrl, finalQuality }: Props) {
  if (latestLoad.state === "loading") return <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />;
  if (latestLoad.state === "error") return <ArenaNotice locale={locale} kind={latestLoad.kind} onRetry={retry} compact />;

  const latest = latestLoad.data.data;
  const rows = toArenaRankingRows(latest, undefined, deckPower).map((row) => {
    const step = resolveArenaRankByLp(league.ranks, row.score);
    if (!step) return row;
    const name = step.name || (step.division > 0
      ? t(locale, "arenaRanking.divisionFallback", { rank: step.rank, division: step.division })
      : t(locale, "arenaRanking.rankFallback", { rank: step.rank }));
    return {
      ...row,
      rankBadge: { name, iconUrl: getArenaRankMedalUrl(step.rank, locale) },
    };
  });
  const boundaries = league.rankingCutoffs.length > 0 ? league.rankingCutoffs : ARENA_TIER_CUTOFF_RANKS;
  const cutoffs = arenaTierCutoffs(latest, boundaries);
  const numbers = new Intl.NumberFormat(locale);

  return (
    <div className="space-y-4">
      <section aria-labelledby="arena-cutoffs-title">
        <h3 id="arena-cutoffs-title" className="mb-2 text-label text-ink">
          {t(locale, "arenaRanking.cutoffs.title")}
        </h3>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-[2px] border border-divider bg-divider sm:grid-cols-3 lg:grid-cols-5">
          {cutoffs.map((cutoff) => (
            <li key={cutoff.rank} className="flex items-baseline justify-between gap-2 bg-paper px-2 py-1.5">
              <span className="text-caption text-muted">
                {t(locale, "arenaRanking.cutoffRank", { rank: numbers.format(cutoff.rank) })}
              </span>
              <span className="font-mono text-label tabular-nums text-ink">
                {cutoff.point !== null ? numbers.format(cutoff.point) : "—"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="arena-leaderboard-title">
        <h3 id="arena-leaderboard-title" className="mb-2 text-label text-ink">
          {t(locale, "arenaRanking.leaderboard.title")}
        </h3>
        {rows.length === 0 ? (
          <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.empty")}</p>
        ) : (
          <RankingList
            locale={locale}
            rows={rows}
            cards={deckCards}
            assetUrl={assetUrl}
            boundaries={boundaries}
            server={server}
            scoreLabelKey="arenaRanking.columns.lp"
          />
        )}
        {finalQuality === "lastSeen" && (
          <p className="mt-4 border-t border-divider px-2 pt-2 text-caption leading-6 text-muted">
            {t(locale, "arenaRanking.lastSeen")}
          </p>
        )}
      </section>
    </div>
  );
}
