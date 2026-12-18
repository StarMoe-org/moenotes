import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppTheme } from "@/components/AppTheme";
import DeckArenaControls from "@/components/deck/DeckArenaControls";
import DeckParkingPanel from "@/components/deck/DeckParkingPanel";
import DeckResult from "@/components/deck/DeckResult";
import { CORE_LOCALES } from "@/config/build-locales";
import { t } from "@/i18n";
import {
  hasActionableOrderTiming,
  hasAlternateFrameOrigin,
  parseDeckAnswer,
  timingPlanDelta,
} from "@/lib/deck/answer";
import { isValidArenaRule, resolveArenaRule } from "@/lib/deck/arena";
import { toggleLeaderSelection, toggleRequiredSelection } from "@/lib/deck/card-selection";
import { checkGekisoConstraintFeasibility } from "@/lib/deck/feasibility";
import {
  challengeEventMusicType,
  computes,
  defaultDeckGoalInput,
  effectiveAggregation,
  effectiveJustWindowPolicy,
  effectiveMinJustWindowMs,
  parseCapabilities,
  recommendationRequest,
  type DeckEvent,
} from "@/lib/deck/goals";
import {
  parkingPlan,
  parkingPlaysForDeckData,
  parkingPlaysFromRules,
  scoreRankName,
  settleEventPoints,
  settleEventReward,
} from "@/lib/deck/parking";
import { deckCapabilities, loadDeckFixture } from "./fixtures/deck";

const SAMPLE_EVENT: DeckEvent = {
  id: 50,
  name: "Test Event",
  startAt: "2026/09/01 15:00:00",
  endAt: "2026/09/09 20:59:59",
  itemId: 90,
  challengeMusics: [
    { id: 501, musicId: 1, musicType: 3 },
    { id: 502, musicId: 2, musicType: 3 },
  ],
};

