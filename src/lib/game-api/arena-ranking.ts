import type { ArenaRankStepViewModel } from "@/lib/arena/data";
import {
  levelParameters,
  memberCardParametersFromRates,
  type ParameterRates,
} from "@/lib/cards/growth";
import {
  levelFromExp,
  toRankingDeckCards,
  type RankingDeck,
  type RankingDeckCard,
  type RankingPlayerProfile,
  type RankingRow,
} from "@/lib/game-api/music-ranking";

/**
 * rankd's Gekiso Arena boards (`/api/v1/{server}/arenas…`). A board is one season × band: each band reports its own
 * `maxRank` and the same player appears in several bands, so bands are never merged. Ids are decimal strings, times
 * Unix ms. `point` is LP.
 */

export interface RankdArenaTier {
  rank: number;
  source: string;
  available: boolean;
  lastSeenAt: number;
}

export interface RankdArena {
  seasonId: string;
  bandId: number;
  startAt: number;
  endAt: number;
  countingEndAt: number;
  eventStatus: string;
  collectStatus: string;
  finalQuality?: string;
  bundle?: string;
  lastFetchedAt?: number;
  seq?: number;
  tiers?: RankdArenaTier[];
}

export interface RankdArenaList {
  server: string;
  arenas?: RankdArena[];
}

export interface ArenaLatestPart {
  fetchedAt?: number;
  missing?: number[];
  dup?: number[];
}

export interface ArenaLatestRow {
  rank: number;
  point: number;
  part?: string;
  /** Several rows share this rank. */
  dup?: boolean;
  profile?: RankingPlayerProfile;
  deck?: RankingDeck;
}

export interface ArenaLatest {
  seasonId: string;
  bandId: number;
  maxRank?: number;
  seq: number;
  updatedAt: number;
  nextUpdateAt?: number;
  intervalMs?: number;
  stale: boolean;
  frozen: boolean;
  parts?: Record<string, ArenaLatestPart>;
  rows?: ArenaLatestRow[];
}

export interface ArenaTierSeries {
  t: number[];
  v: number[];
}

/** Tier curves: the same series shape as event point tiers, identified by season and band. */
export interface ArenaTiers {
  seasonId: string;
  bandId: number;
  res?: string;
  base?: number;
  from?: number;
  to?: number;
  seq?: number;
  series?: Record<string, ArenaTierSeries>;
  /** Some deployments name the tier map `tiers` instead of `series`. */
  tiers?: Record<string, ArenaTierSeries>;
  gaps?: unknown[];
}

export interface ArenaSummaryBand {
  bandId: number;
  maxRank: number;
}

export interface ArenaSummary {
  server: string;
  seasonId: string;
  fetchedAt: number;
  masterMaxRank: number;
  bands?: ArenaSummaryBand[];
}

export interface ArenaDeckTrendMember {
  memberCardId: string;
}

export interface ArenaDeckTrendSupport {
  supportCardId: string;
}

export interface ArenaDeckTrend {
  server: string;
  seasonId: string;
  bandId: number;
  fetchedAt: number;
  leaders?: ArenaDeckTrendMember[];
  members?: ArenaDeckTrendMember[];
  supports?: ArenaDeckTrendSupport[];
}

export interface ArenaRankDivision {
  rankId: number;
  rank: number;
  division: number;
  minLp: number;
  count: number;
  rankStart?: number;
  rankEnd?: number;
}

export interface ArenaRankDistribution {
  server: string;
  seasonId: string;
  bandId: number;
  fetchedAt: number;
  totalPlayers: number;
  probes: number;
  divisions?: ArenaRankDivision[];
}

export interface ArenaRankDistributionSnapshot {
  fetchedAt: number;
  totalPlayers: number;
  probes: number;
  divisions?: ArenaRankDivision[];
}

export interface ArenaRankDistributionSnapshots {
  server: string;
  seasonId: string;
  bandId: number;
  snapshots?: ArenaRankDistributionSnapshot[];
}

/** The reward boundary ranks published by MasterArenaRankingReward; also the fallback when masterdata is missing. */
export const ARENA_TIER_CUTOFF_RANKS: readonly number[] = [1, 2, 3, 10, 50, 100, 200, 500, 1000, 3000, 5000, 7500, 10000];

/**
 * Decks by player key (`profile.profileId`, else `profile.id`), used only when a latest row carries no `deck` of its
 * own. A callback may look up by the whole row instead.
 */
