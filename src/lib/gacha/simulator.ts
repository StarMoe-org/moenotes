import type { GachaCategory, GachaDrawEntry, GachaDrawPlan, GachaItemPrize, GachaPoolKind } from "@/lib/gacha/data";
import { drawGacha } from "@/lib/gacha/simulate";

/** The draw entries of one lot share everything but the id, so the page carries them grouped. */
export interface GachaDrawGroup extends Omit<GachaDrawEntry, "id"> {
  ids: number[];
}

export interface SimulatorGacha {
  id: number;
  name: string;
  bannerPath: string;
  startAt: string;
  endAt: string;
  isLimited: boolean;
  category: GachaCategory;
  searchText: string;
  groups: GachaDrawGroup[];
  ten: GachaDrawPlan;
  items: GachaItemPrize[];
}

export interface SimulatorCard {
  kind: "member" | "support";
  id: number;
  assetId: number;
  characterId: number;
  bandId: number;
  rarity: number;
  cardType: number;
  name: string;
  title: string;
  searchText: string;
}

/** The reader's changes to a gacha; everything left out keeps the gacha's own value. */
export interface SimulatorConfig {
  gachaId: number;
  /** Percent per draw, by tier. */
  rates: Record<string, number>;
  /** Percent of the tier its pickup cards take together. */
  shares: Record<string, number>;
  /** Card keys; null keeps the gacha's pickup cards. */
  pickups: string[] | null;
  added: string[];
  removed: string[];
  /** The guarantee of every ten draws; null keeps the gacha's own. */
  guarantee: { count: number; rarity: number } | null;
}

export interface SimulatorTier {
  key: string;
  kind: GachaPoolKind;
  rarity: number;
  /** Percent as set (the gacha's own unless changed); the tiers need not add up to 100. */
  rate: number;
  /** Percent a draw really has, once the tiers are scaled to 100 and empty ones are left out. */
  chance: number;
  /** Percent of the tier the pickup cards take together. */
  share: number;
  cards: string[];
  pickups: string[];
}

export interface SimulatorPool {
  entries: GachaDrawEntry[];
  tiers: SimulatorTier[];
  ten: GachaDrawPlan;
}

export interface SimulatorPull {
  key: string;
  /** 1-based position among all draws since the last reset. */
  at: number;
  pickup: boolean;
}

export interface SimulatorTally {
  total: number;
  pickups: number;
  byTier: Record<string, number>;
  seen: Record<string, number>;
  /** Cards of the top rarities, oldest first. */
  top: SimulatorPull[];
}

export const EMPTY_TALLY: SimulatorTally = { total: 0, pickups: 0, byTier: {}, seen: {}, top: [] };
export const MAX_DRAWS = 1000;
const TOP_RARITY = 4;
/** SSR, birthday, EX, SR, R: the numbers of the rarities do not follow their worth. */
const RARITY_ORDER = [4, 20, 10, 3, 2, 0];
const KIND_ORDER: GachaPoolKind[] = ["member", "support", "item"];

export function prizeKey(prize: { kind: GachaPoolKind; id: number }): string {
  return `${prize.kind}-${prize.id}`;
}

export function tierKey(prize: { kind: GachaPoolKind; rarity: number }): string {
  return `${prize.kind}-${prize.rarity}`;
}

export function isTopPrize(prize: { kind: GachaPoolKind; rarity: number }): boolean {
  return prize.kind !== "item" && prize.rarity >= TOP_RARITY;
}

export function officialConfig(gachaId: number): SimulatorConfig {
  return { gachaId, rates: {}, shares: {}, pickups: null, added: [], removed: [], guarantee: null };
}

export function isOfficialConfig(config: SimulatorConfig): boolean {
  return Object.keys(config.rates).length === 0 && Object.keys(config.shares).length === 0 && config.pickups === null
    && config.added.length === 0 && config.removed.length === 0 && config.guarantee === null;
}

export function groupDraws(entries: readonly GachaDrawEntry[]): GachaDrawGroup[] {
  const groups = new Map<string, GachaDrawGroup>();
  for (const { id, ...rest } of entries) {
    const key = [rest.kind, rest.rarity, rest.amount, rest.weight, rest.pickup].join(":");
    const group = groups.get(key);
    if (group) group.ids.push(id);
    else groups.set(key, { ...rest, ids: [id] });
  }
  return [...groups.values()];
}

export function ungroupDraws(groups: readonly GachaDrawGroup[]): GachaDrawEntry[] {
  return groups.flatMap(({ ids, ...rest }) => ids.map((id) => ({ ...rest, id })));
}

