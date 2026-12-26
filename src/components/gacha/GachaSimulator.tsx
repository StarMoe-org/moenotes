"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import GachaPrizeTile from "@/components/gacha/GachaPrizeTile";
import { DrawCurrencyIcon, drawOptionName } from "@/components/gacha/GachaDrawOptions";
import { drawOptionCost, drawOptionPlan, type GachaDetailViewModel, type GachaDrawEntry, type GachaDrawOption, type GachaDrawPlan } from "@/lib/gacha/data";
import { drawGacha } from "@/lib/gacha/simulate";
import { getRoutePathById } from "@/lib/route/registry";

interface Props {
  locale: AppLocale;
  gacha: GachaDetailViewModel;
}

interface Tally {
  total: number;
  byRarity: Record<number, number>;
  pickups: number;
  purchases: Record<number, number>;
  spent: Record<number, number>;
}

const emptyTally: Tally = { total: 0, byRarity: {}, pickups: 0, purchases: {}, spent: {} };
const TOP_RARITY = 4;

export default function GachaSimulator({ locale, gacha }: Props) {
  const [results, setResults] = useState<GachaDrawEntry[]>([]);
  const [tally, setTally] = useState<Tally>(emptyTally);
  const members = useMemo(() => new Map(gacha.memberCards.map((card) => [card.id, card])), [gacha]);
  const supports = useMemo(() => new Map(gacha.supportCards.map((card) => [card.id, card])), [gacha]);
  const items = useMemo(() => new Map(gacha.items.map((item) => [item.id, item])), [gacha]);

  if (gacha.draws.length === 0) return null;

  const run = (plan: GachaDrawPlan, option?: GachaDrawOption) => {
    const drawn = drawGacha(gacha.draws, plan);
    setResults(drawn);
    setTally((current) => {
      const byRarity = { ...current.byRarity };
      for (const entry of drawn) if (entry.kind !== "item") byRarity[entry.rarity] = (byRarity[entry.rarity] ?? 0) + 1;
      const purchases = { ...current.purchases };
      const spent = { ...current.spent };
      if (option) {
        const purchase = (purchases[option.slot] ?? 0) + 1;
        purchases[option.slot] = purchase;
        const cost = drawOptionCost(option, purchase);
        if (cost > 0) spent[option.currency?.id ?? 0] = (spent[option.currency?.id ?? 0] ?? 0) + cost;
      }
      return { total: current.total + drawn.length, byRarity, pickups: current.pickups + drawn.filter((entry) => entry.pickup).length, purchases, spent };
    });
  };
  const options = gacha.drawOptions.filter((option) => option.drawCount > 0);
  const currencies = new Map(options.flatMap((option) => (option.currency ? [[option.currency.id, option] as const] : [])));
  const reset = () => {
    setResults([]);
    setTally(emptyTally);
  };

  const rarities = Object.keys(tally.byRarity).map(Number).sort((a, b) => b - a);
  const ten = gacha.drawPlans.ten;

  return (
    <div className="paper overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4">
        <h3 className="text-subtitle text-ink">{t(locale, "gacha.simulator.title")}</h3>
        <div className="flex flex-wrap items-center gap-2">
          {options.length > 0 ? options.map((option) => (
            <button
              key={option.slot}
              type="button"
              onClick={() => run(drawOptionPlan(option), option)}
              className={`button ${option.drawCount >= 10 ? "button-primary" : "button-secondary"}`}
            >
              <DrawCurrencyIcon locale={locale} option={option} />
              {drawOptionName(locale, option)}
            </button>
          )) : (
            <>
              <button type="button" onClick={() => run(gacha.drawPlans.single)} className="button button-secondary">
                {t(locale, "gacha.simulator.single")}
              </button>
              <button type="button" onClick={() => run(ten)} className="button button-primary">
                {t(locale, "gacha.simulator.ten")}
              </button>
            </>
          )}
          <a href={`${localizePath(getRoutePathById("gacha-simulator"), locale)}?gacha=${gacha.id}`} className="button button-flat button-small">
            {t(locale, "gacha.simulator.openTool")}
          </a>
          {tally.total > 0 && (
            <button type="button" onClick={reset} className="button button-flat button-small">
              {t(locale, "gacha.simulator.reset")}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2 p-2 empty:hidden sm:px-4">
        {tally.total > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-caption" aria-live="polite">
            <span className="text-ink">{t(locale, "gacha.simulator.draws", { count: tally.total })}</span>
            {rarities.map((rarity) => (
              <span key={rarity} className={rarity >= TOP_RARITY ? "text-primary" : "text-muted"}>
                {t(locale, `cards.rarities.${rarity}`)} {tally.byRarity[rarity]}
                <span className="ml-1 font-mono font-medium opacity-70">{((tally.byRarity[rarity]! / tally.total) * 100).toFixed(1)}%</span>
              </span>
            ))}
            {tally.pickups > 0 && <span className="text-primary">{t(locale, "gacha.simulator.pickups", { count: tally.pickups })}</span>}
            {Object.entries(tally.spent).map(([currencyId, amount]) => {
              const option = currencies.get(Number(currencyId));
              return (
                <span key={currencyId} className="inline-flex items-center gap-1 text-ink" title={option?.currency?.name || undefined}>
                  {t(locale, "gacha.simulator.spent")}
                  {option && <DrawCurrencyIcon locale={locale} option={option} className="h-3.5 w-3.5" />}
                  <span className="font-mono tabular-nums">{amount.toLocaleString(locale)}</span>
                </span>
              );
            })}
          </div>
        )}

        {results.length > 0 && (
          <ol className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {results.map((entry, index) => {
              const member = entry.kind === "member" ? members.get(entry.id) : undefined;
              const card = member ? { ...member, name: member.characterName } : entry.kind === "support" ? supports.get(entry.id) : undefined;
              return (
                <li key={`${entry.kind}-${entry.id}-${index}`} className="min-w-0">
                  <GachaPrizeTile locale={locale} prize={entry} card={card && { ...card, characterId: member?.characterId ?? 0 }} item={entry.kind === "item" ? items.get(entry.id) : undefined} />
                </li>
              );
            })}
          </ol>
        )}

        {ten.guaranteeCount > 0 && (
          <p className="text-caption text-muted">{t(locale, "gacha.simulator.guarantee", { count: ten.guaranteeCount, rarity: t(locale, `cards.rarities.${ten.guaranteeRarity}`) })}</p>
        )}
      </div>
    </div>
  );
}