export type ArenaDeckLookup =
  | Readonly<Record<string, RankingDeck | undefined>>
  | ((row: ArenaLatestRow) => RankingDeck | undefined);

function latestRows(latest: Pick<ArenaLatest, "rows"> | readonly ArenaLatestRow[] | null | undefined): readonly ArenaLatestRow[] {
  if (!latest) return [];
  if (Array.isArray(latest)) return latest as readonly ArenaLatestRow[];
  return (latest as Pick<ArenaLatest, "rows">).rows ?? [];
}

function lookupDeck(lookup: ArenaDeckLookup | undefined, row: ArenaLatestRow): RankingDeck | undefined {
  if (!lookup) return undefined;
  if (typeof lookup === "function") return lookup(row);
  const keys = [row.profile?.profileId, row.profile?.id].filter((key): key is string => Boolean(key));
  for (const key of keys) {
    const deck = lookup[key];
    if (deck) return deck;
  }
  return undefined;
}

/** [performance, technic, visual] growth rates in 1/10000, keyed by masterdata groups. */
export type DeckPowerRates = ParameterRates;

/**
 * Compact MasterData power tables for computing a deck's total power when the upstream board omits it (proto3
 * default 0). Groups stay compact because many cards share a level, awake or rank curve.
 */
export interface DeckPowerLookup {
  /** Member card id -> [performancePowerMax, technicPowerMax, visualPowerMax, levelGroup, awakeGroup, rankGroup]. */
  member: Record<string, [number, number, number, number, number, number]>;
  /** Support card id -> [performancePowerMax, technicPowerMax, visualPowerMax, levelGroup]. */
  support: Record<string, [number, number, number, number]>;
  /** Level group -> rates indexed by `level - 1`. */
  memberLevels: Record<string, DeckPowerRates[]>;
  /** Awake group -> rates indexed by awake count. */
  memberAwakes: Record<string, DeckPowerRates[]>;
  /** Rank group -> rates indexed by card rank. */
  memberRanks: Record<string, DeckPowerRates[]>;
  /** Support level group -> rates indexed by `level - 1`. */
  supportLevels: Record<string, DeckPowerRates[]>;
  /** Total exp per level of each level group, index `level - 1`. */
  levelExp: { member: Record<string, number[]>; support: Record<string, number[]> };
}

const NO_POWER_RATES: DeckPowerRates = [0, 0, 0];

function memberCardPower(card: RankingDeckCard, lookup: DeckPowerLookup): number | null {
  if (card.memberCardId === null) return null;
  const entry = lookup.member[String(card.memberCardId)];
  if (!entry) return null;
  const [performance, technic, visual, levelGroup, awakeGroup, rankGroup] = entry;
  const level = levelFromExp(lookup.levelExp.member[String(levelGroup)], card.memberExp);
  if (level === null) return null;
  const curve = lookup.memberLevels[String(levelGroup)] ?? [];
  const levelRates = curve[Math.min(Math.max(level, 1), curve.length) - 1];
  if (!levelRates) return performance + technic + visual;
  const awakeRates = card.memberAwakeCount !== null
    ? lookup.memberAwakes[String(awakeGroup)]?.[card.memberAwakeCount] ?? NO_POWER_RATES
    : NO_POWER_RATES;
  const rankRates = card.cardRank !== null
    ? lookup.memberRanks[String(rankGroup)]?.[card.cardRank] ?? NO_POWER_RATES
    : NO_POWER_RATES;
  return memberCardParametersFromRates(
    { performancePower: performance, technicPower: technic, visualPower: visual },
    { level: levelRates, awake: awakeRates, rank: rankRates },
  ).totalPower;
}

function supportCardPower(card: RankingDeckCard, lookup: DeckPowerLookup): number | null {
  if (card.supportCardId === null) return null;
  const entry = lookup.support[String(card.supportCardId)];
  if (!entry) return null;
  const [performance, technic, visual, levelGroup] = entry;
  const level = levelFromExp(lookup.levelExp.support[String(levelGroup)], card.supportExp);
  if (level === null) return null;
  const curve = lookup.supportLevels[String(levelGroup)] ?? [];
  return levelParameters(
    { performancePower: performance, technicPower: technic, visualPower: visual },
    curve,
    level,
  ).totalPower;
}

/**
 * Total power of a deck computed from MasterData: every member card's level/awake/rank terms plus every support
 * card's level term, matching the game's client math. Returns null unless the deck has at least one member card and
 * every listed card can be resolved and levelled.
 */
