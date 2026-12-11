import type { GameServer } from "@/config/players";
import type { ExpRankStepViewModel } from "@/lib/progression/data";

/**
 * A player profile as the page shows it, read from starmoe-api's stored file (its README, "Player profiles"): the
 * gateway's answers untouched, where int64 values are decimal strings and missing values are simply absent.
 */
export interface PlayerSnapshot {
  server: GameServer;
  profileId: string;
  /** When starmoe-api fetched it, Unix milliseconds. */
  fetchedAt: number;
  name: string | null;
  /**
   * The player rank the page shows: starmoe-api's `rank`, computed from `rankExp` with MasterPlayerRank the way
   * the game does. Older stored files have no `rank`; their `brief.level` is the game's chat brief, which is not
   * the rank on every server (JP sends rank experience in thousands, and international briefs can lag behind a
   * profile edit), so it is only a fallback until the file is fetched again.
   */
  level: number | null;
  rankExp: number | null;
  /** How many players favorited this one; null when unknown. */
  favorites: number | null;
  favoriteCard: FavoriteCard | null;
  /** The profile card set the player shows: its name and how many images it has (served by index). */
  profileCard: { name: string | null; images: number } | null;
  /** When the game last saw a change to the profile, Unix milliseconds. */
  lastUpdatedAt: number | null;
}

export interface FavoriteCard {
  cardId: number;
  awakeCount: number;
  cardRank: number;
  liveSkillLevel: number;
  performanceSkillLevel: number;
}

type Json = Record<string, unknown>;

function object(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

/** protobuf JSON writes int64 as a string and leaves out zero values. */
function number(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

/** One rank's cumulative experience; the fields of `ExpRankStepViewModel` the level lookup reads. */
export type PlayerRankRow = Pick<ExpRankStepViewModel, "rank" | "cumulativeExp">;

/** Each server's player-rank rows, from the help page's build-time progression data. */
export type PlayerRanks = Partial<Record<GameServer, readonly PlayerRankRow[]>>;

/** Keeps only the player ranks of the servers a page's progression data covers. */
export function playerRanksOf(references: Partial<Record<GameServer, { playerRanks: readonly ExpRankStepViewModel[] }>>): PlayerRanks {
  const ranks: PlayerRanks = {};
  for (const [server, view] of Object.entries(references)) {
    if (view) ranks[server as GameServer] = view.playerRanks.map(({ rank, cumulativeExp }) => ({ rank, cumulativeExp }));
  }
  return ranks;
}

/**
 * The player rank reached with `rankExp`: the last rank whose cumulative experience does not exceed it. Null
 * without the table. A missing `rankExp` is rank 1's zero, which protobuf JSON leaves out.
 */
export function playerRankFromExp(rows: readonly PlayerRankRow[] | undefined, rankExp: number | null): number | null {
  if (!rows?.length) return null;
  const exp = rankExp ?? 0;
  let reached: number | null = null;
  for (const row of rows) {
    if (row.cumulativeExp > exp) break;
    reached = row.rank;
  }
  return reached;
}

/** The level to show: the rank computed from `rankExp` when the page has the table, else the snapshot's level. */
export function snapshotLevel(snapshot: Pick<PlayerSnapshot, "server" | "level" | "rankExp">, ranks: PlayerRanks | undefined): number | null {
  return playerRankFromExp(ranks?.[snapshot.server], snapshot.rankExp) ?? snapshot.level;
}

export function parsePlayerSnapshot(raw: unknown): PlayerSnapshot | null {
  const root = object(raw);
  const profile = object(root?.profile);
  if (!root || !profile || typeof root.server !== "string" || typeof root.profileId !== "string") return null;
  const brief = object(root.brief);
  const favorites = object(root.favorites);
  const card = object(profile.favoriteMemberCard);
  const profileCard = object(profile.profileCard);
  const cardImages = Array.isArray(profileCard?.thumbnailUrl) ? profileCard.thumbnailUrl.length : 0;
  const cardId = number(card?.cardId);
  const lastUpdated = number(profile.lastUpdatedAt);

  return {
    server: root.server as GameServer,
    profileId: root.profileId,
    fetchedAt: number(root.fetchedAt) ?? 0,
    name: typeof profile.name === "string" && profile.name ? profile.name : null,
    level: number(root.rank) ?? number(brief?.level),
    rankExp: number(profile.rankExp),
    // `{}` means none: a zero count is left out.
    favorites: favorites ? (number(favorites.totalFavorite) ?? 0) : null,
    favoriteCard:
      card && cardId
        ? {
            cardId,
            awakeCount: number(card.awakeCount) ?? 0,
            cardRank: number(card.cardRank) ?? 0,
            liveSkillLevel: number(card.liveSkillLevel) ?? 0,
            performanceSkillLevel: number(card.performanceSkillLevel) ?? 0,
          }
        : null,
    profileCard: cardImages > 0 ? { name: typeof profileCard?.name === "string" && profileCard.name ? profileCard.name : null, images: cardImages } : null,
    lastUpdatedAt: lastUpdated ? lastUpdated * 1000 : null,
  };
}
