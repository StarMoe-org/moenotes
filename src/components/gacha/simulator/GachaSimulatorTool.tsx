"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { siteConfig } from "@/config/site";
import type { GameServer } from "@/config/servers";
import { storageKeys } from "@/config/storage";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { DeckNumberField } from "@/components/deck/DeckControls";
import GachaPrizeTile from "@/components/gacha/GachaPrizeTile";
import LimitedChip from "@/components/gacha/LimitedChip";
import GachaPickerDialog from "@/components/gacha/simulator/GachaPickerDialog";
import GachaStage from "@/components/gacha/simulator/GachaStage";
import SimulatorSettings, { type SettingsTab } from "@/components/gacha/simulator/SimulatorSettings";
import TierLabel from "@/components/gacha/simulator/TierLabel";
import BannerImage from "@/components/shared/BannerImage";
import { FilterToggle } from "@/components/shared/BaseFilters";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import ServerScope from "@/components/shared/ServerScope";
import { getImageAssetUrl } from "@/lib/assets/url";
import { replaceUrl } from "@/lib/browser/history";
import type { GachaDrawEntry } from "@/lib/gacha/data";
import {
  buildSimulatorPool, drawMany, EMPTY_TALLY, isOfficialConfig, MAX_DRAWS, newPrizes, officialConfig, parseSimulatorConfig, prizeKey, recordDraws,
  type SimulatorCard, type SimulatorConfig, type SimulatorGacha, type SimulatorPool, type SimulatorTally,
} from "@/lib/gacha/simulator";
import { parseStageUrl, stageCards, type StageRequest } from "@/lib/gacha/stage-protocol";
import { getRoutePathById } from "@/lib/route/registry";
import { readQueryParam } from "@/lib/route/url-state";
import { compareByStartDesc } from "@/lib/schedule";
import { useNow } from "@/lib/schedule/use-now";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useServerList } from "@/lib/servers/use-content-server";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

interface Props {
  locale: AppLocale;
  servers: GameServer[];
  gachas: ServerFaceted<SimulatorGacha>[];
  cards: ServerFaceted<SimulatorCard>[];
  bands: Array<[number, string]>;
  stageUrl: string;
}

interface Result {
  count: number;
  drawn: GachaDrawEntry[];
  isNew: boolean[];
}

const COUNTS = [1, 10, 100];
const SHOWN_RESULTS = 10;
const SHOWN_HISTORY = 60;
const panelHeader = "flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4";
const panelTitle = "text-subtitle text-ink";

export default function GachaSimulatorTool({ locale, servers, gachas: allGachas, cards: allCards, bands, stageUrl }: Props) {
  const { server, items } = useServerList(locale, servers, allGachas);
  const { items: cards } = useServerList(locale, servers, allCards);
  const gachas = useMemo(() => [...items].sort(compareByStartDesc), [items]);
  const fallback = gachas.find((gacha) => gacha.category === "stars") ?? gachas[0];

  const [saved, setSaved] = useState<SimulatorConfig | null>(null);
  useEffect(() => {
    const stored = parseSimulatorConfig(safeGetLocalStorage(storageKeys.gachaSimulator));
    const linked = Number(readQueryParam("gacha"));
    setSaved(linked && linked !== stored?.gachaId ? officialConfig(linked) : stored);
  }, []);

  const gacha = gachas.find((entry) => entry.id === saved?.gachaId) ?? fallback;
  const change = (config: SimulatorConfig) => {
    setSaved(config);
    safeSetLocalStorage(storageKeys.gachaSimulator, JSON.stringify(config));
  };

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      {gacha ? (
        <Simulator
          key={`${server}:${gacha.id}`}
          locale={locale}
          gachas={gachas}
          gacha={gacha}
          cards={cards}
          bands={bands}
          config={saved?.gachaId === gacha.id ? saved : officialConfig(gacha.id)}
          stageUrl={stageUrl}
          onChange={change}
          onChoose={(gachaId) => {
            change(officialConfig(gachaId));
            replaceUrl(`${window.location.pathname}?gacha=${gachaId}`);
          }}
        />
      ) : (
        <p className="paper p-4 text-center text-label text-muted">{t(locale, "gachaSimulator.noMatches")}</p>
      )}
    </ServerScope>
  );
}

