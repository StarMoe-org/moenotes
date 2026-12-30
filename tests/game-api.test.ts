import { describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { gameApiConfig } from "../src/config/game-api";
import { getArenaRankMedalUrl, resolveArenaRankByLp } from "../src/lib/arena/assets";
import { normalizeArenaCatalog, type ArenaRankStepViewModel } from "../src/lib/arena/data";
import { announcementSrcdoc, isUpdatedSinceSeen, newsCategory } from "../src/lib/game-api/announcements";
import {
  ARENA_TIER_CUTOFF_RANKS,
  arenaTierCutoffs,
  buildArenaDonutSlices,
  groupArenaRankDistribution,
  toArenaRankingRows,
  type ArenaRankDistribution,
  type DeckPowerLookup,
} from "../src/lib/game-api/arena-ranking";
import {
  GameApiError,
  fetchArenaDeckTrend,
  fetchArenaLatest,
  fetchArenaRankDistribution,
  fetchArenaRankDistributionSnapshots,
  fetchArenaSummary,
  fetchArenaTiers,
  fetchArenas,
  refreshMusicRanking,
} from "../src/lib/game-api/client";
import { challengeReadable, hasPointRanking, pointRankingReadable, rewardBoundaries, totalRankingReadable } from "../src/lib/game-api/events";
import { getArenaRankingHref, parseArenaRankingSearch, parseEventTrackerSearch } from "../src/lib/game-api/links";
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

describe("arena ranking", () => {
  const originalFetch = globalThis.fetch;

  function mockFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>) {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return handler(input, init);
    }) as typeof fetch;
    return calls;
  }

  test("arena endpoints address season and band boards", async () => {
    const calls = mockFetch((input) => {
      const url = String(input);
      const json = (body: unknown) => new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Server-Time": "1700000000000" },
      });
      if (url.endsWith("/arenas")) {
        return json({ server: "jp", arenas: [{ seasonId: "1", bandId: 2, startAt: 1, endAt: 2, countingEndAt: 3, eventStatus: "nowOn", collectStatus: "collecting" }] });
      }
      if (url.endsWith("/arenas/1/2/latest")) {
        return json({ seasonId: "1", bandId: 2, maxRank: 47871, seq: 812, updatedAt: 1795900000000, stale: false, frozen: false, parts: {}, rows: [{ rank: 1, point: 16339, part: "top" }] });
      }
      if (url.endsWith("/arenas/1/2/tiers")) {
        return json({ seasonId: "1", bandId: 2, res: "raw", base: 1, from: 1, to: 2, seq: 812, series: { "1": { t: [1], v: [16339] } }, gaps: [] });
      }
      if (url.endsWith("/arenas/1/summary")) {
        return json({ server: "jp", seasonId: "1", fetchedAt: 1795900000000, masterMaxRank: 50000, bands: [{ bandId: 2, maxRank: 47871 }] });
      }
      if (url.endsWith("/arenas/1/2/deck-trend")) {
        return json({ server: "jp", seasonId: "1", bandId: 2, fetchedAt: 1795900000000, leaders: [{ memberCardId: "1001" }], members: [], supports: [{ supportCardId: "2001" }] });
      }
      if (url.includes("/arenas/1/2/rank-distribution/snapshots")) {
        return json({
          server: "jp",
          seasonId: "1",
          bandId: 2,
          snapshots: [{ fetchedAt: 1795800000000, totalPlayers: 900, probes: 4, divisions: [{ rankId: 11, rank: 1, division: 1, minLp: 0, count: 300 }] }],
        });
      }
      if (url.endsWith("/arenas/1/2/rank-distribution")) {
        return json({ server: "jp", seasonId: "1", bandId: 2, fetchedAt: 1795900000000, totalPlayers: 1000, probes: 4, divisions: [{ rankId: 11, rank: 1, division: 1, minLp: 0, count: 300 }] });
      }
      return new Response("{}", { status: 404 });
    });
    try {
      const arenas = await fetchArenas("jp");
      expect(calls[0]!.url).toBe(`${gameApiConfig.base}/jp/arenas`);
      expect(arenas.data.arenas?.[0]?.bandId).toBe(2);

      const latest = await fetchArenaLatest("jp", 1, 2);
      expect(calls[1]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/2/latest`);
      expect(latest.data.maxRank).toBe(47871);
      expect(latest.data.rows?.[0]?.point).toBe(16339);
      expect(latest.serverTime).toBe(1_700_000_000_000);

      const tiers = await fetchArenaTiers("jp", "1", 2);
      expect(calls[2]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/2/tiers`);
      expect(tiers.data.series?.["1"]?.v).toEqual([16339]);

      const summary = await fetchArenaSummary("jp", 1);
      expect(calls[3]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/summary`);
      expect(summary.data.bands?.[0]?.maxRank).toBe(47871);

      const deckTrend = await fetchArenaDeckTrend("jp", 1, 2);
      expect(calls[4]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/2/deck-trend`);
      expect(deckTrend.data.leaders?.[0]?.memberCardId).toBe("1001");

      const distribution = await fetchArenaRankDistribution("jp", 1, 2);
      expect(calls[5]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/2/rank-distribution`);
      expect(distribution.data.totalPlayers).toBe(1000);
      expect(distribution.data.divisions?.[0]?.count).toBe(300);

      const snapshots = await fetchArenaRankDistributionSnapshots("jp", "1", 2);
      expect(calls[6]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/2/rank-distribution/snapshots`);
      expect(snapshots.data.snapshots?.[0]?.totalPlayers).toBe(900);

      const filtered = await fetchArenaRankDistributionSnapshots("jp", 1, 2, { from: 1000, to: 2000, limit: 10 });
      expect(calls[7]!.url).toBe(`${gameApiConfig.base}/jp/arenas/1/2/rank-distribution/snapshots?from=1000&to=2000&limit=10`);
      expect(filtered.data.snapshots?.length).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("arena rows keep the board's rank, LP, profile card and deck", () => {
    const rows = toArenaRankingRows({
      rows: [
        {
          rank: 1,
          point: 16339,
          part: "top",
          profile: { id: "p1", name: "A", profileId: "9001", profileCard: { name: "Card", thumbnailUrl: ["a", "b"] } },
          deck: {
            name: "Deck A",
            totalPower: 123,
            cards: [
              { slotIndex: 1, memberCard: { cardId: "1001", cardRank: 5 }, supportCard: { cardId: "2001", rank: 4 } },
              { memberCard: { cardId: "1002" } },
            ],
          },
        },
        { rank: 2, point: 16300, part: "top", dup: true, profile: { id: "p2", name: "B" }, deck: { name: "Deck B", cards: [] } },
        { rank: 2, point: 16300, part: "top", dup: true, profile: { id: "p3", name: "C" } },
        { rank: 500, point: 10000, part: "tier" },
      ],
    });
    expect(rows.map((row) => [row.rank, row.score, row.name, row.tied])).toEqual([
      [1, 16339, "A", false],
      [2, 16300, "B", true],
      [2, 16300, "C", true],
      [500, 10000, "", false],
    ]);
    expect(rows[0]).toMatchObject({
      uid: "p1",
      deckName: "Deck A",
      totalPower: 123,
      profileCard: { name: "Card", images: 2 },
      profileId: "9001",
    });
    expect(rows[0]?.cards.map((card) => card.memberCardId)).toEqual([1002, 1001]);
    expect(rows[0]?.cards[1]).toMatchObject({ slot: 1, cardRank: 5, supportCardId: 2001, supportRank: 4 });
    expect(rows[3]?.cards).toEqual([]);
  });

  test("a missing row deck can come from the optional lookup", () => {
    const rows = toArenaRankingRows(
      [{ rank: 1, point: 10, profile: { profileId: "9001" } }],
      { "9001": { name: "Lookup", cards: [{ memberCard: { cardId: "1001" } }] } },
    );
    expect(rows[0]?.deckName).toBe("Lookup");
    expect(rows[0]?.cards[0]?.memberCardId).toBe(1001);
  });

  test("arena rows use the ranking profile card endpoint when profileCard is omitted", () => {
    const rows = toArenaRankingRows({
      rows: [
        { rank: 1, point: 100, profile: { id: "p1", name: "A", profileId: "59166035144" } },
        { rank: 2, point: 90, profile: { id: "p2", name: "B", profileId: "9002", profileCard: { name: "Named", thumbnailUrl: [] } } },
        { rank: 3, point: 80, profile: { id: "p3", name: "C" } },
      ],
    });
    expect(rows[0]).toMatchObject({ profileId: "59166035144", profileCard: { name: null, images: 1 } });
    expect(rows[1]).toMatchObject({ profileId: "9002", profileCard: { name: "Named", images: 1 } });
    expect(rows[2]).toMatchObject({ profileId: null, profileCard: null });
  });

  test("arena rows rebuild total power from deck cards when the board omits it", () => {
    const power: DeckPowerLookup = {
      member: { "1001": [1000, 2000, 3000, 1, 1, 1] },
      support: { "2001": [400, 600, 800, 2] },
      memberLevels: { "1": [[10000, 10000, 10000], [10000, 10000, 10000]] },
      memberAwakes: { "1": [[0, 0, 0], [5000, 5000, 5000]] },
      memberRanks: { "1": [[0, 0, 0], [10000, 10000, 10000]] },
      supportLevels: { "2": [[5000, 5000, 5000]] },
      levelExp: { member: { "1": [0, 100] }, support: { "2": [0] } },
    };
    const cards = [
      { memberCard: { cardId: "1001", exp: 0, awakeCount: 1, cardRank: 1 }, supportCard: { cardId: "2001", exp: 0, rank: 5 } },
    ];
    const rows = toArenaRankingRows([
      { rank: 1, point: 10, profile: { id: "a" }, deck: { name: "No power", cards } },
      { rank: 2, point: 9, profile: { id: "b" }, deck: { name: "Zero power", totalPower: 0, cards } },
      { rank: 3, point: 8, profile: { id: "c" }, deck: { name: "Declared", totalPower: 123456, cards } },
    ], undefined, power);
    // 1000/2000/3000 at 100% level + 50% awake + 100% rank = 15,000; support 400/600/800 at 50% = 900.
    expect(rows.map((row) => row.totalPower)).toEqual([15900, 15900, 123456]);
    expect(rows[0]?.cards[0]).toMatchObject({ memberAwakeCount: 1 });

    const withoutPower = toArenaRankingRows([
      { rank: 1, point: 10, profile: { id: "a" }, deck: { name: "No power", cards } },
    ]);
    expect(withoutPower[0]?.totalPower).toBeNull();
  });

  test("donut slices split the circle, skip empty ranks and draw a full ring for 100%", () => {
    const slices = buildArenaDonutSlices([
      { rank: 5, count: 250, share: 0.25 },
      { rank: 4, count: 0, share: 0 },
      { rank: 3, count: 250, share: 0.25 },
      { rank: 2, count: 0, share: 0 },
      { rank: 1, count: 500, share: 0.5 },
    ]);
    expect(slices.map((slice) => [slice.rank, slice.startAngle, slice.endAngle, slice.fullCircle, slice.path !== null])).toEqual([
      [5, 0, 90, false, true],
      [4, 90, 90, false, false],
      [3, 90, 180, false, true],
      [2, 180, 180, false, false],
      [1, 180, 360, false, true],
    ]);
    expect(slices[0]?.path?.match(/A/g)).toHaveLength(2);
    expect(slices[1]?.path).toBeNull();

    const single = buildArenaDonutSlices([{ rank: 5, count: 40, share: 1 }]);
    expect(single[0]).toMatchObject({ rank: 5, count: 40, share: 1, startAngle: 0, endAngle: 360, fullCircle: true });
    expect(single[0]?.path?.match(/A/g)).toHaveLength(4);

    const empty = buildArenaDonutSlices([{ rank: 5, count: 0, share: 0 }]);
    expect(empty[0]).toMatchObject({ path: null, fullCircle: false, share: 0 });
  });

  test("tier cutoffs keep reward boundaries and ranks past 100", () => {
    const latest = {
      rows: [
        { rank: 1, point: 16339, part: "top" },
        { rank: 10, point: 15000, part: "top" },
        { rank: 50, point: 12000, part: "top" },
        { rank: 500, point: 8000, part: "tier" },
        { rank: 150, point: 9000, part: "tier" },
      ],
    };
    expect(arenaTierCutoffs(latest, [1, 10, 50, 500]).map((row) => [row.rank, row.point])).toEqual([
      [1, 16339],
      [10, 15000],
      [50, 12000],
      [150, 9000],
      [500, 8000],
    ]);
    expect(arenaTierCutoffs([], ARENA_TIER_CUTOFF_RANKS).map((row) => row.point)).toEqual(ARENA_TIER_CUTOFF_RANKS.map(() => null));
  });

  test("rank distribution groups divisions by major rank and attaches masterdata names", () => {
    const master = [
      { id: 11, name: "Bronze I", rank: 1, division: 1, lp: 0, promotionRewards: [], dailyRewards: [] },
      { id: 12, name: "Bronze II", rank: 1, division: 2, lp: 100, promotionRewards: [], dailyRewards: [] },
      { id: 51, name: "Master", rank: 5, division: 1, lp: 5000, promotionRewards: [], dailyRewards: [] },
    ];
    const distribution: ArenaRankDistribution = {
      server: "jp",
      seasonId: "1",
      bandId: 2,
      fetchedAt: 1,
      totalPlayers: 1000,
      probes: 4,
      divisions: [
        { rankId: 11, rank: 1, division: 1, minLp: 0, count: 600, rankStart: 501, rankEnd: 1000 },
        { rankId: 12, rank: 1, division: 2, minLp: 100, count: 300, rankStart: 201, rankEnd: 500 },
        { rankId: 51, rank: 5, division: 1, minLp: 5000, count: 100, rankStart: 1, rankEnd: 100 },
      ],
    };
    const groups = groupArenaRankDistribution(distribution, master);
    expect(groups.map((group) => [group.rank, group.name, group.count, group.share])).toEqual([
      [5, "Master", 100, 0.1],
      [1, "Bronze II", 900, 0.9],
    ]);
    expect(groups[1]?.divisions.map((division) => [division.name, division.minLp, division.rankStart, division.rankEnd])).toEqual([
      ["Bronze II", 100, 201, 500],
      ["Bronze I", 0, 501, 1000],
    ]);
    expect(groups[0]?.divisions[0]).toMatchObject({ masterLp: 5000, name: "Master" });
  });

  test("official arena rank medals map ranks 1 through 7 and ignore unknown ranks", () => {
    const api = assetConfig.api;
    const slugs = ["beginner", "bronze", "silver", "gold", "platinum", "diamond", "dream"];
    slugs.forEach((slug, index) => {
      expect(getArenaRankMedalUrl(index + 1, "en-US"))
        .toBe(`${api}/en/Effect/GekisouArena/Texture/Medal/rank_${slug}/rank_${slug}.webp`);
    });
    expect(getArenaRankMedalUrl(0, "en-US")).toBeNull();
    expect(getArenaRankMedalUrl(8, "en-US")).toBeNull();
  });

  test("resolveArenaRankByLp picks the highest rank step at or below the LP", () => {
    const ranks: ArenaRankStepViewModel[] = [
      { id: 11, name: "Bronze 1", rank: 1, division: 1, lp: 0, promotionRewards: [], dailyRewards: [] },
      { id: 12, name: "Bronze 2", rank: 1, division: 2, lp: 10, promotionRewards: [], dailyRewards: [] },
      { id: 41, name: "Gold 1", rank: 4, division: 1, lp: 4155, promotionRewards: [], dailyRewards: [] },
      { id: 51, name: "Platinum 1", rank: 5, division: 1, lp: 7755, promotionRewards: [], dailyRewards: [] },
    ];
    expect(resolveArenaRankByLp(ranks, 0)?.id).toBe(11);
    expect(resolveArenaRankByLp(ranks, 10)?.id).toBe(12);
    expect(resolveArenaRankByLp(ranks, 4155)?.id).toBe(41);
    expect(resolveArenaRankByLp(ranks, 7754)?.id).toBe(41);
    expect(resolveArenaRankByLp(ranks, 7755)?.id).toBe(51);
    expect(resolveArenaRankByLp(ranks, 120000)?.id).toBe(51);
    expect(resolveArenaRankByLp(ranks, -1)).toBeNull();
  });

  test("rank distribution strips division suffixes for major names and computes division LP ranges", () => {
    const master: ArenaRankStepViewModel[] = [
      { id: 51, name: "白金4", rank: 5, division: 4, lp: 7755, promotionRewards: [], dailyRewards: [] },
      { id: 52, name: "白金3", rank: 5, division: 3, lp: 6355, promotionRewards: [], dailyRewards: [] },
      { id: 41, name: "Platinum 4", rank: 4, division: 4, lp: 4155, promotionRewards: [], dailyRewards: [] },
    ];
    const distribution: ArenaRankDistribution = {
      server: "jp",
      seasonId: "1",
      bandId: 2,
      fetchedAt: 1,
      totalPlayers: 100,
      probes: 2,
      divisions: [
        { rankId: 51, rank: 5, division: 4, minLp: 7755, count: 10 },
        { rankId: 52, rank: 5, division: 3, minLp: 6355, count: 20 },
        { rankId: 41, rank: 4, division: 4, minLp: 4155, count: 30 },
      ],
    };
    const groups = groupArenaRankDistribution(distribution, master);
    expect(groups.map((group) => [group.rank, group.name, group.minLp])).toEqual([
      [5, "白金", 6355],
      [4, "Platinum", 4155],
    ]);
    expect(groups[0]!.divisions.map((division) => [division.name, division.minLp, division.maxLp])).toEqual([
      ["白金4", 7755, null],
      ["白金3", 6355, 7754],
    ]);
    expect(groups[1]!.divisions[0]).toMatchObject({ name: "Platinum 4", minLp: 4155, maxLp: 6354 });
  });

  test("arena ranking links keep valid query parts", () => {
    expect(getArenaRankingHref("en-US", { server: "jp", season: 2, band: 3 })).toBe("/en/tools/arena-ranking?server=jp&season=2&band=3");
    expect(getArenaRankingHref("en-US")).toBe("/en/tools/arena-ranking");
    expect(parseArenaRankingSearch("?server=jp&season=2&band=3")).toEqual({ server: "jp", season: 2, band: 3 });
    expect(parseArenaRankingSearch("?server=xx&season=abc&band=-1")).toEqual({ server: null, season: null, band: null });
    expect(parseArenaRankingSearch("?season=1&band=0")).toEqual({ server: null, season: 1, band: null });
  });

  test("MasterArenaRankingReward rows group per league and fall back to the shared bands", () => {
    const resolveReward = ({ resourceId, resourceCount }: { resourceId: number; resourceCount: number }) => ({
      kind: "item" as const,
      id: resourceId,
      count: resourceCount,
      name: `Item ${resourceId}`,
      imageUrl: "",
    });
    const base = {
      seasons: [{ id: 1, nameTextId: "s", startAt: "2026-10-01 12:00:00", endAt: "2026-10-31 20:59:59" }],
      regulations: [],
      ranks: [],
      dailyRewards: [],
      seasonRewards: [],
      promotionRewards: [],
      bands: [],
      songs: [],
      texts: [],
      resolveReward,
      locale: "en-US" as const,
    };
    const catalog = normalizeArenaCatalog({
      ...base,
      leagues: [{ id: 1, bandId: 2 }],
      rankingRewards: [
        { id: 1, leagueId: 0, rankStart: 1, rankEnd: 1, resourceType: 1, resourceId: 50, resourceCount: 10 },
        { id: 2, leagueId: 0, rankStart: 2, rankEnd: 10, resourceType: 1, resourceId: 50, resourceCount: 5 },
        { id: 3, leagueId: 1, rankStart: 1, rankEnd: 1, resourceType: 1, resourceId: 50, resourceCount: 20 },
        { id: 4, leagueId: 1, rankStart: 2, rankEnd: 100, resourceType: 1, resourceId: 50, resourceCount: 10 },
      ],
    });
    const season = catalog.seasons[0]!;
    expect(season.rankingRewards.map((group) => group.leagueId)).toEqual([0, 1]);
    expect(season.rankingRewards[0]?.cutoffs).toEqual([1, 10]);
    expect(season.rankingRewards[1]?.cutoffs).toEqual([1, 100]);
    expect(season.leagues[0]?.rankingCutoffs).toEqual([1, 100]);
    expect(season.leagues[0]?.rankingRewards[0]?.rewards[0]?.count).toBe(20);

    const fallback = normalizeArenaCatalog({
      ...base,
      leagues: [{ id: 7, bandId: 2 }],
      rankingRewards: [
        { id: 1, leagueId: 0, rankStart: 1, rankEnd: 50, resourceType: 1, resourceId: 1, resourceCount: 1 },
      ],
    });
    expect(fallback.seasons[0]?.leagues[0]?.rankingCutoffs).toEqual([50]);
    expect(fallback.seasons[0]?.leagues[0]?.rankingRewards[0]?.rankEnd).toBe(50);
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
