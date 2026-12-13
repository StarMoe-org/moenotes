import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import DeckResult from "../src/components/deck/DeckResult";
import DeckArenaControls from "../src/components/deck/DeckArenaControls";
import DeckGoalConditions from "../src/components/deck/DeckGoalConditions";
import DeckWorkspace from "../src/components/deck/DeckWorkspace";
import { GameSaveBanner, StarMoeBoxSaveNotice } from "../src/components/box/GameSave";
import { AppTheme } from "../src/components/AppTheme";
import { STARMOE_BOX_APP } from "../src/config/account";
import {
  activeSongRules, arenaPeriod, arenaSongMatchesBand, effectiveArenaSongRule, isValidArenaRule, isValidSongRules, resolveArenaRule,
  type DeckArenaCatalog, type DeckArenaRule,
} from "../src/lib/deck/arena";
import {
  computes, defaultDeckGoalInput, goalGap, parseCapabilities, recommendationRequest, type DeckGoalInput,
} from "../src/lib/deck/goals";
import { deckDataGap } from "../src/lib/deck/data-coverage";
import type { DeckDataCatalog } from "../src/lib/deck/worker-protocol";
import { parseGameSave } from "../src/lib/box/game-save";
import { parseDeckAnswer } from "../src/lib/deck/answer";
import { parseMasterDate } from "../src/lib/schedule";
import { deckCapabilities } from "./fixtures/deck";

const SAMPLE_CATALOG: DeckArenaCatalog = {
  seasons: [
    { id: 1, name: "第1赛季", startAt: "2026/10/28 0:00:00", endAt: "2026/11/28 14:59:58" },
  ],
  leagues: [
    { id: 1, bandId: 1 },
    { id: 2, bandId: 2 },
    { id: 3, bandId: 3 },
    { id: 4, bandId: 4 },
    { id: 5, bandId: 5 },
  ],
  regulations: [
    {
      id: 1, seasonId: 1, leagueId: 1, musicType: 0, missions: [2, 2, 2],
      startAt: "2026/10/28 0:00:00", endAt: "2026/11/04 14:59:59",
    },
    {
      id: 2, seasonId: 1, leagueId: 1, musicType: 3, missions: [1, 3, 1],
      startAt: "2026/11/04 15:00:00", endAt: "2026/11/11 14:59:59",
    },
  ],
};

