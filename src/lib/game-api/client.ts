import { gameApiConfig, type GameServer } from "@/config/game-api";
import type { Announcement, AnnouncementList } from "@/lib/game-api/announcements";
import type {
  ArenaDeckTrend,
  ArenaLatest,
  ArenaRankDistribution,
  ArenaRankDistributionSnapshots,
  ArenaSummary,
  ArenaTiers,
  RankdArenaList,
} from "@/lib/game-api/arena-ranking";
import type { PointRankingLatest, RankdEvent } from "@/lib/game-api/events";
import type { MusicRanking } from "@/lib/game-api/music-ranking";

/**
 * Network side of rankd's verbatim caches (music rankings, announcements). Bodies are the game API's JSON as is;
 * what rankd knows about its copy comes in headers, collected into GameApiResponse.
 */

export interface GameApiResponse<T> {
  data: T;
  /** When rankd fetched this copy from the game (ms), `X-Fetched-At`. */
  fetchedAt: number | null;
  /** rankd's clock (ms), `X-Server-Time`; ages are measured against it, not the browser's clock. */
  serverTime: number | null;
  /** The copy is past its refresh time; rankd is already refreshing it. */
  stale: boolean;
  /** rankd is refreshing this copy right now, `X-Refreshing`. */
  refreshing: boolean;
  /** Seconds until an on-demand refresh is allowed again, `X-Refresh-Cooldown`; null when absent or not positive. */
  refreshCooldown: number | null;
  /** Announcement version (`lastUpdatedAt`), `X-Revision`. */
  revision: string | null;
  /** False once an announcement has left the game's list (`X-Listed: 0`). */
  listed: boolean;
  /** A challenge song board's collection state, `X-Collect-Status`. */
  collectStatus: string | null;
  /** `lastSeen` once a challenge song board's collection window closed: the last copy, not a confirmed final ranking. */
  finalQuality: string | null;
}

/**
 * `kind` is rankd's error kind: `pending` (still queued, try again after `retryAfter`), `upstream` (the game
 * could not be reached or is in maintenance; `message` says why), `not_found`, … and `network` when rankd itself
 * could not be reached.
 */
export class GameApiError extends Error {
  constructor(
    readonly status: number,
    readonly kind: string,
    message: string,
    /** Seconds, from `Retry-After`. */
    readonly retryAfter: number | null,
  ) {
    super(message || kind);
    this.name = "GameApiError";
  }
}

export function fetchMusicRanking(server: GameServer, musicId: number, signal?: AbortSignal): Promise<GameApiResponse<MusicRanking>> {
  return getJson(`${gameApiConfig.base}/${server}/music/${musicId}/ranking`, signal);
}

/**
 * Ask rankd to fetch the song's ranking from the game now. The Cloudflare Turnstile token proves a person made
 * the request; success returns the refreshed ranking with its new `X-Fetched-At` and `X-Refresh-Cooldown`.
 */
