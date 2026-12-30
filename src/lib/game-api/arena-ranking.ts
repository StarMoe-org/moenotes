import type { ArenaRankStepViewModel } from "@/lib/arena/data";
import { toRankingDeckCards, type RankingDeck, type RankingPlayerProfile, type RankingRow } from "@/lib/game-api/music-ranking";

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

/**
 * Arena latest rows as leaderboard rows. The board already numbers its rows (`rank`, with `dup` on shared ranks), so
 * rows keep their places and order; `point` is LP. Player profile cards and decks carry through for `<RankingList>`.
 */
export function toArenaRankingRows(
  latest: ArenaLatest | readonly ArenaLatestRow[] | null | undefined,
  deckLookup?: ArenaDeckLookup,
): RankingRow[] {
  const rows = latestRows(latest).filter((row) => row && Number.isFinite(row.rank) && row.rank > 0);
  const counts = new Map<number, number>();
  for (const row of rows) counts.set(row.rank, (counts.get(row.rank) ?? 0) + 1);
  const sorted = [...rows].sort((a, b) => a.rank - b.rank);
  const seen = new Set<string>();
  return sorted.map((row, index) => {
    const profile = row.profile;
    const deck = row.deck ?? lookupDeck(deckLookup, row);
    const profileCard = profile?.profileCard;
    const cardImages = Array.isArray(profileCard?.thumbnailUrl) ? profileCard.thumbnailUrl.length : 0;
    let uid = profile?.id ?? profile?.profileId ?? String(index);
    if (seen.has(uid)) uid = `${uid}#${index}`;
    seen.add(uid);
    return {
      rank: row.rank,
      tied: Boolean(row.dup) || (counts.get(row.rank) ?? 0) > 1,
      uid,
      name: profile?.name ?? "",
      score: typeof row.point === "number" ? row.point : 0,
      deckName: deck?.name ?? "",
      totalPower: typeof deck?.totalPower === "number" ? deck.totalPower : null,
      cards: toRankingDeckCards(deck?.cards),
      profileCard: cardImages > 0 ? { name: typeof profileCard?.name === "string" && profileCard.name ? profileCard.name : null, images: cardImages } : null,
      profileId: typeof profile?.profileId === "string" ? profile.profileId : null,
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

/**
 * Groups the rank distribution's divisions by major rank (5 down to 1) and attaches each division's MasterArenaRank
 * name and LP threshold. Higher LP divisions come first inside a rank; the group's name is its top division's.
 */
export function groupArenaRankDistribution(
  distribution: Pick<ArenaRankDistribution, "divisions" | "totalPlayers"> | null | undefined,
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
        count: Math.max(0, typeof division.count === "number" ? division.count : 0),
        rankStart: typeof division.rankStart === "number" ? division.rankStart : null,
        rankEnd: typeof division.rankEnd === "number" ? division.rankEnd : null,
        name: master?.name ?? "",
        masterLp: typeof master?.lp === "number" ? master.lp : null,
      };
    })
    .sort((a, b) => b.minLp - a.minLp || b.division - a.division || a.rankId - b.rankId);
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
      return {
        rank,
        name: list.find((division) => division.name)?.name ?? "",
        minLp: thresholds.length > 0 ? Math.min(...thresholds) : null,
        count,
        totalPlayers,
        share: totalPlayers > 0 ? count / totalPlayers : 0,
        divisions: list,
      };
    });
}