export function computeDeckTotalPower(
  cards: readonly RankingDeckCard[],
  lookup: DeckPowerLookup | null | undefined,
): number | null {
  if (!lookup || cards.length === 0) return null;
  let power = 0;
  let members = 0;
  for (const card of cards) {
    if (card.memberCardId !== null) {
      const value = memberCardPower(card, lookup);
      if (value === null) return null;
      power += value;
      members += 1;
    }
    if (card.supportCardId !== null) {
      const value = supportCardPower(card, lookup);
      if (value === null) return null;
      power += value;
    }
  }
  return members > 0 && power > 0 ? power : null;
}

/**
 * Arena latest rows as leaderboard rows. The board already numbers its rows (`rank`, with `dup` on shared ranks), so
 * rows keep their places and order; `point` is LP. Player profile cards and decks carry through for `<RankingList>`.
 * Upstream arena rows often omit `profile.profileCard` and `deck.totalPower`; a ranking profile card is available
 * whenever `profile.profileId` is present, and total power is rebuilt from `deck.cards` with `deckPower`.
 */
export function toArenaRankingRows(
  latest: ArenaLatest | readonly ArenaLatestRow[] | null | undefined,
  deckLookup?: ArenaDeckLookup,
  deckPower?: DeckPowerLookup | null,
): RankingRow[] {
  const rows = latestRows(latest).filter((row) => row && Number.isFinite(row.rank) && row.rank > 0);
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.rank, (counts.get(row.rank) ?? 0) + 1);
  const sorted = [...rows].sort((a, b) => a.rank - b.rank);
  const seen = new Set<string>();
  return sorted.map((row, index) => {
    const profile = row.profile;
    const deck = row.deck ?? lookupDeck(deckLookup, row);
    const cards = toRankingDeckCards(deck?.cards);
    const profileCard = profile?.profileCard;
    const cardImages = Array.isArray(profileCard?.thumbnailUrl) ? profileCard.thumbnailUrl.length : 0;
    const profileId = typeof profile?.profileId === "string" && profile.profileId ? profile.profileId : null;
    const profileCardName = typeof profileCard?.name === "string" && profileCard.name ? profileCard.name : null;
    let uid = profile?.id ?? profileId ?? String(index);
    if (seen.has(uid)) uid = `${uid}#${index}`;
    seen.add(uid);
    const declaredPower = typeof deck?.totalPower === "number" && deck.totalPower > 0 ? deck.totalPower : null;
    return {
      rank: row.rank,
      tied: Boolean(row.dup) || (counts.get(row.rank) ?? 0) > 1,
      uid,
      name: profile?.name ?? "",
      score: typeof row.point === "number" ? row.point : 0,
      deckName: deck?.name ?? "",
      totalPower: declaredPower ?? computeDeckTotalPower(cards, deckPower),
      cards,
      profileCard: cardImages > 0
        ? { name: profileCardName, images: cardImages }
        : profileId
          ? { name: profileCardName, images: 1 }
          : null,
      profileId,
    };
  });
}

export interface ArenaTierCutoffRow {
  rank: number;
  /** LP at this rank; null when the snapshot did not return the rank. */
  point: number | null;
  row: ArenaLatestRow | null;
}

/**
 * Tier cutoff summary: every reward boundary rank plus any rank past the top 100 that the latest snapshot carries
 * (rankd stores the tier lines there without decks). Missing ranks stay null instead of becoming a zero cutoff.
 */
export function arenaTierCutoffs(
  latest: Pick<ArenaLatest, "rows"> | readonly ArenaLatestRow[] | null | undefined,
  boundaryRanks: readonly number[] = ARENA_TIER_CUTOFF_RANKS,
): ArenaTierCutoffRow[] {
  const rows = latestRows(latest);
  const byRank = new Map<number, ArenaLatestRow>();
  for (const row of rows) {
    if (!row || !Number.isFinite(row.rank) || row.rank <= 0) continue;
    if (!byRank.has(row.rank)) byRank.set(row.rank, row);
  }
  const ranks = new Set<number>();
  for (const rank of boundaryRanks) if (Number.isFinite(rank) && rank > 0) ranks.add(Math.floor(rank));
  for (const rank of byRank.keys()) if (rank > 100) ranks.add(rank);
  return [...ranks].sort((a, b) => a - b).map((rank) => {
    const row = byRank.get(rank) ?? null;
    return { rank, point: row && typeof row.point === "number" ? row.point : null, row };
  });
}

