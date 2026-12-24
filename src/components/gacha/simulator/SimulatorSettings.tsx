"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { DeckNumberField, DeckSelect } from "@/components/deck/DeckControls";
import SimulatorCardPicker from "@/components/gacha/simulator/SimulatorCardPicker";
import TierLabel from "@/components/gacha/simulator/TierLabel";
import Modal from "@/components/shared/Modal";
import PrimaryTabs from "@/components/shared/PrimaryTabs";
import { isOfficialConfig, officialConfig, rateTotal, setPickupCards, setPoolCards, type SimulatorCard, type SimulatorConfig, type SimulatorGacha, type SimulatorPool } from "@/lib/gacha/simulator";

export type SettingsTab = "rates" | "pickups" | "pool";

interface Props {
  locale: AppLocale;
  open: SettingsTab | null;
  onOpen: (tab: SettingsTab | null) => void;
  gacha: SimulatorGacha;
  pool: SimulatorPool;
  config: SimulatorConfig;
  cards: readonly SimulatorCard[];
  bands: Array<[number, string]>;
  onChange: (config: SimulatorConfig) => void;
}

const TABS: SettingsTab[] = ["rates", "pickups", "pool"];
const GUARANTEE_RARITIES = [0, 3, 4];

function display(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export default function SimulatorSettings({ locale, open, onOpen, gacha, pool, config, cards, bands, onChange }: Props) {
  const [lastTab, setLastTab] = useState<SettingsTab>("rates");
  const tab = open ?? lastTab;
  const pickups = useMemo(() => new Set(pool.tiers.filter((tier) => tier.kind !== "item").flatMap((tier) => tier.pickups)), [pool]);
  const pooled = useMemo(() => new Set(pool.tiers.filter((tier) => tier.kind !== "item").flatMap((tier) => tier.cards)), [pool]);
  const close = () => {
    setLastTab(tab);
    onOpen(null);
  };

  return (
    <Modal
      isOpen={open !== null}
      onClose={close}
      title={t(locale, "gachaSimulator.customize")}
      closeLabel={t(locale, "actions.close")}
      size="xl"
      headerActions={(
        <button type="button" disabled={isOfficialConfig(config)} onClick={() => onChange(officialConfig(config.gachaId))} className="button button-flat button-small">
          {t(locale, "gachaSimulator.restore")}
        </button>
      )}
    >
      <PrimaryTabs
        label={t(locale, "gachaSimulator.customize")}
        tabs={TABS.map((value) => ({ value, label: t(locale, `gachaSimulator.tabs.${value}`) }))}
        value={tab}
        onChange={onOpen}
        tabId={(value) => `gacha-simulator-tab-${value}`}
        panelId="gacha-simulator-panel"
      />
      <div id="gacha-simulator-panel" role="tabpanel" aria-labelledby={`gacha-simulator-tab-${tab}`} className="pt-4">
        {tab === "rates" && <RatesPanel locale={locale} pool={pool} config={config} onChange={onChange} />}
        {tab === "pickups" && (
          <SimulatorCardPicker locale={locale} cards={cards} bands={bands} selected={pickups} onChange={(keys, on) => onChange(setPickupCards(config, pool, keys, on))} />
        )}
        {tab === "pool" && (
          <SimulatorCardPicker locale={locale} cards={cards} bands={bands} selected={pooled} pickups={pickups} onChange={(keys, on) => onChange(setPoolCards(config, gacha, keys, on))} />
        )}
      </div>
    </Modal>
  );
}

function RatesPanel({ locale, pool, config, onChange }: { locale: AppLocale; pool: SimulatorPool; config: SimulatorConfig; onChange: (config: SimulatorConfig) => void }) {
  const total = rateTotal(pool.tiers);
  const balanced = Math.abs(total - 100) < 0.001;
  // The most common tier takes up the difference.
  const filler = [...pool.tiers].filter((tier) => tier.cards.length > 0).sort((a, b) => b.rate - a.rate)[0];
  const guarantee = { count: pool.ten.guaranteeCount, rarity: pool.ten.guaranteeRarity };
  const setGuarantee = (change: Partial<typeof guarantee>) => {
    const next = { ...guarantee, ...change };
    if (next.rarity > 0 && next.count === 0) next.count = 1;
    onChange({ ...config, guarantee: next.rarity > 0 ? next : { count: 0, rarity: 0 } });
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <table className="w-full text-label">
        <thead className="text-caption text-muted">
          <tr className="border-b border-divider">
            <th scope="col" className="py-2 text-left font-medium">{t(locale, "gachaSimulator.tier")}</th>
            <th scope="col" className="py-2 text-right font-medium">{t(locale, "gachaSimulator.rate")}</th>
            <th scope="col" className="py-2 text-right font-medium">{t(locale, "gachaSimulator.pickupShare")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {pool.tiers.map((tier) => {
            const name = `${t(locale, `gacha.poolKinds.${tier.kind}`)} ${tier.rarity ? t(locale, `cards.rarities.${tier.rarity}`) : ""}`.trim();
            const splits = tier.pickups.length > 0 && tier.pickups.length < tier.cards.length;
            return (
              <tr key={tier.key}>
                <th scope="row" className="py-2 pr-2 text-left font-normal"><TierLabel locale={locale} tier={tier} /></th>
                <td className="py-2 pl-2">
                  <div className="flex justify-end">
                    <DeckNumberField
                      compact
                      ariaLabel={`${name} ${t(locale, "gachaSimulator.rate")}`}
                      value={display(tier.rate)}
                      min={0}
                      max={100}
                      step="any"
                      inputMode="decimal"
                      endAdornment="%"
                      onChange={(value) => onChange({ ...config, rates: { ...config.rates, [tier.key]: percent(value) } })}
                    />
                  </div>
                </td>
                <td className="py-2 pl-2">
                  <div className="flex justify-end">
                    {splits ? (
                      <DeckNumberField
                        compact
                        ariaLabel={`${name} ${t(locale, "gachaSimulator.pickupShare")}`}
                        value={display(tier.share)}
                        min={0}
                        max={100}
                        step="any"
                        inputMode="decimal"
                        endAdornment="%"
                        onChange={(value) => onChange({ ...config, shares: { ...config.shares, [tier.key]: percent(value) } })}
                      />
                    ) : <span className="px-2 tabular-nums text-muted">{tier.pickups.length > 0 ? "100%" : "-"}</span>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-label tabular-nums ${balanced ? "text-ink" : "text-error"}`} role="status">{t(locale, "gachaSimulator.total", { rate: `${display(total)}%` })}</span>
        <button
          type="button"
          disabled={balanced || !filler || total - filler.rate > 100}
          onClick={() => filler && onChange({ ...config, rates: { ...config.rates, [filler.key]: percent(100 - (total - filler.rate)) } })}
          className="button button-flat button-small"
        >
          {t(locale, "gachaSimulator.balance")}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-divider pt-4">
        <span className="mr-auto text-label text-ink">{t(locale, "gachaSimulator.guarantee")}</span>
        <DeckSelect
          compact
          ariaLabel={t(locale, "gachaSimulator.guarantee")}
          value={guarantee.count > 0 ? guarantee.rarity : 0}
          options={GUARANTEE_RARITIES.map((rarity) => ({
            value: rarity,
            label: rarity ? t(locale, "gachaSimulator.guaranteeRarity", { rarity: t(locale, `cards.rarities.${rarity}`) }) : t(locale, "gachaSimulator.guaranteeNone"),
          }))}
          onChange={(rarity) => setGuarantee({ rarity })}
        />
        {guarantee.count > 0 && (
          <div className="flex w-20 items-center gap-1">
            <span aria-hidden="true" className="text-label text-muted">×</span>
            <DeckNumberField
              compact
              ariaLabel={t(locale, "gachaSimulator.guaranteeCount")}
              value={guarantee.count}
              min={1}
              max={10}
              onChange={(count) => setGuarantee({ count: Math.min(10, Math.max(1, Math.round(count ?? 1))) })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function percent(value: number | null): number {
  return value === null || !Number.isFinite(value) ? 0 : Math.min(100, Math.max(0, value));
}