describe("1.1.0.100 Gekiso Arena schedule and regulations", () => {
  test("resolves active JST regulations, nextAt boundaries, and custom rule overrides", () => {
    const beforeSeason = parseMasterDate("2026/10/27 23:00:00")!;
    const pre = arenaPeriod(SAMPLE_CATALOG, 1, beforeSeason);
    expect(pre.season).toBeNull();
    expect(pre.regulation).toBeNull();
    expect(pre.nextAt).toBe(parseMasterDate("2026/10/28 0:00:00"));

    const duringReg1 = parseMasterDate("2026/10/28 12:00:00")!;
    const auto1 = resolveArenaRule({
      catalog: SAMPLE_CATALOG,
      ruleSource: "auto",
      leagueId: 1,
      customBandId: 3,
      customMusicType: 2,
      customMissions: [1, 1, 1],
      mode: "shared",
      now: duringReg1,
    });
    expect(auto1.rule).toEqual({
      bandId: 1,
      musicType: 0,
      missions: [2, 2, 2],
      mode: "shared",
    });
    expect(auto1.period.nextAt).toBe(parseMasterDate("2026/11/04 15:00:00"));

    const duringReg2 = parseMasterDate("2026/11/05 12:00:00")!;
    const auto2 = resolveArenaRule({
      catalog: SAMPLE_CATALOG,
      ruleSource: "auto",
      leagueId: 1,
      customBandId: 1,
      customMusicType: 0,
      customMissions: [0, 0, 0],
      mode: "individual",
      now: duringReg2,
    });
    expect(auto2.rule).toEqual({
      bandId: 1,
      musicType: 3,
      missions: [1, 3, 1],
      mode: "individual",
    });

    const custom = resolveArenaRule({
      catalog: SAMPLE_CATALOG,
      ruleSource: "custom",
      leagueId: 1,
      customBandId: 4,
      customMusicType: 99,
      customMissions: [0, 2, 3],
      mode: "shared",
      now: beforeSeason,
    });
    expect(custom.rule).toEqual({
      bandId: 4,
      musicType: 99,
      missions: [0, 2, 3],
      mode: "shared",
    });
    expect(isValidArenaRule(custom.rule)).toBe(true);
    expect(isValidArenaRule({ bandId: 9, musicType: 0, missions: [0, 0, 0], mode: "shared" })).toBe(false);
  });

  test("matches band songs via _bandId or multi-band _bandIds, filters unreleased songs, and computes effective song rules", () => {
    const now = parseMasterDate("2026/10/28 12:00:00")!;
    expect(arenaSongMatchesBand({ bandId: 1, bandIds: [], startAt: "2026/10/01 0:00:00" }, 1, now)).toBe(true);
    expect(arenaSongMatchesBand({ bandId: 2, bandIds: [], startAt: "2026/10/01 0:00:00" }, 1, now)).toBe(false);
    expect(arenaSongMatchesBand({ bandId: 0, bandIds: [1, 3], startAt: "2026/10/01 0:00:00" }, 3, now)).toBe(true);
    expect(arenaSongMatchesBand({ bandId: 1, bandIds: [], startAt: "2026/12/01 0:00:00" }, 1, now)).toBe(false);

    const song = { musicType: 2, gekisouMissions: [1, 3, 1] };
    expect(effectiveArenaSongRule(song, { musicType: 0, missions: [0, 2, 0] }))
      .toEqual({ musicType: 2, missions: [1, 2, 1] });
    expect(effectiveArenaSongRule(song, { musicType: 99, missions: [0, 0, 0] }))
      .toEqual({ musicType: 99, missions: [1, 3, 1] });
  });
});

describe("Arena goals, placement, constraints and data coverage", () => {
  const sharedRule: DeckArenaRule = { bandId: 1, musicType: 0, missions: [2, 2, 2], mode: "shared" };
  const individualRule: DeckArenaRule = { bandId: 1, musicType: 2, missions: [1, 3, 1], mode: "individual" };

  test("builds shared and individual Arena recommendation requests, Gekisou placement, leader and noSnaps", () => {
    const base = defaultDeckGoalInput("arena");
    expect(goalGap({ ...base, arenaRule: null, arenaSongEntries: [{ musicId: 101, difficulty: "expert" }] }, null)).toBe("arenaSchedule");
    expect(goalGap({ ...base, arenaRule: sharedRule, arenaSongEntries: [] }, null)).toBe("arenaSong");

    const sharedInput: DeckGoalInput = {
      ...base,
      arenaRule: sharedRule,
      arenaSongEntries: [
        { musicId: 101, difficulty: "expert" },
        { musicId: 102, difficulty: "hard" },
      ],
      gekisouRank: 3,
      aggregation: "maximum",
    };
    expect(goalGap(sharedInput, null)).toBeNull();
    expect(computes(deckCapabilities, sharedInput)).toBe(true);

    const sharedReq = JSON.parse(recommendationRequest(sharedInput, {
      event: null,
      now: 1_760_000_000_000,
      constraints: { leader: "1001", includeMembers: ["1001", "1002"], excludeMembers: [], excludeSnaps: [], noSnaps: true },
    }));
    expect(sharedReq.aggregation).toBeUndefined();
    expect(sharedReq.goal).toMatchObject({
      kind: "arenaLive",
      rank: 3,
      arena: sharedRule,
      songs: [
        { musicId: 101, difficulty: "expert" },
        { musicId: 102, difficulty: "hard" },
      ],
    });
    expect(sharedReq.constraints).toEqual({
      leader: 1001,
      includeMembers: [1001, 1002],
      excludeMembers: [],
      excludeSnaps: [],
      noSnaps: true,
    });

    const allSongsInput: DeckGoalInput = {
      ...base,
      allSongs: true,
      difficulty: "expert",
      arenaRule: individualRule,
      arenaSongEntries: [],
    };
    const allSongsReq = JSON.parse(recommendationRequest(allSongsInput, {
      event: null,
      now: 1_760_000_000_000,
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
    }, {
      songScope: { field: "musicIds", ids: [101, 102] },
    }));
    expect(allSongsReq.goal).toMatchObject({
      kind: "arenaLive",
      rank: 1,
      arena: individualRule,
      difficulty: "expert",
      musicIds: [101, 102],
    });
  });

  test("applies Arena mission overrides when checking LUCK and Great conversion data coverage", () => {
    const catalog: DeckDataCatalog = {
      eventIds: [],
      eventItemRewards: [],
      musics: [
        { id: 101, difficulties: ["expert"], hasLuck: false },
        { id: 102, difficulties: ["expert"], hasLuck: true },
      ],
      challengeMusics: [],
      arenaMusics: [],
    };
    const base = defaultDeckGoalInput("arena");
    const tripleLuckInput: DeckGoalInput = {
      ...base,
      arenaRule: sharedRule,
      arenaSongEntries: [{ musicId: 101, difficulty: "expert" }],
      greatPercent: 10,
    };
    const noLuckGreatCap = { luckMissions: true, luckGreatConversions: false };
    expect(deckDataGap(tripleLuckInput, null, catalog, [], { luckMissions: false, luckGreatConversions: false })).toBe("luck");
    expect(deckDataGap(tripleLuckInput, null, catalog, [], noLuckGreatCap)).toBe("luckGreat");
    expect(deckDataGap(tripleLuckInput, null, catalog, [], deckCapabilities)).toBeNull();

    // Song 102 has LUCK natively, but [1, 3, 1] overrides every slot to non-LUCK -> allows Great > 0 even without LUCK support!
    const nonLuckOverrideInput: DeckGoalInput = {
      ...base,
      arenaRule: individualRule,
      arenaSongEntries: [{ musicId: 102, difficulty: "expert" }],
      greatPercent: 10,
    };
    expect(deckDataGap(nonLuckOverrideInput, null, catalog, [], { luckMissions: false, luckGreatConversions: false })).toBeNull();
  });
});