export interface ArenaRankDivisionSummary {
  rankId: number;
  rank: number;
  division: number;
  minLp: number;
  /** Highest LP of this division; null for the top division, whose range stays open. */
  maxLp: number | null;
  count: number;
  rankStart: number | null;
  rankEnd: number | null;
  /** MasterArenaRank name, empty when masterdata has no row for this rank id. */
  name: string;
  /** MasterArenaRank LP threshold, when masterdata carries one. */
  masterLp: number | null;
}

export interface ArenaMajorRankSummary {
  rank: number;
  name: string;
  minLp: number | null;
  count: number;
  totalPlayers: number;
  /** Share of all players, 0–1. */
  share: number;
  divisions: ArenaRankDivisionSummary[];
}

/** Drops the trailing division number from a MasterArenaRank name, e.g. "Platinum 4" becomes "Platinum". */
export function majorArenaRankName(name: string): string {
  const trimmed = name.trim();
  const stripped = trimmed.replace(/\s*[0-9\uFF10-\uFF19]+\s*$/u, "").trim();
  return stripped || trimmed;
}

/**
 * Groups the rank distribution's divisions by major rank (5 down to 1) and attaches each division's MasterArenaRank
 * name, LP threshold and LP range. Higher LP divisions come first inside a rank; the group's name is its major tier
 * name with the division number stripped.
 */