function Simulator({ locale, gachas, gacha, cards, bands, config, stageUrl, onChange, onChoose }: {
  locale: AppLocale;
  gachas: readonly SimulatorGacha[];
  gacha: SimulatorGacha;
  cards: readonly SimulatorCard[];
  bands: Array<[number, string]>;
  config: SimulatorConfig;
  stageUrl: string;
  onChange: (config: SimulatorConfig) => void;
  onChoose: (gachaId: number) => void;
}) {
  const now = useNow();
  const cardByKey = useMemo(() => new Map(cards.map((card) => [prizeKey(card), card])), [cards]);
  const pool = useMemo(() => buildSimulatorPool(gacha, config, cardByKey), [gacha, config, cardByKey]);
  const stage = useMemo(() => parseStageUrl(stageUrl), [stageUrl]);
  const [tally, setTally] = useState<SimulatorTally>(EMPTY_TALLY);
  const [result, setResult] = useState<Result | null>(null);
  const [custom, setCustom] = useState<number | null>(50);
  const [choosing, setChoosing] = useState(false);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [animated, setAnimated] = useState(false);
  const [request, setRequest] = useState<StageRequest | null>(null);
  const requestCount = useRef(0);

  useEffect(() => setAnimated(safeGetLocalStorage(storageKeys.gachaStage) === "1"), []);

  const reset = () => {
    setTally(EMPTY_TALLY);
    setResult(null);
  };
  // Draws made with other odds say nothing about the new ones.
  const reconfigure = (next: SimulatorConfig) => {
    reset();
    onChange(next);
  };
  const draw = (count: number) => {
    const drawn = drawMany(pool, count);
    if (!drawn.length) return;
    const isNew = newPrizes(tally, drawn);
    setTally(recordDraws(tally, drawn));
    setResult({ count, drawn: drawn.slice(-SHOWN_RESULTS), isNew: isNew.slice(-SHOWN_RESULTS) });
    const played = animated && stage ? stageCards(drawn, isNew) : null;
    requestCount.current += 1;
    setRequest(played && { id: `draw-${requestCount.current}`, gachaId: gacha.id, playerName: siteConfig.name, cards: played });
  };
  const empty = pool.entries.length === 0;
  const customCount = custom === null ? 0 : Math.min(MAX_DRAWS, Math.max(0, Math.floor(custom)));

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr] lg:items-start">
      <section className="paper min-w-0 overflow-hidden">
        <BannerImage eager src={getImageAssetUrl(gacha.bannerPath, locale)} alt={t(locale, "gacha.bannerAlt", { name: gacha.name })} fallback={gacha.name} />
        <div className="space-y-2 p-2 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <ScheduleBadge locale={locale} startAt={gacha.startAt} endAt={gacha.endAt} now={now} />
            {gacha.isLimited && <LimitedChip locale={locale} />}
            {!isOfficialConfig(config) && <span className="rounded-[2px] bg-tertiary px-2 py-0.5 text-caption text-on-tertiary">{t(locale, "gachaSimulator.customized")}</span>}
          </div>
          <h2 className="text-subtitle text-ink">
            <a href={localizePath(`${getRoutePathById("gacha")}/${gacha.id}`, locale)} className="hover:text-primary">{gacha.name}</a>
          </h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setChoosing(true)} className="button button-secondary">{t(locale, "gachaSimulator.changeGacha")}</button>
            <button type="button" onClick={() => setSettings("rates")} className="button button-flat">{t(locale, "gachaSimulator.customize")}</button>
          </div>
        </div>
      </section>

      <div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <section className="paper overflow-hidden">
          <div className={panelHeader}>
            <h3 className={panelTitle}>{t(locale, "gacha.simulator.draws", { count: tally.total.toLocaleString(locale) })}</h3>
            <button type="button" disabled={!tally.total} onClick={reset} className="button button-flat button-small">{t(locale, "gacha.simulator.reset")}</button>
          </div>
          <div className="space-y-2 p-2 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              {COUNTS.map((count) => (
                <button key={count} type="button" disabled={empty} onClick={() => draw(count)} className={`button ${count === 10 ? "button-primary" : "button-secondary"}`}>
                  {t(locale, "gachaSimulator.drawCount", { count })}
                </button>
              ))}
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (customCount > 0) draw(customCount);
                }}
              >
                <div className="w-20"><DeckNumberField compact ariaLabel={t(locale, "gachaSimulator.customCount")} value={custom} min={1} max={MAX_DRAWS} onChange={setCustom} /></div>
                <button type="submit" disabled={empty || customCount < 1} className="button button-secondary">{t(locale, "gachaSimulator.drawCustom")}</button>
              </form>
            </div>
            {empty && <p className="text-label text-error" role="alert">{t(locale, "gachaSimulator.emptyPool")}</p>}
            {pool.ten.guaranteeCount > 0 && (
              <p className="text-caption text-muted">{t(locale, "gacha.simulator.guarantee", { count: pool.ten.guaranteeCount, rarity: t(locale, `cards.rarities.${pool.ten.guaranteeRarity}`) })}</p>
            )}
          </div>
          {stage && (
            <div className="border-t border-divider">
              <FilterToggle
                checked={animated}
                onChange={(on) => {
                  setAnimated(on);
                  safeSetLocalStorage(storageKeys.gachaStage, on ? "1" : "0");
                }}
                label={t(locale, "gachaSimulator.animation")}
              />
            </div>
          )}
        </section>

        {result && (
          <section className="paper overflow-hidden">
            <div className={panelHeader}>
              <h3 className={panelTitle}>{t(locale, "gachaSimulator.results")}</h3>
              {result.count > result.drawn.length && <span className="text-caption tabular-nums text-muted">{t(locale, "gachaSimulator.lastOf", { shown: result.drawn.length, count: result.count })}</span>}
            </div>
            <div className="p-2 sm:p-4"><ResultGrid locale={locale} gacha={gacha} cards={cardByKey} result={result} /></div>
          </section>
        )}

        {tally.top.length > 0 && <TopHistory locale={locale} tally={tally} cards={cardByKey} />}
      </div>

      <div className="min-w-0 space-y-4">
        <OddsPanel locale={locale} pool={pool} tally={tally} onEdit={() => setSettings("rates")} />
        <PickupPanel locale={locale} pool={pool} cards={cardByKey} tally={tally} onEdit={() => setSettings("pickups")} />
      </div>

      <GachaPickerDialog locale={locale} open={choosing} gachas={gachas} currentId={gacha.id} onClose={() => setChoosing(false)} onSelect={onChoose} />
      <SimulatorSettings locale={locale} open={settings} onOpen={setSettings} gacha={gacha} pool={pool} config={config} cards={cards} bands={bands} onChange={reconfigure} />
      {stage && animated && (
        <GachaStage
          locale={locale}
          url={stage}
          request={request}
          title={gacha.name}
          bannerSrc={getImageAssetUrl(gacha.bannerPath, locale)}
          onClose={() => setRequest(null)}
          onAgain={() => draw(result?.count ?? 1)}
        >
          {result && <ResultGrid locale={locale} gacha={gacha} cards={cardByKey} result={result} onBlack />}
        </GachaStage>
      )}
    </div>
  );
}