export function refreshMusicRanking(server: GameServer, musicId: number, turnstileToken: string, signal?: AbortSignal): Promise<GameApiResponse<MusicRanking>> {
  return requestJson(`${gameApiConfig.base}/${server}/music/${musicId}/ranking/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ turnstileToken }),
  }, signal);
}

export function fetchAnnouncements(server: GameServer, signal?: AbortSignal): Promise<GameApiResponse<AnnouncementList>> {
  return getJson(`${gameApiConfig.base}/${server}/announcements`, signal);
}

/** Every event rankd knows on the server, newest first. */
export async function fetchEvents(server: GameServer, signal?: AbortSignal): Promise<RankdEvent[]> {
  const response = await getJson<{ events?: unknown }>(`${gameApiConfig.base}/${server}/events`, signal);
  return Array.isArray(response.data.events) ? (response.data.events as RankdEvent[]) : [];
}

/** The event most worth showing now (running, then counting, then the last one); 404 `not_found` when none. */
export function fetchCurrentEvent(server: GameServer, signal?: AbortSignal): Promise<GameApiResponse<RankdEvent>> {
  return getJson(`${gameApiConfig.base}/${server}/events/current`, signal);
}

export function fetchEvent(server: GameServer, eventId: string, signal?: AbortSignal): Promise<GameApiResponse<RankdEvent>> {
  return getJson(`${gameApiConfig.base}/${server}/events/${encodeURIComponent(eventId)}`, signal);
}

/** The point ranking's latest merged snapshot. */
export function fetchPointRankingLatest(server: GameServer, eventId: string, signal?: AbortSignal): Promise<GameApiResponse<PointRankingLatest>> {
  return getJson(`${gameApiConfig.base}/${server}/events/${encodeURIComponent(eventId)}/latest`, signal);
}

/** One challenge song's board: the game API's JSON as is, shaped like a song ranking. */
export function fetchChallengeRanking(server: GameServer, eventId: string, challengeMusicId: string, signal?: AbortSignal): Promise<GameApiResponse<MusicRanking>> {
  return getJson(`${gameApiConfig.base}/${server}/events/${encodeURIComponent(eventId)}/challenges/${encodeURIComponent(challengeMusicId)}/ranking`, signal);
}

/** The event-level challenge total board: the game's own sum over the event, shaped like a song ranking. */
export function fetchChallengeTotalRanking(server: GameServer, eventId: string, signal?: AbortSignal): Promise<GameApiResponse<MusicRanking>> {
  return getJson(`${gameApiConfig.base}/${server}/events/${encodeURIComponent(eventId)}/challenge-total-ranking`, signal);
}

/** Every collected arena band board of a server, newest season first. */
export function fetchArenas(server: GameServer, signal?: AbortSignal): Promise<GameApiResponse<RankdArenaList>> {
  return getJson(`${gameApiConfig.base}/${server}/arenas`, signal);
}

function arenaPath(server: GameServer, seasonId: string | number, bandId?: number): string {
  const season = encodeURIComponent(String(seasonId));
  return `${gameApiConfig.base}/${server}/arenas/${season}${bandId === undefined ? "" : `/${bandId}`}`;
}

/** One arena band board's latest merged snapshot (top rows with decks plus tier cutoff lines). */
export function fetchArenaLatest(server: GameServer, seasonId: string | number, bandId: number, signal?: AbortSignal): Promise<GameApiResponse<ArenaLatest>> {
  return getJson(`${arenaPath(server, seasonId, bandId)}/latest`, signal);
}

/** One arena band board's tier curves. */
export function fetchArenaTiers(server: GameServer, seasonId: string | number, bandId: number, signal?: AbortSignal): Promise<GameApiResponse<ArenaTiers>> {
  return getJson(`${arenaPath(server, seasonId, bandId)}/tiers`, signal);
}

/** One arena season's participant totals per band. */
export function fetchArenaSummary(server: GameServer, seasonId: string | number, signal?: AbortSignal): Promise<GameApiResponse<ArenaSummary>> {
  return getJson(`${arenaPath(server, seasonId)}/summary`, signal);
}

/** One arena band board's most-used leaders, members and support cards. */
export function fetchArenaDeckTrend(server: GameServer, seasonId: string | number, bandId: number, signal?: AbortSignal): Promise<GameApiResponse<ArenaDeckTrend>> {
  return getJson(`${arenaPath(server, seasonId, bandId)}/deck-trend`, signal);
}

/** One arena band board's player count per division. */
export function fetchArenaRankDistribution(server: GameServer, seasonId: string | number, bandId: number, signal?: AbortSignal): Promise<GameApiResponse<ArenaRankDistribution>> {
  return getJson(`${arenaPath(server, seasonId, bandId)}/rank-distribution`, signal);
}

/** Historical rank-distribution snapshots of one arena band board, optionally limited to a time range. */
export function fetchArenaRankDistributionSnapshots(
  server: GameServer,
  seasonId: string | number,
  bandId: number,
  opts?: { from?: number; to?: number; limit?: number },
  signal?: AbortSignal,
): Promise<GameApiResponse<ArenaRankDistributionSnapshots>> {
  const query = new URLSearchParams();
  if (opts?.from !== undefined) query.set("from", String(opts.from));
  if (opts?.to !== undefined) query.set("to", String(opts.to));
  if (opts?.limit !== undefined) query.set("limit", String(opts.limit));
  const suffix = query.toString();
  return getJson(`${arenaPath(server, seasonId, bandId)}/rank-distribution/snapshots${suffix ? `?${suffix}` : ""}`, signal);
}

/** The latest version, or the one whose `lastUpdatedAt` is `revision`. */
export function fetchAnnouncement(server: GameServer, id: string, revision?: string, signal?: AbortSignal): Promise<GameApiResponse<{ announcement?: Announcement }>> {
  const query = revision ? `?${new URLSearchParams({ rev: revision })}` : "";
  return getJson(`${gameApiConfig.base}/${server}/announcements/${encodeURIComponent(id)}${query}`, signal);
}

/** Versions rankd kept of an announcement, newest first. */
export async function fetchAnnouncementRevisions(server: GameServer, id: string, signal?: AbortSignal): Promise<string[]> {
  const response = await getJson<{ revisions?: unknown }>(`${gameApiConfig.base}/${server}/announcements/${encodeURIComponent(id)}/revisions`, signal);
  const revisions = response.data.revisions;
  return Array.isArray(revisions) ? revisions.filter((value): value is string => typeof value === "string") : [];
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<GameApiResponse<T>> {
  return requestJson<T>(url, {}, signal);
}

interface JsonRequestInit {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}

async function requestJson<T>(url: string, init: JsonRequestInit, signal?: AbortSignal): Promise<GameApiResponse<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal: signal ?? null,
      credentials: "omit",
      method: init.method ?? "GET",
      headers: { Accept: "application/json", ...init.headers },
      ...(init.body === undefined ? {} : { body: init.body }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new GameApiError(0, "network", error instanceof Error ? error.message : String(error), null);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { kind?: unknown; message?: unknown } } | null;
    const kind = typeof body?.error?.kind === "string" ? body.error.kind : "internal";
    const message = typeof body?.error?.message === "string" ? body.error.message : "";
    throw new GameApiError(response.status, kind, message, headerNumber(response, "Retry-After"));
  }
  return {
    data: (await response.json()) as T,
    fetchedAt: headerNumber(response, "X-Fetched-At"),
    serverTime: headerNumber(response, "X-Server-Time"),
    stale: response.headers.get("X-Stale") === "1",
    refreshing: response.headers.get("X-Refreshing") === "1",
    refreshCooldown: headerPositiveInteger(response, "X-Refresh-Cooldown"),
    revision: response.headers.get("X-Revision"),
    listed: response.headers.get("X-Listed") !== "0",
    collectStatus: response.headers.get("X-Collect-Status"),
    finalQuality: response.headers.get("X-Final-Quality"),
  };
}

function headerNumber(response: Response, name: string): number | null {
  const raw = response.headers.get(name);
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? value : null;
}

function headerPositiveInteger(response: Response, name: string): number | null {
  const value = headerNumber(response, name);
  return value !== null && Number.isInteger(value) && value > 0 ? value : null;
}