describe("Shared Arena aggregate answer parsing and UI rendering", () => {
  test("parses shared Arena aggregate song breakdown and renders DeckResult + DeckArenaControls", () => {
    const raw = JSON.stringify({
      format: "ournotes-deck.account-recommendation/1",
      final: true,
      status: "ok",
      result: {
        goal: { kind: "arenaLive" },
        metric: { kind: "score" },
        aggregation: "expected",
        phase: "done",
        elapsedMs: 42,
        optimality: { proven: true },
        teams: [{
          rank: 1,
          rankCertified: true,
          leader: { member: 1, snap: null },
          others: [2, 3, 4, 5].map(member => ({ member, snap: null })),
          power: 250000,
          value: { score: 1500000, payoff: null },
          orders: null,
          layout: { members: [1, 2, 3, 4, 5], snaps: [null, null, null, null, null] },
          aggregate: {
            kind: "mean",
            songs: [
              { song: { musicId: 101, difficulty: "expert" }, power: 250000, mean: 1520000, min: 1490000, median: 1520000, max: 1550000 },
              { song: { musicId: 102, difficulty: "hard" }, power: 250000, mean: 1480000, min: 1450000, median: 1480000, max: 1510000 },
            ],
          },
        }],
      },
    });
    const answer = parseDeckAnswer(raw);
    expect(answer.result?.teams[0]?.aggregate?.songs).toHaveLength(2);

    const html = renderToStaticMarkup(
      <DeckResult
        locale="en-US"
        goal="arena"
        rateBasis={null}
        stale={false}
        timeLimit={30}
        box={null}
        catalog={{ members: [], snaps: [] }}
        songNames={{ 101: "Ringing Bloom", 102: "FIRE BIRD" }}
        linked={false}
        busy={false}
        job={{ status: "done", key: "arena-shared", answer, rate: null, stopped: false }}
        onStop={() => {}}
        onRerun={() => {}}
        onEditCard={() => {}}
        onPlayer={() => {}}
        onAnswerAll={() => {}}
      />,
    );
    expect(html).toContain("Shared song pool breakdown");
    expect(html).toContain("Ringing Bloom");
    expect(html).toContain("FIRE BIRD");

    const now = parseMasterDate("2026/10/28 12:00:00")!;
    const resolved = resolveArenaRule({
      catalog: SAMPLE_CATALOG,
      ruleSource: "auto",
      leagueId: 1,
      customBandId: 1,
      customMusicType: 0,
      customMissions: [0, 0, 0],
      mode: "shared",
      now,
    });
    const controlsHtml = renderToStaticMarkup(
      <DeckArenaControls
        locale="zh-CN"
        catalog={SAMPLE_CATALOG}
        period={resolved.period}
        rule={resolved.rule}
        ruleSource="auto"
        leagueId={1}
        customBandId={1}
        customMusicType={0}
        customMissions={[0, 0, 0]}
        mode="shared"
        canChooseMode
        allSongs={false}
        entries={[{ musicId: 101, difficulty: "expert" }]}
        eligibleSongs={[{
          id: 101,
          title: "ときめきエクスペリエンス！",
          jacketUrl: "/j.png",
          bandId: 1,
          bandIds: [],
          bandName: "Poppin'Party",
          musicType: 1,
          startAt: "2026/01/01 0:00:00",
          gekisouMissions: [1, 1, 1],
          difficulties: [{ difficulty: "expert", level: 25 }],
        } as never]}
        bandNames={new Map([[1, "Poppin'Party"]])}
        formatEnd={end => end}
        onRuleSourceChange={() => {}}
        onLeagueChange={() => {}}
        onCustomBandChange={() => {}}
        onCustomMusicTypeChange={() => {}}
        onCustomMissionChange={() => {}}
        onModeChange={() => {}}
        onEntriesChange={() => {}}
        onOpenSongPicker={() => {}}
      />,
    );
    expect(controlsHtml).toContain("激奏舞台规则来源");
    expect(controlsHtml).toContain("LUCK / LUCK / LUCK");
    expect(controlsHtml).toContain("5 曲共用一队");
    expect(controlsHtml).toContain("候选曲池（1/5）");
    expect(controlsHtml).toContain("ときめきエクスペリエンス！");
  });
});