/** The gacha lists cards it never brings, such as the others of a tier whose pickup cards take all of it. */
function drawableEntries(gacha: SimulatorGacha): GachaDrawEntry[] {
  return ungroupDraws(gacha.groups).filter((entry) => entry.weight > 0);
}

function sum(entries: readonly GachaDrawEntry[]): number {
  return entries.reduce((total, entry) => total + entry.weight, 0);
}

/**
 * The gacha's prizes with the reader's changes. A tier whose cards, pickups and share are untouched keeps the
 * gacha's own odds between its prizes and only scales to its rate; a changed one splits the share evenly among its
 * pickup cards and the rest evenly among the others.
 */
export function buildSimulatorPool(gacha: SimulatorGacha, config: SimulatorConfig, cards: ReadonlyMap<string, SimulatorCard>): SimulatorPool {
  const official = drawableEntries(gacha);
  const officialTotal = sum(official);
  const removed = new Set(config.removed);
  const pickups = config.pickups && new Set(config.pickups);
  const byTier = new Map<string, { own: GachaDrawEntry[]; extra: SimulatorCard[] }>();
  const tierOf = (prize: { kind: GachaPoolKind; rarity: number }) => {
    const key = tierKey(prize);
    const tier = byTier.get(key) ?? { own: [], extra: [] };
    byTier.set(key, tier);
    return tier;
  };
  for (const entry of official) tierOf(entry).own.push(entry);
  const known = new Set(official.map(prizeKey));
  for (const key of new Set([...config.added, ...(config.pickups ?? [])])) {
    const card = cards.get(key);
    if (card && !known.has(key)) tierOf(card).extra.push(card);
  }

  const tiers: SimulatorTier[] = [];
  const entries: GachaDrawEntry[] = [];
  for (const [key, { own, extra }] of byTier) {
    const { kind, rarity } = own[0] ?? extra[0]!;
    const ownWeight = sum(own);
    const officialRate = officialTotal ? (ownWeight / officialTotal) * 100 : 0;
    const rate = config.rates[key] ?? officialRate;
    const kept = own.filter((entry) => !removed.has(prizeKey(entry)));
    const isPickup = (prize: { kind: GachaPoolKind; id: number; pickup?: boolean }) => (pickups && prize.kind !== "item" ? pickups.has(prizeKey(prize)) : prize.pickup === true);
    const all: GachaDrawEntry[] = [
      ...kept.map((entry) => ({ ...entry, pickup: isPickup(entry) })),
      ...extra.filter((card) => !removed.has(prizeKey(card))).map((card) => ({ kind: card.kind, id: card.id, amount: 1, rarity: card.rarity, weight: 0, pickup: isPickup(card) })),
    ];
    const untouched = config.shares[key] === undefined && extra.length === 0 && kept.length === own.length
      && all.every((entry, index) => entry.pickup === own[index]!.pickup);
    // A card in two lots of the gacha counts once when its tier is split anew; items differ by their amount.
    const prizes = untouched || kind === "item" ? all : [...new Map(all.map((entry) => [prizeKey(entry), entry])).values()];
    const featured = prizes.filter((entry) => entry.pickup);
    const rest = prizes.length - featured.length;
    const evenShare = prizes.length ? (featured.length / prizes.length) * 100 : 0;
    const ownPickups = own.filter((entry) => entry.pickup);
    const ownShare = ownPickups.length && ownPickups.length < own.length ? (sum(ownPickups) / ownWeight) * 100 : null;
    const share = !featured.length ? 0 : !rest ? 100 : config.shares[key] ?? ownShare ?? evenShare;
    for (const entry of prizes) {
      const portion = untouched
        ? entry.weight / ownWeight
        : entry.pickup ? share / 100 / featured.length : (100 - share) / 100 / rest;
      if (rate > 0 && portion > 0) entries.push({ ...entry, weight: rate * portion });
    }
    tiers.push({ key, kind, rarity, rate, chance: 0, share, cards: [...new Set(prizes.map(prizeKey))], pickups: [...new Set(featured.map(prizeKey))] });
  }

  const total = sum(entries);
  for (const tier of tiers) if (tier.cards.length && total) tier.chance = (tier.rate / total) * 100;
  tiers.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || rarityRank(a.rarity) - rarityRank(b.rarity));
  const ten = config.guarantee
    ? { count: 10, guaranteeCount: config.guarantee.rarity > 0 ? Math.min(10, config.guarantee.count) : 0, guaranteeRarity: config.guarantee.count > 0 ? config.guarantee.rarity : 0 }
    : { ...gacha.ten, count: 10 };
  return { entries, tiers, ten };
}