export function groupArenaRankDistribution(
  distribution: { divisions?: readonly ArenaRankDivision[] | undefined; totalPlayers?: number | undefined } | null | undefined,
  masterRanks: readonly ArenaRankStepViewModel[] = [],
): ArenaMajorRankSummary[] {
  const masterById = new Map(masterRanks.map((rank) => [rank.id, rank]));
  const masterByRankDivision = new Map(masterRanks.map((rank) => [`${rank.rank}:${rank.division}`, rank]));
  const divisions = (distribution?.divisions ?? [])
    .filter((division) => division && Number.isFinite(division.rankId))
    .map((division): ArenaRankDivisionSummary => {
      const master = masterById.get(division.rankId) ?? masterByRankDivision.get(`${division.rank}:${division.division}`);
      return {
        rankId: division.rankId,
        rank: division.rank || master?.rank || 0,
        division: division.division || master?.division || 0,
        minLp: typeof division.minLp === "number" ? division.minLp : master?.lp ?? 0,
        maxLp: null,
        count: Math.max(0, typeof division.count === "number" ? division.count : 0),
        rankStart: typeof division.rankStart === "number" ? division.rankStart : null,
        rankEnd: typeof division.rankEnd === "number" ? division.rankEnd : null,
        name: master?.name ?? "",
        masterLp: typeof master?.lp === "number" ? master.lp : null,
      };
    })
    .sort((a, b) => b.minLp - a.minLp || b.division - a.division || a.rankId - b.rankId);
  const thresholds = [...new Set(divisions.map((division) => division.minLp).filter(Number.isFinite))]
    .sort((a, b) => a - b);
  for (const division of divisions) {
    const nextIndex = thresholds.findIndex((threshold) => threshold > division.minLp);
    division.maxLp = nextIndex >= 0 ? thresholds[nextIndex]! - 1 : null;
  }
  const counted = divisions.reduce((sum, division) => sum + division.count, 0);
  const totalPlayers = Math.max(distribution?.totalPlayers ?? 0, counted);
  const groups = new Map<number, ArenaRankDivisionSummary[]>();
  for (const division of divisions) {
    const list = groups.get(division.rank) ?? [];
    list.push(division);
    groups.set(division.rank, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b - a)
    .map(([rank, list]) => {
      const count = list.reduce((sum, division) => sum + division.count, 0);
      const thresholds = list.map((division) => division.minLp).filter((lp) => Number.isFinite(lp));
      const topName = list.find((division) => division.name)?.name ?? "";
      return {
        rank,
        name: majorArenaRankName(topName),
        minLp: thresholds.length > 0 ? Math.min(...thresholds) : null,
        count,
        totalPlayers,
        share: totalPlayers > 0 ? count / totalPlayers : 0,
        divisions: list,
      };
    });
}

export interface ArenaDonutSlice {
  rank: number;
  count: number;
  share: number;
  /** Clockwise angle from 12 o'clock, in degrees. */
  startAngle: number;
  endAngle: number;
  /** SVG path for this slice; null for an empty rank. */
  path: string | null;
  /** True when the slice covers the whole ring (a single rank at 100%). */
  fullCircle: boolean;
}

export interface ArenaDonutGeometry {
  cx?: number;
  cy?: number;
  outerRadius?: number;
  innerRadius?: number;
}

const DEFAULT_ARENA_DONUT_GEOMETRY = { cx: 100, cy: 100, outerRadius: 88, innerRadius: 56 } as const;

function donutCoord(value: number): number {
  return Number(value.toFixed(2));
}

function donutPoint(cx: number, cy: number, radius: number, angle: number): [number, number] {
  const radians = (angle * Math.PI) / 180;
  return [donutCoord(cx + radius * Math.sin(radians)), donutCoord(cy - radius * Math.cos(radians))];
}

function fullRingPath(cx: number, cy: number, outerRadius: number, innerRadius: number): string {
  const top = donutCoord(cy - outerRadius);
  const bottom = donutCoord(cy + outerRadius);
  const innerTop = donutCoord(cy - innerRadius);
  const innerBottom = donutCoord(cy + innerRadius);
  // Two 180° arcs per circle keep the full-circle ring valid; the inner pair winds the other way for the hole.
  return [
    `M ${donutCoord(cx)} ${top}`,
    `A ${donutCoord(outerRadius)} ${donutCoord(outerRadius)} 0 1 1 ${donutCoord(cx)} ${bottom}`,
    `A ${donutCoord(outerRadius)} ${donutCoord(outerRadius)} 0 1 1 ${donutCoord(cx)} ${top}`,
    "Z",
    `M ${donutCoord(cx)} ${innerTop}`,
    `A ${donutCoord(innerRadius)} ${donutCoord(innerRadius)} 0 1 0 ${donutCoord(cx)} ${innerBottom}`,
    `A ${donutCoord(innerRadius)} ${donutCoord(innerRadius)} 0 1 0 ${donutCoord(cx)} ${innerTop}`,
    "Z",
  ].join(" ");
}

function ringSlicePath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const outerStart = donutPoint(cx, cy, outerRadius, startAngle);
  const outerEnd = donutPoint(cx, cy, outerRadius, endAngle);
  const innerEnd = donutPoint(cx, cy, innerRadius, endAngle);
  const innerStart = donutPoint(cx, cy, innerRadius, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${outerStart[0]} ${outerStart[1]}`,
    `A ${donutCoord(outerRadius)} ${donutCoord(outerRadius)} 0 ${largeArc} 1 ${outerEnd[0]} ${outerEnd[1]}`,
    `L ${innerEnd[0]} ${innerEnd[1]}`,
    `A ${donutCoord(innerRadius)} ${donutCoord(innerRadius)} 0 ${largeArc} 0 ${innerStart[0]} ${innerStart[1]}`,
    "Z",
  ].join(" ");
}

/**
 * Turns the grouped rank distribution into donut slices. Empty ranks keep their place with a null path, and a
 * single rank holding 100% becomes a full-circle ring path instead of a zero-length arc. Shares are clamped to the
 * circle so malformed input never produces overlapping or negative slices.
 */
export function buildArenaDonutSlices(
  groups: readonly Pick<ArenaMajorRankSummary, "rank" | "count" | "share">[],
  geometry: ArenaDonutGeometry = {},
): ArenaDonutSlice[] {
  const cx = geometry.cx ?? DEFAULT_ARENA_DONUT_GEOMETRY.cx;
  const cy = geometry.cy ?? DEFAULT_ARENA_DONUT_GEOMETRY.cy;
  const outerRadius = geometry.outerRadius ?? DEFAULT_ARENA_DONUT_GEOMETRY.outerRadius;
  const innerRadius = geometry.innerRadius ?? DEFAULT_ARENA_DONUT_GEOMETRY.innerRadius;
  let cursor = 0;
  return groups.map((group) => {
    const count = Number.isFinite(group.count) ? Math.max(0, group.count) : 0;
    const share = count > 0 && Number.isFinite(group.share) ? Math.min(1, Math.max(0, group.share)) : 0;
    const startAngle = cursor;
    const span = count > 0 ? Math.max(0, Math.min(360 - cursor, share * 360)) : 0;
    const endAngle = startAngle + span;
    cursor = endAngle;
    const fullCircle = count > 0 && endAngle - startAngle >= 360 - 1e-6;
    const path = count > 0 && endAngle > startAngle
      ? fullCircle
        ? fullRingPath(cx, cy, outerRadius, innerRadius)
        : ringSlicePath(cx, cy, outerRadius, innerRadius, startAngle, endAngle)
      : null;
    return { rank: group.rank, count, share, startAngle, endAngle, path, fullCircle };
  });
}