describe("Song rule overrides and cross-song means", () => {
  test("checks supported goals and serializes song rules and scopes", () => {
    const caps = parseCapabilities(JSON.stringify(deckCapabilities))!;
    expect(caps.songRules).toBe(true);
    expect(caps.crossSongMean).toBe(true);

    expect(isValidSongRules({ musicType: 99, missions: [1, 2, 3] })).toBe(true);
    expect(isValidSongRules({ musicType: 6, missions: [0, 0, 0] })).toBe(false);
    expect(activeSongRules({ musicType: 0, missions: [0, 0, 0] }, true)).toBeUndefined();
    expect(activeSongRules({ musicType: 0, missions: [1, 2, 3] }, false)).toBeUndefined();
    expect(activeSongRules({ musicType: 3, missions: [1, 2, 3] }, false)).toEqual({ musicType: 3, missions: [0, 0, 0] });
    expect(activeSongRules({ musicType: 3, missions: [1, 2, 3] }, true)).toEqual({ musicType: 3, missions: [1, 2, 3] });

    const battleGoal: DeckGoalInput = {
      ...defaultDeckGoalInput("battle"),
      musicId: 100001,
      difficulty: "expert",
      songRules: { musicType: 99, missions: [1, 2, 3] },
    };
    expect(computes(caps, battleGoal)).toBe(true);
    expect(computes({ ...caps, songRules: false }, battleGoal)).toBe(false);
    const battleReqJson = recommendationRequest(battleGoal, {
      event: null,
      now: Date.now(),
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
    });
    expect(JSON.parse(battleReqJson).goal.songRules).toEqual({ musicType: 99, missions: [1, 2, 3] });

    const freeMeanGoal: DeckGoalInput = {
      ...defaultDeckGoalInput("free"),
      allSongs: true,
      multiSongMode: "mean",
      difficulty: "expert",
      songRules: { musicType: 2, missions: [2, 2, 2] },
    };
    expect(computes(caps, freeMeanGoal)).toBe(true);
    expect(computes({ ...caps, crossSongMean: false }, freeMeanGoal)).toBe(false);
    const freeMeanReqJson = recommendationRequest(
      freeMeanGoal,
      {
        event: null,
        now: Date.now(),
        constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
      },
      { songScope: { field: "musicIds", ids: [100001, 100002] } },
    );
    expect(JSON.parse(freeMeanReqJson).goal).toMatchObject({
      multiSong: "mean",
      songRules: { musicType: 2, missions: [0, 0, 0] },
      musicIds: [100001, 100002],
    });

    const conditionsHtml = renderToStaticMarkup(
      <AppTheme>
        <DeckGoalConditions locale="zh-CN" input={battleGoal} capabilities={caps} onChange={() => {}} />
      </AppTheme>,
    ).replace(/<style[^>]*>[\s\S]*?<\/style>/g, "");
    expect(conditionsHtml).not.toContain("<select");
    expect(conditionsHtml).toContain("歌曲属性");
    expect(conditionsHtml).toContain("任务 1");
    expect(conditionsHtml).toContain("COMBO");
    expect(conditionsHtml).toContain("LUCK");
    expect(conditionsHtml).toContain("JUST");
  });
});

