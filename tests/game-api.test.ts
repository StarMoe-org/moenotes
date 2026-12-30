import { describe, expect, test } from "bun:test";
import { gameApiConfig } from "../src/config/game-api";
import { announcementSrcdoc, isUpdatedSinceSeen, newsCategory } from "../src/lib/game-api/announcements";
import { GameApiError, refreshMusicRanking } from "../src/lib/game-api/client";
import { challengeReadable, hasPointRanking, pointRankingReadable, rewardBoundaries, totalRankingReadable } from "../src/lib/game-api/events";
import { parseEventTrackerSearch } from "../src/lib/game-api/links";
import { levelFromExp, toRankingRows } from "../src/lib/game-api/music-ranking";
import { defaultGameServer, formatAge, parseGameSeconds } from "../src/lib/game-api/server";

describe("music ranking rows", () => {
  test("places come from the scores and tied scores share the better place", () => {
    const rows = toRankingRows({
      players: [
        { score: 900, playerData: { id: "c", name: "C" } },
        { score: 1000, playerData: { id: "a", name: "A" } },
        { score: 900, playerData: { id: "b", name: "B" } },
        { score: 800, playerData: { id: "d", name: "D" } },
      ],
    });
    expect(rows.map((row) => [row.uid, row.rank, row.tied])).toEqual([["a", 1, false], ["c", 2, true], ["b", 2, true], ["d", 4, false]]);
  });

  test("an empty ranking is {} and missing fields do not throw", () => {
    expect(toRankingRows({})).toEqual([]);
    const [row] = toRankingRows({ players: [{}] });
    expect(row).toMatchObject({ rank: 1, name: "", score: 0, totalPower: null, cards: [] });
  });

  test("deck slots are ordered by slotIndex; the first slot comes without one", () => {
    const [row] = toRankingRows({
      players: [{
        score: 1,
        highScoreDeck: {
          totalPower: 1_483_584,
          cards: [
            { slotIndex: 2, memberCard: { cardId: "55" } },
            { memberCard: { cardId: "51", awakeCount: 5, cardRank: 5 }, supportCard: { cardId: "59", rank: 5 } },
            { slotIndex: 1, memberCard: { cardId: "x" } },
          ],
        },
      }],
    });
    expect(row?.cards.map((card) => card.memberCardId)).toEqual([51, null, 55]);
    expect(row?.cards[0]).toMatchObject({ cardRank: 5, supportCardId: 59, supportRank: 5 });
  });

  test("a card's level is the highest level its total exp reaches", () => {
    const table = [0, 100, 250, 450];
    expect(levelFromExp(table, 0)).toBe(1);
    expect(levelFromExp(table, 249)).toBe(2);
    expect(levelFromExp(table, 250)).toBe(3);
    expect(levelFromExp(table, 9999)).toBe(4);
    expect(levelFromExp(undefined, 250)).toBeNull();
    expect(levelFromExp(table, null)).toBeNull();
  });
});

