"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import ListCardBadge from "@/components/shared/ListCardBadge";
import MemberCardArtwork from "@/components/shared/MemberCardArtwork";
import { DrawCurrencyIcon, drawOptionName } from "@/components/gacha/GachaDrawOptions";
import { drawOptionCost, drawOptionPlan, type GachaDetailViewModel, type GachaDrawEntry, type GachaDrawOption, type GachaDrawPlan } from "@/lib/gacha/data";
import { drawGacha } from "@/lib/gacha/simulate";
import { formatCompactCount } from "@/lib/format/compact-count";
import { getItemIconUrl } from "@/lib/items/assets";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { getSupportCardThumbnailUrl, getSupportRarityIconUrl, type SupportCardRarity } from "@/lib/support-cards/assets";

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
  const pickupBadge = t(locale, "gacha.pickup");
  const assetUrl = useAssetUrl();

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
              const card = entry.kind === "member" ? members.get(entry.id) : undefined;
              const support = entry.kind === "support" ? supports.get(entry.id) : undefined;
              const item = entry.kind === "item" ? items.get(entry.id) : undefined;
              const label = card ? `${card.characterName} · ${card.title}` : support ? `${support.name} · ${support.title}` : item ? `${item.name} ${t(locale, "gacha.itemAmount", { count: entry.amount.toLocaleString(locale) })}` : "";
              const top = entry.kind !== "item" && entry.rarity >= TOP_RARITY;
              const supportIcon = support ? getSupportRarityIconUrl(support.rarity as SupportCardRarity) : "";
              return (
                <li
                  key={`${entry.kind}-${entry.id}-${index}`}
                  title={label}
                  className={`relative min-w-0 overflow-hidden rounded-[2px] border bg-track ${top ? "border-primary ring-1 ring-primary" : "border-divider"}`}
                >
                  <span className="sr-only">{label}</span>
                  {card ? (
                    <MemberCardArtwork assetId={card.assetId} characterId={card.characterId} rarity={card.rarity} cardType={card.cardType} alt="" attributeLabel={t(locale, `cards.attributes.${card.cardType}`)} fallbackLabel={card.characterName} />
                  ) : support ? (
                    <div className="relative aspect-[3/4]">
                      <img className="h-full w-full object-cover" src={assetUrl(getSupportCardThumbnailUrl(support.assetId))} alt="" loading="lazy" />
                      <span className="absolute inset-x-0 bottom-0 flex justify-center bg-black/65 py-1">
                        {supportIcon ? <img className="h-4 w-auto" src={supportIcon} alt="" /> : <span className="text-caption text-white">{t(locale, `cards.rarities.${support.rarity}`)}</span>}
                      </span>
                    </div>
                  ) : (
                    <div className="grid aspect-[3/4] place-items-center p-2">
                      <img className="max-h-[60%] w-auto object-contain" src={item ? assetUrl(getItemIconUrl(item.imagePath, locale)) : ""} alt="" loading="lazy" />
                      <span className="font-mono text-caption text-primary">{t(locale, "gacha.itemAmount", { count: formatCompactCount(entry.amount) })}</span>
                    </div>
                  )}
                  {entry.pickup && entry.kind !== "item" && <ListCardBadge label={pickupBadge} position="right-1 top-1" />}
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
