"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import RewardChip from "@/components/shared/RewardChip";
import ServerScope from "@/components/shared/ServerScope";
import { t } from "@/i18n";
import { moveReleaseUrls } from "@/lib/assets/release";
import { replaceQueryParam } from "@/lib/route/url-state";
import { entityServer, valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useAssetUrl, useContentServer } from "@/lib/servers/use-content-server";
import { formatTgwBonusValue, parseTgwRankParam, type TgwBonusViewModel, type TgwCardViewModel, type TgwRankViewModel } from "@/lib/vip/data";

interface Props {
  locale: AppLocale;
  card: ServerFacetedValue<TgwCardViewModel> | null;
  servers: GameServer[];
}

const panelHeader = "flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4";
const panelTitle = "text-subtitle text-ink";

export default function TgwCardView({ locale, card: faceted, servers }: Props) {
  const server = useContentServer(locale, servers);
  const card = useMemo(() => faceted && moveReleaseUrls(valueForServer(faceted, server), entityServer(faceted, server)), [faceted, server]);
  const [highlight, setHighlight] = useState<number | null>(null);

  useEffect(() => {
    const rank = parseTgwRankParam(window.location.search);
    if (rank === null) return;
    setHighlight(rank);
    const handle = window.requestAnimationFrame(() => document.getElementById(`tgw-rank-${rank}`)?.scrollIntoView({ block: "center" }));
    return () => window.cancelAnimationFrame(handle);
  }, []);

  const select = (rank: number) => {
    setHighlight(rank);
    replaceQueryParam("rank", String(rank));
  };

  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={faceted?.servers ?? []}>
      {!card ? (
        <p className="paper p-4 text-center text-sm text-muted">{t(locale, "tgwCard.empty")}</p>
      ) : (
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
          <section className="paper min-w-0 overflow-hidden">
            <div className={panelHeader}>
              <h2 className={panelTitle}>{t(locale, "tgwCard.ranks")}</h2>
              <span className="text-caption text-muted">{t(locale, "tgwCard.rankCount", { count: card.ranks.length })}</span>
            </div>
            <ol className="divide-y divide-divider">
              {card.ranks.map((rank) => (
                <RankRow key={rank.rank} locale={locale} card={card} rank={rank} highlighted={highlight === rank.rank} onSelect={select} />
              ))}
            </ol>
          </section>

          <aside className="min-w-0 xl:sticky xl:top-24">
            {card.dailyPoints.length > 0 && (
              <div className="paper overflow-hidden">
                <div className={panelHeader}><h2 className={panelTitle}>{t(locale, "tgwCard.dailyPoints")}</h2></div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-divider text-caption text-muted">
                      <th scope="col" className="p-2 sm:px-4 text-left font-medium">{t(locale, "tgwCard.consecutiveDays")}</th>
                      <th scope="col" className="p-2 sm:px-4 text-right font-medium">{card.pointName || t(locale, "tgwCard.points")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {card.dailyPoints.map((row, index) => (
                      <tr key={row.consecutiveDays}>
                        <td className="p-2 sm:px-4 font-medium text-ink">
                          {index === card.dailyPoints.length - 1 ? t(locale, "tgwCard.daysOrMore", { count: row.consecutiveDays }) : t(locale, "tgwCard.days", { count: row.consecutiveDays })}
                        </td>
                        <td className="p-2 sm:px-4 text-right font-mono font-medium tabular-nums text-primary">+{row.point.toLocaleString(locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </aside>
        </div>
      )}
    </ServerScope>
  );
}

function CardFace({ rank, alt }: { rank: TgwRankViewModel; alt: string }) {
  const src = useAssetUrl()(rank.imageUrl);
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative grid aspect-[63/91] w-14 shrink-0 place-items-center overflow-hidden rounded-[2px] border border-divider bg-track sm:w-16">
      {src && !failed
        ? <img src={src} alt={alt} loading="lazy" className="h-full w-full object-contain" onError={() => setFailed(true)} />
        : <span className="font-mono text-subtitle text-muted">{rank.rank}</span>}
    </span>
  );
}

function bonusValue(locale: AppLocale, bonus: TgwBonusViewModel): string {
  return formatTgwBonusValue(bonus, locale, {
    hours: t(locale, "tgwCard.units.hours"),
    minutes: t(locale, "tgwCard.units.minutes"),
    percentUp: (value) => t(locale, "tgwCard.percentUp", { value }),
    percentDown: (value) => t(locale, "tgwCard.percentDown", { value }),
  });
}

function RankRow({ locale, card, rank, highlighted, onSelect }: { locale: AppLocale; card: TgwCardViewModel; rank: TgwRankViewModel; highlighted: boolean; onSelect: (rank: number) => void }) {
  const title = t(locale, "tgwCard.rankTitle", { rank: rank.rank });
  return (
    <li
      id={`tgw-rank-${rank.rank}`}
      className={`grid scroll-mt-28 gap-2 p-2 sm:grid-cols-2 sm:px-4 lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-4 ${highlighted ? "bg-primary-light ring-2 ring-inset ring-primary" : ""}`}
      aria-current={highlighted ? "true" : undefined}
    >
      <button type="button" onClick={() => onSelect(rank.rank)} className="interactive flex min-w-0 items-center gap-2 rounded-[2px] text-left" aria-label={title}>
        <CardFace rank={rank} alt={title} />
        <span className="min-w-0">
          <span className="block font-mono text-subtitle text-ink">{card.rankLabel || t(locale, "tgwCard.rank")} {rank.rank}</span>
          <span className="block text-caption text-muted">{t(locale, `tgwCard.colors.${rank.color}`)}</span>
          <span className="mt-1 block font-mono text-caption tabular-nums text-primary">{t(locale, "tgwCard.pointValue", { count: rank.point.toLocaleString(locale) })}</span>
        </span>
      </button>
      <Column label={t(locale, "tgwCard.dailyRewards")}>
        {rank.dailyRewards.length ? rank.dailyRewards.map((reward, index) => <RewardChip key={`${reward.kind}:${reward.id}:${index}`} reward={reward} locale={locale} />) : <Dash />}
      </Column>
      <Column label={t(locale, "tgwCard.rankUpRewards")}>
        {rank.rankUpRewards.length ? rank.rankUpRewards.map((reward, index) => <RewardChip key={`${reward.kind}:${reward.id}:${index}`} reward={reward} locale={locale} />) : <Dash />}
      </Column>
      <Column label={t(locale, "tgwCard.benefits")}>
        {rank.bonuses.length ? (
          <ul className="space-y-1.5">
            {rank.bonuses.map((bonus) => {
              const value = bonusValue(locale, bonus);
              return (
                <li key={bonus.type} className="flex items-baseline justify-between gap-3 text-caption">
                  <span className="min-w-0 font-medium text-ink">{bonus.name || t(locale, "tgwCard.bonusFallback", { type: bonus.type })}</span>
                  <span className="shrink-0 font-mono font-medium tabular-nums text-primary">{value || t(locale, "tgwCard.unlocked")}</span>
                </li>
              );
            })}
          </ul>
        ) : <Dash />}
      </Column>
    </li>
  );
}

function Column({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-caption text-muted">{label}</span>
      {children}
    </div>
  );
}

function Dash() {
  return <span className="text-caption text-muted">—</span>;
}