describe("event challenge boards", () => {
  test("keep the game's order, number rows index + 1 and never mark ties", () => {
    const rows = toRankingRows({
      players: [
        { score: 1000, playerData: { id: "a" } },
        { score: 1000, playerData: { id: "b" } },
        { score: 1200, playerData: { id: "c" } },
      ],
    }, "response");
    expect(rows.map((row) => [row.uid, row.rank, row.tied])).toEqual([["a", 1, false], ["b", 2, false], ["c", 3, false]]);
  });

  test("a player listed twice keeps both rows under distinct keys", () => {
    const rows = toRankingRows({ players: [{ score: 2, playerData: { id: "a" } }, { score: 1, playerData: { id: "a" } }] }, "response");
    expect(rows.map((row) => row.uid)).toEqual(["a", "a#1"]);
  });

  test("reward band ends become sorted, unique cut-offs", () => {
    const challenge = {
      challengeMusicId: "1", musicId: "100109", rankingEnabled: true, collectStatus: "collecting" as const,
      rewardBands: [{ rankStart: 11, rankEnd: 100 }, { rankStart: 1, rankEnd: 1 }, { rankStart: 4, rankEnd: 10 }, { rankStart: 4, rankEnd: 10 }],
    };
    expect(rewardBoundaries(challenge)).toEqual([1, 10, 100]);
    expect(challengeReadable(challenge)).toBe(true);
    expect(challengeReadable({ ...challenge, collectStatus: "pending" })).toBe(false);
  });

  test("a disabled point ranking does not hide the event's challenge songs", () => {
    const event = { eventId: "1", startAt: 0, endAt: 1, eventStatus: "nowOn" as const, collectStatus: "disabled" as const, rankingDisabled: true, pointRanking: { enabled: false, collectStatus: "disabled" as const } };
    expect(hasPointRanking(event)).toBe(false);
    expect(pointRankingReadable(event)).toBe(false);
    expect(hasPointRanking({ ...event, pointRanking: { enabled: true, collectStatus: "collecting" } })).toBe(true);
  });

  test("the event-level total board is readable on the same states as a song board", () => {
    const board = { rankingEnabled: true, collectStatus: "collecting" as const };
    expect(totalRankingReadable(board)).toBe(true);
    expect(totalRankingReadable({ ...board, collectStatus: "archived" })).toBe(true);
    expect(totalRankingReadable({ ...board, collectStatus: "pending" })).toBe(false);
    expect(totalRankingReadable({ ...board, collectStatus: "disabled" })).toBe(false);
    expect(totalRankingReadable({ ...board, rankingEnabled: false })).toBe(false);
    // A payload from a service that predates the board carries no `totalRanking` at all.
    expect(totalRankingReadable(undefined)).toBe(false);
  });

  test("the total board's reward bands give the same cut-offs as a song board", () => {
    expect(rewardBoundaries({ rewardBands: [{ rankStart: 1, rankEnd: 1, rewardIds: [287] }, { rankStart: 2, rankEnd: 100, rewardIds: ["288"] }] })).toEqual([1, 100]);
    expect(rewardBoundaries({})).toEqual([]);
  });

  test("tracker links keep only valid query parts", () => {
    expect(parseEventTrackerSearch("?server=jp&event=12&song=3")).toEqual({ server: "jp", event: "12", song: "3" });
    expect(parseEventTrackerSearch("?server=xx&event=abc")).toEqual({ server: null, event: null, song: null });
  });
});