describe("Gekiso timing, Arena sections and event point parking", () => {
  const caps = parseCapabilities(JSON.stringify(deckCapabilities))!;

  test("parses optional timing and event capabilities", () => {
    expect(caps).not.toBeNull();
    expect(caps?.arenaSections).toBe(true);
    expect(caps?.justWindowCoverage).toBe(true);
    expect(caps?.optimalTimingGuide).toBe(true);
    expect(caps?.gekisoTimingGuide).toBe(true);
    expect(caps?.eventParking).toBe(true);
  });

  test("forwards steady and partial skill-covered JUST window policies across Gekiso score and reward goals", () => {
    const firstMusicId = 100001;

    const partialInput = {
      ...defaultDeckGoalInput("battle"),
      musicId: firstMusicId,
      justWindowMode: "partial" as const,
      justWindowUnit: "ms" as const,
      justWindowMs: 32,
      justWindowCoveragePercent: 85,
      justWindowDurationSec: 12.5,
      justWindowContinuousSec: 6,
    };
    expect(effectiveMinJustWindowMs(partialInput)).toBe(0);
    expect(effectiveJustWindowPolicy(partialInput)).toEqual({
      minimumMs: 32,
      minCoverage: 0.85,
      minDurationMs: 12500,
      minContinuousMs: 6000,
    });
    expect(computes(caps, partialInput)).toBe(true);
    expect(computes({ ...caps, justWindowCoverage: false }, partialInput)).toBe(false);

    const reqText = recommendationRequest(partialInput, {
      event: null,
      now: Date.parse("2026-09-05T00:00:00Z"),
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
    });
    const score = JSON.parse(reqText);
    expect(score.goal.kind).toBe("battleLive");
    expect(score.goal.justWindow).toEqual(effectiveJustWindowPolicy(partialInput));
    expect(score.goal.minJustWindowMs).toBeUndefined();

    const rewardInput = {
      ...partialInput,
      goal: "eventPoints" as const,
      venue: "battleLive" as const,
      boosts: 3,
    };
    const rewardReq = recommendationRequest(rewardInput, {
      event: SAMPLE_EVENT,
      now: Date.parse("2026-09-05T00:00:00Z"),
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
    });
    const reward = JSON.parse(rewardReq);
    expect(reward.metric.kind).toBe("eventPoints");
    expect(reward.goal.justWindow).toEqual(score.goal.justWindow);
    expect(reward.goal.minJustWindowMs).toBeUndefined();

    // Off mode omits both fields even if a prior ms target sits in state.
    expect(effectiveMinJustWindowMs({ ...partialInput, justWindowMode: "off" })).toBe(0);
    expect(effectiveJustWindowPolicy({ ...partialInput, justWindowMode: "off" })).toBeNull();

    const context = { box: null, memberCatalog: new Map(), constraints: { includeMembers: [], excludeMembers: [] } };
    expect(checkGekisoConstraintFeasibility({
      ...context, justWindowPolicy: { minimumMs: 30, minCoverage: 1.2, minDurationMs: 0, minContinuousMs: 0 },
    })).toEqual({ code: "invalid_just_window_coverage" });
    expect(checkGekisoConstraintFeasibility({
      ...context, justWindowPolicy: { minimumMs: 30, minCoverage: 0.8, minDurationMs: 5000, minContinuousMs: 8000 },
    })).toEqual({ code: "invalid_just_window_coverage" });
  });

  test("serializes Arena section objectives with an expected score and a default loss bound", () => {
    const firstMusicId = 100001;

    const { rule } = resolveArenaRule({
      catalog: null,
      ruleSource: "custom",
      leagueId: 1,
      customBandId: 1,
      customMusicType: 2,
      customMissions: [1, 2, 3],
      mode: "shared",
      objective: "sections",
      maxBaseLossPercent: 4.5,
      now: Date.parse("2026-09-05T00:00:00Z"),
    });
    expect(rule).toEqual({
      bandId: 1,
      musicType: 2,
      missions: [1, 2, 3],
      mode: "shared",
      objective: "sections",
      maxBaseLoss: 0.045,
    });
    expect(isValidArenaRule(rule)).toBe(true);
    expect(isValidArenaRule({ ...rule!, maxBaseLoss: 1.5 })).toBe(false);

    const arenaInput = {
      ...defaultDeckGoalInput("arena"),
      aggregation: "maximum" as const,
      musicId: firstMusicId,
      gekisouRank: 4,
      gekisouRanks: [4, 2, 1] as const,
      arenaRule: { ...rule!, mode: "individual" as const },
      arenaSongEntries: [{ musicId: firstMusicId, difficulty: "expert" as const }],
    };
    expect(effectiveAggregation(arenaInput)).toBe("expected");
    expect(computes(caps, arenaInput)).toBe(true);
    expect(computes({ ...caps, arenaSections: false }, arenaInput)).toBe(false);
    // Section-priority Arena ignores placements, so it does not need the rank capabilities.
    expect(computes({ ...caps, gekisouRank: false, gekisouRangeRanks: false }, arenaInput)).toBe(true);
    expect(computes(
      { ...caps, gekisouRank: false },
      { ...defaultDeckGoalInput("battle"), musicId: firstMusicId, gekisouRank: 2 },
    )).toBe(false);

    const reqText = recommendationRequest(arenaInput, {
      event: null,
      now: Date.parse("2026-09-05T00:00:00Z"),
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
    });
    const request = JSON.parse(reqText);
    expect(request.goal).toMatchObject({ kind: "arenaLive", arena: arenaInput.arenaRule });
    // Section-priority search compares 1st vs 2nd place; declared placements are not part of its request.
    expect(request.goal.rank).toBe(1);
    expect(request.goal.ranks).toBeUndefined();
    expect(request.aggregation).toBeUndefined();
    const defaultLoss = JSON.parse(recommendationRequest({
      ...arenaInput,
      arenaRule: { bandId: 1, musicType: 0, missions: [0, 0, 0], mode: "individual", objective: "sections" },
    }, {
      event: null, now: 0, constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
    }));
    expect(defaultLoss.goal.arena.maxBaseLoss).toBe(0.03);
  });

  test("resolves challenge event attribute and auto-selects pinned leader in constraints", () => {
    expect(challengeEventMusicType(SAMPLE_EVENT)).toBe(3);
    expect(
      challengeEventMusicType({
        challengeMusics: [
          { id: 1, musicId: 10, musicType: 1 },
          { id: 2, musicId: 11, musicType: 2 },
        ],
      }),
    ).toBe(0);
    expect(challengeEventMusicType({ challengeMusics: [{ id: 1, musicId: 10 }] })).toBe(0);

    // Pinning an unselected or excluded card promotes it to Leader + Required.
    const pinned = toggleLeaderSelection({ leaderKey: null, required: ["c2"], excluded: ["c1", "c3"] }, "c1");
    expect(pinned).toEqual({ leaderKey: "c1", required: ["c2", "c1"], excluded: ["c3"] });

    // Unpinning Leader keeps the member selected in Required.
    const unpinned = toggleLeaderSelection(pinned, "c1");
    expect(unpinned).toEqual({ leaderKey: null, required: ["c2", "c1"], excluded: ["c3"] });

    // Removing the active Leader from Required also clears leaderKey.
    const removed = toggleRequiredSelection(pinned, "c1");
    expect(removed).toEqual({ leaderKey: null, required: ["c2"] });
  });

  test("computes exact Int32/Int64 event settlements and modular-lattice PT parking plans", () => {
    // 100 base PT, +150.00% bonus (15000 bp), 5x boost -> trunc(100 * 25000 * 5 / 10000) = 1250
    expect(settleEventPoints(100, 15000, 5)).toBe(1250);
    // Non-exact fraction floors toward zero: 103 * 12300 * 1 / 10000 = 126.69 -> 126
    expect(settleEventPoints(103, 2300, 1)).toBe(126);
    expect(settleEventReward(5, 15000, 5, 2)).toBe(64);
    expect(scoreRankName(7)).toBe("SS");

    const plays = parkingPlaysFromRules({
      route: "live",
      challenge: false,
      consumption: 3,
      bonusBp: 5000, // 1.5x
      scoreMin: 850_000,
      scoreMax: 950_000,
      basePointsByRank: new Map([
        [5, 100], // 150 PT @ 0 boost
        [6, 120], // 180 PT @ 0 boost
        [7, 150], // 225 PT @ 0 boost
      ]),
      cpByRank: new Map([[5, 20], [6, 25], [7, 30]]),
      boostRates: new Map([[0, 1], [1, 5], [2, 10], [3, 15]]),
      rankThresholds: [
        { rank: 5, required: 500_000 },
        { rank: 6, required: 700_000 },
        { rank: 7, required: 900_000 },
      ],
      includeAllBoosts: true,
    });
    expect(plays.length).toBeGreaterThan(0);

    // Exact target reachable via 225 (0b, SS) + 1125 (1b, SS) = 1350.
    const exactRes = parkingPlan(1350, plays);
    expect(exactRes.exact).not.toBeNull();
    expect(exactRes.exact!.points).toBe(1350);
    expect(exactRes.exact!.steps.reduce((s, st) => s + st.count * st.play.points, 0)).toBe(1350);

    // Unreachable target when all coin values are multiples of 15.
    const missRes = parkingPlan(1357, plays);
    expect(missRes.exact).toBeNull();
    expect(missRes.below.points).toBeLessThan(1357);
    expect(missRes.above).not.toBeNull();
    expect(missRes.above!.points).toBeGreaterThan(1357);

    // Large target exercise through the modular Dijkstra lattice branch.
    const largeTarget = 225 * 400 + 180 * 3;
    const largeRes = parkingPlan(largeTarget, plays);
    expect(largeRes.exact?.points).toBe(largeTarget);

    const { data } = loadDeckFixture();
    data.master.MasterEvent = {
      columns: ["_id", "_eventType", "_startAt", "_endAt", "_liveEventPointGroup", "_liveEventRewardGroup", "_eventItemId"],
      rows: [[50, 1, "2026/09/01 15:00:00", "2026/09/09 20:59:59", 1, 1, 90]],
    };
    data.master.MasterLiveEventPoint = {
      columns: ["_id", "_group", "_scoreRank", "_value"],
      rows: [
        [1, 1, 2, 100],
        [2, 1, 3, 120],
        [3, 1, 4, 140],
        [4, 1, 5, 160],
        [5, 1, 6, 180],
        [6, 1, 7, 200],
      ],
    };
    const dataPlays = parkingPlaysForDeckData(data, {
      eventId: 50,
      songId: 100001,
      route: "live",
      challenge: false,
      consumption: 1,
      bonusBp: 2000,
      scoreMin: 500_000,
      scoreMax: 1_500_000,
      includeAllBoosts: true,
    });
    expect(dataPlays.length).toBeGreaterThan(0);
  });

  test("parses and renders optimal timing, Gekiso guide, partial JUST window, Arena sections, and Parking across all 5 core locales", () => {
    const raw = {
      format: "ournotes-deck.account-recommendation/1",
      final: true,
      status: "ok",
      missing: [],
      errors: [],
      result: {
        phase: "done",
        elapsedMs: 38,
        optimality: { proven: false, lowerBound: 1280000, upperBound: null, fraction: null },
        account: { cards: { coversAllOwnedCards: true } },
        metric: { kind: "score" },
        aggregation: "expected",
        goal: { kind: "arenaLive" },
        exitReason: "completed",
        teams: [
          {
            rank: 1,
            rankCertified: false,
            leader: { member: 51, snap: 76 },
            others: [
              { member: 52, snap: null },
              { member: 53, snap: null },
              { member: 54, snap: null },
              { member: 55, snap: null },
            ],
            power: 280000,
            bonusPercent: 140,
            value: { score: 1280000, exact: null, interval: null, payoff: null },
            orders: {
              count: 120,
              min: { score: 1210000, order: [51, 52, 53, 54, 55] },
              median: { score: 1250000, order: [51, 52, 53, 54, 55] },
              max: { score: 1295000, order: [51, 52, 53, 54, 55] },
            },
            bestOrder: { score: 1295000, order: [51, 52, 53, 54, 55] },
            sectionPerformance: {
              versus: false,
              sampled: false,
              ranges: [0.92, 0.85, 0.96],
              baseMean: 1180000,
              referenceBaseMean: 1200000,
              bonusMean: 100000,
              totalMean: 1280000,
              maxBaseLoss: 0.03,
              allWin: 0.75,
            },
            justWindow: {
              beforeMs: 25,
              afterMs: 30,
              meetsTarget: true,
              coverage: {
                targetMs: 35,
                plays: 120,
                ranges: [
                  { notes: 80, coveredNotes: 72, minimumCoveredNotes: 68, coverage: 0.9, minimumCoverage: 0.85, durationMs: 14000, coveredMs: 12600, minimumCoveredMs: 12000, longestMs: 9000, minimumLongestMs: 8500, peakMs: 40, minimumPeakMs: 38 },
                  { notes: 90, coveredNotes: 81, minimumCoveredNotes: 76, coverage: 0.9, minimumCoverage: 0.844, durationMs: 15000, coveredMs: 13200, minimumCoveredMs: 12400, longestMs: 9500, minimumLongestMs: 8800, peakMs: 40, minimumPeakMs: 38 },
                  { notes: 100, coveredNotes: 92, minimumCoveredNotes: 88, coverage: 0.92, minimumCoverage: 0.88, durationMs: 16000, coveredMs: 14500, minimumCoveredMs: 13800, longestMs: 10200, minimumLongestMs: 9600, peakMs: 42, minimumPeakMs: 40 },
                ],
              },
            },
            timing: {
              order: [51, 52, 53, 54, 55],
              score: 1295000,
              planBaseScore: 1294000,
              frameOriginMs: 8.33,
              best: 1302500,
              worst: 1288000,
              optimal: 1302500,
              guideAvailable: true,
              planIsOptimal: true,
              advanceMs: 17,
              windows: [
                {
                  event: 1,
                  member: 52,
                  startMs: 15000,
                  endMs: 21000,
                  unit: 5,
                  notes: [15500, 16800, 18200],
                  steps: [
                    {
                      step: 1,
                      timeMs: 16800,
                      notes: 2,
                      noteIndices: [42, 43],
                      noteTimesMs: [16800, 16800],
                      inputTimesMs: [16783, 16783],
                      inputKinds: ["flick", "hit"],
                      deliveryTimesMs: [16800, 16800],
                      gain: 8500,
                    },
                  ],
                },
              ],
            },
            gekisoGuide: {
              order: [51, 52, 53, 54, 55],
              frameRate: 60,
              score: 1295000,
              best: 1304000,
              actions: [
                {
                  kind: "skill",
                  event: 2,
                  member: 53,
                  range: 1,
                  timeMs: 42150,
                  noteIndices: [120, 121],
                  noteTimesMs: [42150, 42150],
                  inputTimesMs: [42130, 42130],
                  included: true,
                  gain: 9000,
                  comboGain: 2,
                },
              ],
            },
            parking: {
              plays: [{ rank: 7, points: 225, scoreMin: 900000, scoreMax: 1500000, boosts: 0, cpCost: 0, cpGain: 30 }],
              allBoostPlays: [
                { rank: 7, points: 225, scoreMin: 900000, scoreMax: 1500000, boosts: 0, cpCost: 0, cpGain: 30 },
                { rank: 7, points: 1125, scoreMin: 900000, scoreMax: 1500000, boosts: 1, cpCost: 0, cpGain: 150 },
              ],
            },
            layout: { members: [52, 53, 51, 54, 55], snaps: [null, null, 76, null, null] },
          },
        ],
      },
    };

    const parsed = parseDeckAnswer(JSON.stringify(raw));
    const team = parsed.result!.teams[0]!;
    expect(timingPlanDelta(team.timing!)).toBe(8500);
    expect(hasAlternateFrameOrigin(team.timing!)).toBe(true);
    expect(hasActionableOrderTiming(team.timing)).toBe(true);
    expect(team.timing?.planIsOptimal).toBe(true);
    expect(team.timing?.windows[0]?.steps[0]?.inputKinds).toEqual(["flick", "hit"]);
    expect(team.gekisoGuide?.actions.length).toBe(1);
    expect(team.justWindow?.coverage?.ranges.length).toBe(3);
    expect(team.sectionPerformance?.ranges).toEqual([0.92, 0.85, 0.96]);
    expect(team.parking?.allBoostPlays?.length).toBe(2);

    for (const locale of CORE_LOCALES) {
      const html = renderToStaticMarkup(
        <AppTheme>
          <DeckResult
            locale={locale}
            job={{ status: "done", key: "parking", answer: parsed, rate: null, stopped: false }}
            box={null}
            catalog={{ members: [], snaps: [] }}
            goal="arena"
            rateBasis={null}
            stale={false}
            timeLimit={60}
            linked={false}
            busy={false}
            onStop={() => {}}
            onRerun={() => {}}
            onEditCard={() => {}}
            onPlayer={() => {}}
            onAnswerAll={() => {}}
          />
          <DeckParkingPanel locale={locale} parking={team.parking!} />
          <DeckArenaControls
            locale={locale}
            catalog={{ seasons: [], leagues: [{ id: 1, bandId: 1 }], regulations: [] }}
            period={{ season: null, regulation: null, nextAt: null }}
            rule={{ bandId: 1, musicType: 0, missions: [0, 0, 0], mode: "shared", objective: "sections", maxBaseLoss: 0.03 }}
            ruleSource="custom"
            leagueId={1}
            customBandId={1}
            customMusicType={0}
            customMissions={[0, 0, 0]}
            mode="shared"
            canChooseMode
            objective="sections"
            maxBaseLossPercent={3}
            canChooseObjective
            allSongs={false}
            entries={[]}
            eligibleSongs={[]}
            bandNames={new Map([[1, "MyGO!!!!!"]])}
            formatEnd={(d) => d}
            onRuleSourceChange={() => {}}
            onLeagueChange={() => {}}
            onCustomBandChange={() => {}}
            onCustomMusicTypeChange={() => {}}
            onCustomMissionChange={() => {}}
            onModeChange={() => {}}
            onObjectiveChange={() => {}}
            onMaxBaseLossPercentChange={() => {}}
            onEntriesChange={() => {}}
            onOpenSongPicker={() => {}}
          />
        </AppTheme>,
      );
      expect(html).toContain("deck-section-performance");
      expect(html).toContain("deck-just-window");
      expect(html).toContain("deck-gekiso-guide");
      expect(html).toContain("deck-parking-panel");
      expect(html).toContain("+8.3");
      expect(html).toContain("92.0%");
      expect(html).toContain(t(locale, "deckWorkspace.solver.sectionSummaryTitle"));
      if (locale === "zh-CN") expect(html).toContain("激奏舞台区间表现");
      if (locale === "zh-TW") expect(html).toContain("激奏舞台區間表現");
    }
  });
});