export function rarityRank(rarity: number): number {
  const index = RARITY_ORDER.indexOf(rarity);
  return index < 0 ? RARITY_ORDER.length : index;
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function rateTotal(tiers: readonly SimulatorTier[]): number {
  return round(tiers.reduce((total, tier) => total + tier.rate, 0));
}

/** Every full ten draws are one ten-draw with its guarantee; what is left over are single draws. */
export function drawMany(pool: SimulatorPool, count: number, random: () => number = Math.random): GachaDrawEntry[] {
  if (!pool.entries.length) return [];
  const results: GachaDrawEntry[] = [];
  for (let index = 0; index < Math.floor(count / 10); index += 1) results.push(...drawGacha(pool.entries, pool.ten, random));
  if (count % 10) results.push(...drawGacha(pool.entries, { count: count % 10, guaranteeCount: 0, guaranteeRarity: 0 }, random));
  return results;
}

export function recordDraws(tally: SimulatorTally, drawn: readonly GachaDrawEntry[]): SimulatorTally {
  const byTier = { ...tally.byTier };
  const seen = { ...tally.seen };
  const top = [...tally.top];
  let pickups = tally.pickups;
  drawn.forEach((entry, index) => {
    const tier = tierKey(entry);
    const key = prizeKey(entry);
    byTier[tier] = (byTier[tier] ?? 0) + 1;
    seen[key] = (seen[key] ?? 0) + 1;
    if (entry.pickup) pickups += 1;
    if (isTopPrize(entry)) top.push({ key, at: tally.total + index + 1, pickup: entry.pickup });
  });
  return { total: tally.total + drawn.length, pickups, byTier, seen, top };
}

/** Which of the drawn prizes the reader sees for the first time since the last reset. */
export function newPrizes(tally: SimulatorTally, drawn: readonly GachaDrawEntry[]): boolean[] {
  const seen = new Set(Object.keys(tally.seen));
  return drawn.map((entry) => {
    const key = prizeKey(entry);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Features cards (putting them in the pool where they are missing) or stops featuring them. */
export function setPickupCards(config: SimulatorConfig, pool: SimulatorPool, cards: readonly string[], on: boolean): SimulatorConfig {
  const current = config.pickups ?? pool.tiers.filter((tier) => tier.kind !== "item").flatMap((tier) => tier.pickups);
  const changed = new Set(cards);
  return {
    ...config,
    pickups: on ? [...new Set([...current, ...cards])] : current.filter((key) => !changed.has(key)),
    removed: on ? config.removed.filter((key) => !changed.has(key)) : config.removed,
    // A featured card from outside the gacha stays in the pool when it stops being featured.
    added: on ? config.added : [...new Set([...config.added, ...current.filter((key) => changed.has(key) && !config.removed.includes(key))])],
  };
}

/** Puts cards in the pool or takes them out, featured cards included. */
export function setPoolCards(config: SimulatorConfig, gacha: SimulatorGacha, cards: readonly string[], on: boolean): SimulatorConfig {
  const own = new Set(drawableEntries(gacha).map(prizeKey));
  const changed = new Set(cards);
  const others = (keys: readonly string[]) => keys.filter((key) => !changed.has(key));
  return {
    ...config,
    pickups: on || !config.pickups ? config.pickups : others(config.pickups),
    added: [...others(config.added), ...(on ? cards.filter((key) => !own.has(key)) : [])],
    removed: [...others(config.removed), ...(on ? [] : cards.filter((key) => own.has(key)))],
  };
}

function numbers(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => (
    /^(member|support|item)-\d+$/.test(key) && typeof entry === "number" && entry >= 0 && entry <= 100 ? [[key, entry]] : []
  )));
}

function keys(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((key): key is string => typeof key === "string" && /^(member|support)-\d+$/.test(key)))] : [];
}

/** Reads a stored configuration; anything damaged falls back to the gacha's own value. */
export function parseSimulatorConfig(raw: string | null): SimulatorConfig | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof SimulatorConfig, unknown>> | null;
    if (!value || typeof value.gachaId !== "number" || !Number.isSafeInteger(value.gachaId)) return null;
    const guarantee = value.guarantee as Partial<{ count: unknown; rarity: unknown }> | null | undefined;
    return {
      gachaId: value.gachaId,
      rates: numbers(value.rates),
      shares: numbers(value.shares),
      pickups: Array.isArray(value.pickups) ? keys(value.pickups) : null,
      added: keys(value.added),
      removed: keys(value.removed),
      guarantee: typeof guarantee?.count === "number" && typeof guarantee.rarity === "number" && guarantee.count >= 0 && guarantee.count <= 10
        ? { count: Math.floor(guarantee.count), rarity: guarantee.rarity }
        : null,
    };
  } catch {
    return null;
  }
}