describe("announcements", () => {
  test("game categories map to message keys, unknown ones to other", () => {
    expect(newsCategory("MAINTENANCE")).toBe("maintenance");
    expect(newsCategory("GACHA")).toBe("gacha");
    expect(newsCategory("SOMETHING_NEW")).toBe("other");
    expect(newsCategory(undefined)).toBe("other");
  });

  test("the dark backdrop goes into the head and leaves the doctype first", () => {
    const doc = announcementSrcdoc("<!DOCTYPE html>\n<html>\n<head>\n<style>body{color:#fff}</style></head><body><p>x</p></body></html>");
    expect(doc.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(doc.indexOf("color-scheme:dark")).toBeLessThan(doc.indexOf("body{color:#fff}"));
    expect(doc).toContain("<body><p>x</p></body>");
    expect(announcementSrcdoc("<p>x</p>").endsWith("<p>x</p>")).toBe(true);
  });

  test("the updated badge needs an opened version older than the listed one", () => {
    const item = { id: "2", lastUpdatedAt: "1790669340" };
    expect(isUpdatedSinceSeen(item, {})).toBe(false);
    expect(isUpdatedSinceSeen(item, { "2": "1790669340" })).toBe(false);
    expect(isUpdatedSinceSeen(item, { "2": "1790597820" })).toBe(true);
  });
});

describe("music ranking refresh", () => {
  const originalFetch = globalThis.fetch;

  function mockFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>) {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return handler(input, init);
    }) as typeof fetch;
    return calls;
  }

  async function failure(promise: Promise<unknown>): Promise<GameApiError> {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(GameApiError);
      return error as GameApiError;
    }
    throw new Error("expected the request to fail");
  }

  test("POSTs the Turnstile token and reads the refresh headers", async () => {
    const calls = mockFetch(() => new Response(JSON.stringify({ players: [{ score: 1000, playerData: { id: "a", name: "A" } }] }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-Fetched-At": "1700000000000",
        "X-Server-Time": "1700000001000",
        "X-Refreshing": "1",
        "X-Refresh-Cooldown": "45",
        "Cache-Control": "no-store",
      },
    }));
    try {
      const response = await refreshMusicRanking("jp", 100109, "token-abc");
      expect(calls).toHaveLength(1);
      const call = calls[0]!;
      expect(call.url).toBe(`${gameApiConfig.base}/jp/music/100109/ranking/refresh`);
      expect(call.init?.method).toBe("POST");
      expect(call.init?.headers).toMatchObject({ Accept: "application/json", "Content-Type": "application/json" });
      expect(JSON.parse(String(call.init?.body))).toEqual({ turnstileToken: "token-abc" });
      expect(response.data.players?.[0]?.score).toBe(1000);
      expect(response.fetchedAt).toBe(1_700_000_000_000);
      expect(response.serverTime).toBe(1_700_000_001_000);
      expect(response.refreshing).toBe(true);
      expect(response.refreshCooldown).toBe(45);
      expect(response.stale).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("a missing or non-positive cooldown header is null", async () => {
    mockFetch(() => new Response("{}", { status: 200, headers: { "X-Refresh-Cooldown": "0" } }));
    try {
      const response = await refreshMusicRanking("tw", 1, "token");
      expect(response.refreshing).toBe(false);
      expect(response.refreshCooldown).toBeNull();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("parses cooldown, rate limit and Turnstile errors", async () => {
    const cases = [
      { status: 429, kind: "cooldown", retryAfter: "30" },
      { status: 429, kind: "rate_limited", retryAfter: "120" },
      { status: 403, kind: "turnstile_failed", retryAfter: null },
      { status: 400, kind: "turnstile_required", retryAfter: null },
    ];
    for (const entry of cases) {
      mockFetch(() => new Response(JSON.stringify({ error: { kind: entry.kind, message: `${entry.kind} message` } }), {
        status: entry.status,
        headers: entry.retryAfter === null ? {} : { "Retry-After": entry.retryAfter },
      }));
      try {
        const error = await failure(refreshMusicRanking("jp", 100109, "stale-token"));
        expect(error.status).toBe(entry.status);
        expect(error.kind).toBe(entry.kind);
        expect(error.message).toBe(`${entry.kind} message`);
        expect(error.retryAfter).toBe(entry.retryAfter === null ? null : Number(entry.retryAfter));
      } finally {
        globalThis.fetch = originalFetch;
      }
    }
  });
});

describe("game servers", () => {
  test("default server per site language", () => {
    expect(defaultGameServer("zh-CN")).toBe("tw");
    expect(defaultGameServer("zh-TW")).toBe("tw");
    expect(defaultGameServer("ja-JP")).toBe("jp");
    expect(defaultGameServer("ko-KR")).toBe("kr");
    expect(defaultGameServer("fr-FR")).toBe("en");
  });

  test("game times are Unix seconds as strings", () => {
    expect(parseGameSeconds("1790677800")).toBe(1_790_677_800_000);
    expect(parseGameSeconds("")).toBeNull();
    expect(parseGameSeconds(undefined)).toBeNull();
  });

  test("ages never go negative when the game's clock runs ahead", () => {
    expect(formatAge(2_000_000, 1_000_000, "en-US")).toBe("now");
    expect(formatAge(0, 12 * 60_000, "en-US")).toBe("12 minutes ago");
    expect(formatAge(0, 3 * 3_600_000, "en-US")).toBe("3 hours ago");
  });
});