function ResultGrid({ locale, gacha, cards, result, onBlack = false }: { locale: AppLocale; gacha: SimulatorGacha; cards: ReadonlyMap<string, SimulatorCard>; result: Result; onBlack?: boolean }) {
  return (
    <ol className="grid grid-cols-[repeat(5,minmax(0,7.5rem))] justify-center gap-1 sm:gap-2">
      {result.drawn.map((entry, index) => (
        <li key={index} className="min-w-0 text-center text-caption">
          <GachaPrizeTile
            compact
            locale={locale}
            prize={{ ...entry, pickup: false }}
            card={cards.get(prizeKey(entry))}
            item={entry.kind === "item" ? gacha.items.find((item) => item.id === entry.id) : undefined}
          />
          {entry.kind !== "item" && result.isNew[index] && <span className={`mt-1 block ${onBlack ? "text-white" : "text-error"}`}>{t(locale, "gachaSimulator.new")}</span>}
          {entry.kind !== "item" && entry.pickup && <span className={`mt-1 block truncate ${onBlack ? "text-white" : "text-primary"}`}>{t(locale, "gacha.pickup")}</span>}
        </li>
      ))}
    </ol>
  );
}

function OddsPanel({ locale, pool, tally, onEdit }: { locale: AppLocale; pool: SimulatorPool; tally: SimulatorTally; onEdit: () => void }) {
  const format = new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const rows = pool.tiers.filter((tier) => tier.cards.length > 0 || tier.rate > 0);
  const pickupChance = pool.entries.reduce((sum, entry) => sum + (entry.pickup ? entry.weight : 0), 0) / (pool.entries.reduce((sum, entry) => sum + entry.weight, 0) || 1);
  return (
    <section className="paper overflow-hidden">
      <div className={panelHeader}>
        <h3 className={panelTitle}>{t(locale, "gacha.rates")}</h3>
        <button type="button" onClick={onEdit} className="button button-flat button-small">{t(locale, "gachaSimulator.edit")}</button>
      </div>
      <div className="px-2 pb-2 sm:px-4">
        <table className="w-full text-label">
          <thead className="text-caption text-muted">
            <tr className="border-b border-divider">
              <th scope="col" className="py-2 text-left font-medium">{t(locale, "gachaSimulator.tier")}</th>
              <th scope="col" className="py-2 pl-2 text-right font-medium">{t(locale, "gachaSimulator.rate")}</th>
              <th scope="col" className="py-2 pl-2 text-right font-medium">{t(locale, "gachaSimulator.drawn")}</th>
              <th scope="col" className="py-2 pl-2 text-right font-medium">{t(locale, "gachaSimulator.actual")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {rows.map((tier) => (
              <tr key={tier.key}>
                <th scope="row" className="py-2 text-left font-normal"><TierLabel locale={locale} tier={tier} /></th>
                <OddsCells chance={format.format(tier.chance / 100)} drawn={tally.byTier[tier.key] ?? 0} total={tally.total} locale={locale} format={format} />
              </tr>
            ))}
            {pickupChance > 0 && (
              <tr>
                <th scope="row" className="py-2 text-left text-label font-normal text-ink">{t(locale, "gacha.pickup")}</th>
                <OddsCells chance={format.format(pickupChance)} drawn={tally.pickups} total={tally.total} locale={locale} format={format} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function OddsCells({ chance, drawn, total, locale, format }: { chance: string; drawn: number; total: number; locale: AppLocale; format: Intl.NumberFormat }) {
  return (
    <>
      <td className="py-2 pl-2 text-right font-mono tabular-nums text-primary">{chance}</td>
      <td className="py-2 pl-2 text-right font-mono tabular-nums text-ink">{drawn.toLocaleString(locale)}</td>
      <td className="py-2 pl-2 text-right font-mono tabular-nums text-muted">{total ? format.format(drawn / total) : "-"}</td>
    </>
  );
}

function PickupPanel({ locale, pool, cards, tally, onEdit }: { locale: AppLocale; pool: SimulatorPool; cards: ReadonlyMap<string, SimulatorCard>; tally: SimulatorTally; onEdit: () => void }) {
  const pickups = pool.tiers.flatMap((tier) => tier.pickups).flatMap((key) => cards.get(key) ?? []);
  return (
    <section className="paper overflow-hidden">
      <div className={panelHeader}>
        <h3 className={panelTitle}>{t(locale, "gacha.pickupTitle")}</h3>
        <button type="button" onClick={onEdit} className="button button-flat button-small">{t(locale, "gachaSimulator.edit")}</button>
      </div>
      {pickups.length > 0 ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(4.5rem,20vw),1fr))] gap-2 p-2 sm:p-4">
          {pickups.map((card) => (
            <li key={prizeKey(card)} className="min-w-0">
              <a href={cardHref(locale, card)} className="block">
                <GachaPrizeTile locale={locale} prize={{ kind: card.kind, rarity: card.rarity, amount: 1, pickup: false }} card={card} highlight={false} compact>
                  {(tally.seen[prizeKey(card)] ?? 0) > 0 && <CountBadge count={tally.seen[prizeKey(card)]!} />}
                </GachaPrizeTile>
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="p-4 text-label text-muted">{t(locale, "gachaSimulator.noPickups")}</p>}
    </section>
  );
}

function TopHistory({ locale, tally, cards }: { locale: AppLocale; tally: SimulatorTally; cards: ReadonlyMap<string, SimulatorCard> }) {
  const pulls = tally.top.map((pull, index) => ({ ...pull, gap: pull.at - (tally.top[index - 1]?.at ?? 0) })).reverse();
  return (
    <section className="paper overflow-hidden">
      <div className={panelHeader}>
        <h3 className={panelTitle}>{t(locale, "gachaSimulator.history")}</h3>
        <span className="text-caption tabular-nums text-muted">
          {pulls.length > SHOWN_HISTORY ? t(locale, "gachaSimulator.lastOf", { shown: SHOWN_HISTORY, count: pulls.length }) : t(locale, "gachaSimulator.cardCount", { count: pulls.length })}
        </span>
      </div>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(min(4.5rem,20vw),1fr))] gap-2 p-2 sm:p-4">
        {pulls.slice(0, SHOWN_HISTORY).map((pull) => {
          const card = cards.get(pull.key);
          return card && (
            <li key={pull.at} className="min-w-0">
              <a href={cardHref(locale, card)} className="block">
                <GachaPrizeTile locale={locale} prize={{ kind: card.kind, rarity: card.rarity, amount: 1, pickup: false }} card={card} highlight={false} compact />
                <span className="mt-1 block text-center text-caption tabular-nums text-muted">
                  <span className="text-ink">#{pull.at}</span> {t(locale, "gachaSimulator.gap", { count: pull.gap })}
                </span>
                {pull.pickup && <span className="block truncate text-center text-caption text-primary">{t(locale, "gacha.pickup")}</span>}
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function CountBadge({ count }: { count: number }) {
  return <span className="absolute right-1 top-1 rounded-[2px] bg-primary px-1.5 text-caption tabular-nums text-on-primary">×{count}</span>;
}

function cardHref(locale: AppLocale, card: SimulatorCard): string {
  return localizePath(`${getRoutePathById(card.kind === "member" ? "cards" : "support-cards")}/${card.id}`, locale);
}
