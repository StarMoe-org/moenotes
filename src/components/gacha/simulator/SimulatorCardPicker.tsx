"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import GachaPrizeTile from "@/components/gacha/GachaPrizeTile";
import { SearchField } from "@/components/gacha/simulator/GachaPickerDialog";
import { BandFilter, FilterButton } from "@/components/shared/BaseFilters";
import { Icon } from "@/components/shared/icons";
import { prizeKey, rarityRank, type SimulatorCard } from "@/lib/gacha/simulator";

interface Props {
  locale: AppLocale;
  cards: readonly SimulatorCard[];
  bands: Array<[number, string]>;
  selected: ReadonlySet<string>;
  /** Cards already drawn from the gacha as pickup cards, marked in the pool list. */
  pickups?: ReadonlySet<string>;
  onChange: (cards: string[], on: boolean) => void;
}

const KINDS = ["member", "support"] as const;

/** A searchable grid of every card, each a toggle. */
export default function SimulatorCardPicker({ locale, cards, bands, selected, pickups, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<typeof KINDS[number]>("member");
  const [rarity, setRarity] = useState<number | null>(null);
  const [selectedBands, setSelectedBands] = useState<number[]>([]);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const ofKind = useMemo(() => cards.filter((card) => card.kind === kind).sort((a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || b.id - a.id), [cards, kind]);
  const rarities = useMemo(() => [...new Set(ofKind.map((card) => card.rarity))], [ofKind]);
  const needle = query.trim().toLocaleLowerCase();
  const shown = ofKind.filter((card) => (rarity === null || card.rarity === rarity)
    && (!selectedBands.length || selectedBands.includes(card.bandId))
    && (!selectedOnly || selected.has(prizeKey(card)))
    && (!needle || card.searchText.includes(needle)));
  const shownKeys = shown.map(prizeKey);
  const allOn = shownKeys.length > 0 && shownKeys.every((key) => selected.has(key));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t(locale, "gacha.contents")} className="flex gap-2">
          {KINDS.map((name) => (
            <FilterButton key={name} active={kind === name} onClick={() => { setKind(name); setRarity(null); }}>{t(locale, `gacha.poolKinds.${name}`)}</FilterButton>
          ))}
        </div>
        <SearchField locale={locale} value={query} onChange={setQuery} placeholder={t(locale, "gachaSimulator.searchCards")} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t(locale, "gacha.rarityFilter")}>
        <FilterButton active={rarity === null} onClick={() => setRarity(null)}>{t(locale, "search.kinds.all")}</FilterButton>
        {rarities.map((value) => (
          <FilterButton key={value} active={rarity === value} onClick={() => setRarity(value)}>{t(locale, `cards.rarities.${value}`)}</FilterButton>
        ))}
        <FilterButton active={selectedOnly} onClick={() => setSelectedOnly((current) => !current)}>{t(locale, "gachaSimulator.selectedOnly")}</FilterButton>
      </div>
      <BandFilter title={t(locale, "cards.band")} allLabel={t(locale, "search.kinds.all")} bands={bands} selectedBands={selectedBands} onChange={setSelectedBands} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption tabular-nums text-muted" aria-live="polite">{t(locale, "gachaSimulator.selectedCount", { count: cards.filter((card) => selected.has(prizeKey(card))).length })}</span>
        <button type="button" disabled={!shownKeys.length} onClick={() => onChange(shownKeys, !allOn)} className="button button-flat button-small">
          {t(locale, allOn ? "gachaSimulator.removeShown" : "gachaSimulator.addShown", { count: shownKeys.length })}
        </button>
      </div>
      {shown.length === 0 ? (
        <p className="p-4 text-center text-label text-muted">{t(locale, "gachaSimulator.noMatches")}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
          {shown.map((card) => {
            const key = prizeKey(card);
            const on = selected.has(key);
            return (
              <li key={key} className="min-w-0">
                <button type="button" aria-pressed={on} onClick={() => onChange([key], !on)} className={`block w-full rounded-[2px] text-left ${on ? "ring-2 ring-primary" : "opacity-60"}`}>
                  <GachaPrizeTile locale={locale} prize={{ kind: card.kind, rarity: card.rarity, amount: 1, pickup: pickups?.has(key) === true }} card={card} highlight={false} compact>
                    {on && <span className="absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-primary text-on-primary"><Icon name="check" className="h-4 w-4" /></span>}
                  </GachaPrizeTile>
                  <span className="mt-1 block truncate text-caption text-ink">{card.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
