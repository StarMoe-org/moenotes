"use client";

import { useMemo, useState } from "react";
import RewardChip from "@/components/shared/RewardChip";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { getArenaRankMedalUrl } from "@/lib/arena/assets";
import type {
  ArenaLeagueViewModel,
  ArenaRangeRewardViewModel,
  ArenaSeasonViewModel,
} from "@/lib/arena/data";
import type { RewardViewModel } from "@/lib/rewards/resources";

interface Props {
  locale: AppLocale;
  season: ArenaSeasonViewModel;
  league: ArenaLeagueViewModel;
  assetUrl: (url: string | undefined | null) => string;
}

const REWARD_TABS = ["ranking", "ranks", "season"] as const;
type RewardTab = (typeof REWARD_TABS)[number];

export default function ArenaRewardsPanel({ locale, season, league, assetUrl }: Props) {
  const [tab, setTab] = useState<RewardTab>("ranking");
  const numbers = new Intl.NumberFormat(locale);

  return (
    <div className="space-y-4">
      <div className="tabs" role="tablist" aria-label={t(locale, "arenaRanking.rewards.tabsLabel")}>
        {REWARD_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className="tab"
          >
            {t(locale, `arenaRanking.rewards.tabs.${key}`)}
          </button>
        ))}
      </div>

      {tab === "ranking" && (
        <section aria-labelledby="arena-rewards-ranking-title">
          <h3 id="arena-rewards-ranking-title" className="mb-2 text-label text-ink">
            {t(locale, "arenaRanking.rewards.tabs.ranking")}
          </h3>
          {league.rankingRewards.length === 0 ? (
            <EmptyRewards locale={locale} messageKey="arenaRanking.rewards.noRankingRewards" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-caption">
                <thead className="bg-subtle text-caption text-muted">
                  <tr>
                    <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.range")}</th>
                    <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.reward")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {league.rankingRewards.map((band) => (
                    <tr key={`${band.rankStart}:${band.rankEnd}`} className="hover:bg-paper">
                      <td className="whitespace-nowrap p-2 font-mono tabular-nums text-ink">
                        {band.rankStart === band.rankEnd
                          ? t(locale, "arenaRanking.rewards.rangeSingle", { from: numbers.format(band.rankStart) })
                          : t(locale, "arenaRanking.rewards.rangeSpan", {
                            from: numbers.format(band.rankStart),
                            to: numbers.format(band.rankEnd),
                          })}
                      </td>
                      <td className="p-2">
                        <RewardList locale={locale} rewards={band.rewards} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "ranks" && (
        <section aria-labelledby="arena-rewards-ranks-title">
          <h3 id="arena-rewards-ranks-title" className="mb-2 text-label text-ink">
            {t(locale, "arenaRanking.rewards.tabs.ranks")}
          </h3>
          {league.ranks.length === 0 ? (
            <EmptyRewards locale={locale} messageKey="arenaRanking.rewards.noRankRewards" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-caption">
                <thead className="bg-subtle text-caption text-muted">
                  <tr>
                    <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.rank")}</th>
                    <th className="p-2 text-right font-medium">{t(locale, "arenaRanking.rewards.columns.lp")}</th>
                    <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.promotion")}</th>
                    <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.daily")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {league.ranks.map((step) => {
                    const medalUrl = getArenaRankMedalUrl(step.rank, locale);
                    return (
                      <tr key={step.id} className="hover:bg-paper">
                        <td className="p-2 font-medium text-ink">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {medalUrl && (
                              <img src={assetUrl(medalUrl)} alt="" className="h-6 w-6 shrink-0 object-contain" loading="lazy" />
                            )}
                            <span className="truncate">
                              {step.name || (step.division > 0
                                ? t(locale, "arenaRanking.divisionFallback", { rank: step.rank, division: step.division })
                                : t(locale, "arenaRanking.rankFallback", { rank: step.rank }))}
                            </span>
                          </span>
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums text-ink">
                          {numbers.format(step.lp)}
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
        </section>
      )}

      {tab === "season" && (
        <div className="space-y-4">
          <section aria-labelledby="arena-rewards-season-title">
            <h3 id="arena-rewards-season-title" className="mb-2 text-label text-ink">
              {t(locale, "arenaRanking.rewards.seasonHeading")}
            </h3>
            <RangeRewardTable locale={locale} rows={season.seasonRewards} />
          </section>
          <section aria-labelledby="arena-rewards-daily-title">
            <h3 id="arena-rewards-daily-title" className="mb-2 text-label text-ink">
              {t(locale, "arenaRanking.rewards.dailyHeading")}
            </h3>
            <RangeRewardTable locale={locale} rows={season.dailyRewards} />
          </section>
        </div>
      )}
    </div>
  );
}

function EmptyRewards({ locale, messageKey }: { locale: AppLocale; messageKey: string }) {
  return <p className="px-2 py-4 text-center text-label text-muted">{t(locale, messageKey)}</p>;
}

function RewardList({ locale, rewards }: { locale: AppLocale; rewards: RewardViewModel[] }) {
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

function RangeRewardTable({ locale, rows }: { locale: AppLocale; rows: readonly ArenaRangeRewardViewModel[] }) {
  const grouped = useMemo(() => {
    const map = new Map<string, { from: number; to: number; rewards: RewardViewModel[] }>();
    for (const row of rows) {
      const key = `${row.rankId}:${row.from}:${row.to}`;
      const existing = map.get(key);
      if (existing) existing.rewards.push(row.reward);
      else map.set(key, { from: row.from, to: row.to, rewards: [row.reward] });
    }
    return [...map.values()];
  }, [rows]);

  if (grouped.length === 0) {
    return <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.rewards.noRewards")}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-caption">
        <thead className="bg-subtle text-caption text-muted">
          <tr>
            <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.range")}</th>
            <th className="p-2 font-medium">{t(locale, "arenaRanking.rewards.columns.reward")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {grouped.map((group, idx) => {
            const { from, to } = group;
            const rangeText = to > from
              ? t(locale, "arenaRanking.rewards.rangeSpan", { from, to })
              : t(locale, "arenaRanking.rewards.rangeSingle", { from: from || idx + 1 });
            return (
              <tr key={idx} className="hover:bg-paper">
                <td className="whitespace-nowrap p-2 font-mono tabular-nums text-ink">{rangeText}</td>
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
