"use client";

import RankingList, { RankingLoading } from "@/components/music/RankingList";
import RewardChip from "@/components/shared/RewardChip";
import { ArenaNotice } from "@/components/events/arena-ranking/shared";
import type { ArenaLoad } from "@/components/events/arena-ranking/use-arena-load";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import type { ArenaLeagueViewModel } from "@/lib/arena/data";
import {
  ARENA_TIER_CUTOFF_RANKS,
  arenaTierCutoffs,
  toArenaRankingRows,
  type ArenaLatest,
} from "@/lib/game-api/arena-ranking";
import type { DeckCardLookup } from "@/lib/game-api/music-ranking";

interface Props {
  locale: AppLocale;
  server: GameServer;
  league: ArenaLeagueViewModel;
  latestLoad: ArenaLoad<ArenaLatest>;
  retry: () => void;
  deckCards: DeckCardLookup;
  assetUrl: (url: string | undefined | null) => string;
  finalQuality: string | null;
}

export default function ArenaLeaderboardPanel({ locale, server, league, latestLoad, retry, deckCards, assetUrl, finalQuality }: Props) {
  if (latestLoad.state === "loading") return <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />;
  if (latestLoad.state === "error") return <ArenaNotice locale={locale} kind={latestLoad.kind} onRetry={retry} compact />;

  const latest = latestLoad.data.data;
  const rows = toArenaRankingRows(latest);
  const boundaries = league.rankingCutoffs.length > 0 ? league.rankingCutoffs : ARENA_TIER_CUTOFF_RANKS;
  const cutoffs = arenaTierCutoffs(latest, boundaries);
  const numbers = new Intl.NumberFormat(locale);

  const rewardsByRank = new Map<number, ArenaLeagueViewModel["rankingRewards"][number]["rewards"]>();
  for (const band of league.rankingRewards) {
    const list = rewardsByRank.get(band.rankEnd) ?? [];
    list.push(...band.rewards);
    rewardsByRank.set(band.rankEnd, list);
  }

  return (
    <div className="space-y-4">
      <section aria-labelledby="arena-cutoffs-title">
        <h3 id="arena-cutoffs-title" className="mb-2 text-label text-ink">
          {t(locale, "arenaRanking.cutoffs.title")}
        </h3>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-[2px] border border-divider bg-divider sm:grid-cols-3 lg:grid-cols-5">
          {cutoffs.map((cutoff) => {
            const rewards = rewardsByRank.get(cutoff.rank) ?? [];
            return (
              <li key={cutoff.rank} className="flex flex-col gap-1.5 bg-paper p-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-caption text-muted">
                    {t(locale, "arenaRanking.cutoffRank", { rank: numbers.format(cutoff.rank) })}
                  </span>
                  <span className="font-mono text-label tabular-nums text-ink">
                    {cutoff.point !== null ? numbers.format(cutoff.point) : "—"}
                  </span>
                </div>
                {rewards.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {rewards.map((reward, index) => (
                      <RewardChip key={`${reward.kind}:${reward.id}:${index}`} locale={locale} reward={reward} variant="icon" />
                    ))}
                  </div>
                )}
              </li>
            );
          })}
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