describe("StarMoe Box 1.3.1 save-location and root notice with v0.1.5+ guidance", () => {
  test("points STARMOE_BOX_APP to the latest release and renders the root/tutorial notice on Deck & Save UI", () => {
    expect(STARMOE_BOX_APP.minRecommendedVersion).toBe("0.1.5");
    expect(STARMOE_BOX_APP.download).toBe("https://github.com/StarMoe-org/StarMoe-box/releases/latest/download/app-release.apk");
    expect(STARMOE_BOX_APP.releases).toBe("https://github.com/StarMoe-org/StarMoe-box/releases/latest");

    const zhWorkspaceHtml = renderToStaticMarkup(
      <DeckWorkspace locale="zh-CN" page="deck" servers={["jp"]} members={[]} snaps={[]} songs={[]} />,
    ).replace(/<style[^>]*>[\s\S]*?<\/style>/g, "");
    expect(zhWorkspaceHtml).toContain("Our Notes 1.3.1");
    expect(zhWorkspaceHtml).toContain("应用私有目录");
    expect(zhWorkspaceHtml).toContain("v0.1.5+");
    expect(zhWorkspaceHtml).toContain(STARMOE_BOX_APP.download);
    expect(zhWorkspaceHtml).toContain(STARMOE_BOX_APP.guide);

    const enNoticeHtml = renderToStaticMarkup(
      <AppTheme>
        <StarMoeBoxSaveNotice locale="en-US" />
      </AppTheme>,
    ).replace(/<style[^>]*>[\s\S]*?<\/style>/g, "");
    expect(enNoticeHtml).toContain("Since Our Notes 1.3.1");
    expect(enNoticeHtml).toContain("root");
    expect(enNoticeHtml).toContain("v0.1.5+");
    expect(enNoticeHtml).toContain(STARMOE_BOX_APP.guide);
    expect(enNoticeHtml).toContain('data-testid="starmoe-box-save-notice"');
    expect(enNoticeHtml).not.toContain("Got it");

    const bannerHtml = renderToStaticMarkup(
      <GameSaveBanner
        locale="zh-CN"
        link={{ server: "jp", accountId: "10000001", sha256: "a".repeat(64), uploadedAt: 1_760_000_000_000 }}
        state={{ status: "ready", save: {
          server: "jp", accountId: "10000001", sha256: "a".repeat(64),
          text: "{}", bytes: new TextEncoder().encode("{}"), player: parseGameSave("{}"),
        } }}
        derivation={null}
        list={{ access: "signed-in", saves: [], error: null, refresh: async () => [] }}
        busy={false}
        returnTo="/tools/card-box"
        onRetry={() => {}}
        onUpdate={async () => true}
        onUnlink={async () => true}
      />,
    );
    expect(bannerHtml).toContain("unable to fetch refresh token");
    expect(bannerHtml).toContain("v0.1.5+");
  });
});
