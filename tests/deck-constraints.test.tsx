import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppTheme } from "@/components/AppTheme";
import DeckResult from "@/components/deck/DeckResult";
import { createBox, createCard, type CardBox } from "@/lib/box/model";
import { parseDeckAnswer } from "@/lib/deck/answer";
import { reconcileCardSelections } from "@/lib/deck/card-selection";
import { checkGekisoConstraintFeasibility, MAX_GEKISO_COUNT } from "@/lib/deck/feasibility";
import {
  computes,
  defaultDeckGoalInput,
  effectiveMinJustWindowMs,
  parseCapabilities,
  recommendationRequest,
  type DeckEvent,
} from "@/lib/deck/goals";
import { buildTheoreticalMaxBox } from "@/lib/deck/theoretical-box";
import { deckCapabilities, deckSaveTables } from "./fixtures/deck";

const SAMPLE_EVENT: DeckEvent = {
  id: 50,
  name: "Test Event",
  startAt: "2026/09/01 15:00:00",
  endAt: "2026/09/09 20:59:59",
  itemId: 90,
  challengeMusics: [],
};

describe("Timing results, card selection and Gekiso constraints", () => {
  test("OrderTimingPanel computes planDelta against nominal score, formats dynamic advanceMs, and handles guideAvailable=false", () => {
    const rawAnswer = {
      format: "ournotes-deck.account-recommendation/1",
      final: true,
      status: "ok",
      missing: [],
      errors: [],
      result: {
        phase: "done",
        elapsedMs: 42,
        optimality: { proven: true, lowerBound: 1050000, upperBound: 1050000, fraction: null },
        account: { cards: { coversAllOwnedCards: true } },
        metric: { kind: "score" },
        aggregation: "maximum",
        goal: { kind: "freeLive" },
        exitReason: "complete",
        teams: [
          {
            rank: 1,
            rankCertified: true,
            leader: { member: 51, snap: 76 },
            others: [
              { member: 52, snap: null },
              { member: 53, snap: null },
              { member: 54, snap: null },
              { member: 55, snap: null },
            ],
            power: 250000,
            value: { score: 1050000, exact: { numerator: "1050000", denominator: "1" }, interval: null, payoff: null },
            orders: null,
            bestOrder: { score: 1050000, order: [51, 52, 53, 54, 55] },
            timing: {
              order: [51, 52, 53, 54, 55],
              worst: 990000,
              score: 1000000,
              best: 1035000,
              optimal: 1050000,
              guideAvailable: true,
              advanceMs: 9,
              windows: [
                {
                  event: 0,
                  member: 51,
                  startMs: 12000,
                  endMs: 17000,
                  unit: 20,
                  notes: [12500, 13000],
                  steps: [{ step: 1, timeMs: 13000, notes: 1, noteIndices: [14], gain: 35000 }],
                },
              ],
            },
            layout: { members: [52, 53, 51, 54, 55], snaps: [null, null, 76, null, null] },
          },
        ],
      },
    };
    const parsed = parseDeckAnswer(JSON.stringify(rawAnswer));
    expect(parsed.result?.teams[0]?.timing?.advanceMs).toBe(9);
    expect(parsed.result?.teams[0]?.timing?.guideAvailable).toBe(true);

    const html120Hz = renderToStaticMarkup(
      <AppTheme>
        <DeckResult
          locale="zh-CN"
          job={{ status: "done", key: "k1", answer: parsed, rate: null, stopped: false }}
          goal="free"
          rateBasis={null}
          stale={false}
          timeLimit={60}
          box={null}
          catalog={{ members: [], snaps: [] }}
          linked={false}
          busy={false}
          onStop={() => {}}
          onRerun={() => {}}
          songNames={{}}
          onEditCard={() => {}}
          onPlayer={() => {}}
          onAnswerAll={() => {}}
        />
      </AppTheme>,
    );
    // 120 Hz -> 9 ms early plan, and planDelta = 1,035,000 - 1,000,000 = +35,000 (NOT 1,035,000 - 990,000 = +45,000!)
    expect(html120Hz).toContain("提前 9 ms 方案");
    expect(html120Hz).toContain("+35,000");
    expect(html120Hz).not.toContain("+45,000");

    // When chart-time inputs collide (`guideAvailable: false`), suppress steps and show collision notice
    const blockedRaw = structuredClone(rawAnswer);
    blockedRaw.result.teams[0]!.timing.guideAvailable = false;
    blockedRaw.result.teams[0]!.timing.best = 1000000;
    const parsedBlocked = parseDeckAnswer(JSON.stringify(blockedRaw));
    const blockedHtml = renderToStaticMarkup(
      <AppTheme>
        <DeckResult
          locale="zh-CN"
          job={{ status: "done", key: "k2", answer: parsedBlocked, rate: null, stopped: false }}
          goal="free"
          rateBasis={null}
          stale={false}
          timeLimit={60}
          box={null}
          catalog={{ members: [], snaps: [] }}
          linked={false}
          busy={false}
          onStop={() => {}}
          onRerun={() => {}}
          songNames={{}}
          onEditCard={() => {}}
          onPlayer={() => {}}
          onAnswerAll={() => {}}
        />
      </AppTheme>,
    );
    expect(blockedHtml).toContain("原谱面时刻已存在同轨输入冲突");
    expect(blockedHtml).not.toContain("凹分教程");

    const sampledRaw = structuredClone(rawAnswer);
    sampledRaw.result.optimality.proven = false;
    sampledRaw.result.exitReason = "sampled";
    const sampledHtml = renderToStaticMarkup(
      <AppTheme>
        <DeckResult
          locale="zh-CN"
          job={{ status: "done", key: "k3", answer: parseDeckAnswer(JSON.stringify(sampledRaw)), rate: null, stopped: false }}
          goal="battle"
          rateBasis={null}
          stale={false}
          timeLimit={60}
          box={null}
          catalog={{ members: [], snaps: [] }}
          linked={false}
          busy={false}
          onStop={() => {}}
          onRerun={() => {}}
          songNames={{}}
          onEditCard={() => {}}
          onPlayer={() => {}}
          onAnswerAll={() => {}}
        />
      </AppTheme>,
    );
    expect(sampledHtml).toContain("随机抽样评估 · 当前最优（未证明）");
  });

  test("reconcileCardSelections preserves leader, required, and excluded cards across Box updates and Theoretical Max toggles", () => {
    const m51 = createCard("member", "box-a-51", "51", 1);
    const m52 = createCard("member", "box-a-52", "52", 1);
    const m53 = createCard("member", "box-a-53", "53", 1);
    const s76 = createCard("snap", "box-a-76", "76", 1);
    const boxA: CardBox = { ...createBox("jp", "b1", 1), cards: [m51, m52, m53, s76] };

    const theoryBox = buildTheoreticalMaxBox(
      boxA,
      "jp",
      {
        members: [51, 52, 53, 54, 55].map((id, idx) => ({ id, rarity: 4, characterId: idx + 1 }) as never),
        snaps: [{ id: 76, rarity: 4 } as never],
      },
      deckSaveTables,
    );

    const toTheory = reconcileCardSelections(boxA.cards, theoryBox, {
      leaderKey: "box-a-51",
      required: new Set(["box-a-52", "box-a-76"]),
      excluded: new Set(["box-a-53"]),
    });
    expect(toTheory.leaderKey).toBe("theory-m-51");
    expect([...toTheory.required]).toEqual(["theory-m-52", "theory-s-76"]);
    expect([...toTheory.excluded]).toEqual(["theory-m-53"]);

    const backToOwned = reconcileCardSelections(theoryBox.cards, boxA, toTheory);
    expect(backToOwned.leaderKey).toBe("box-a-51");
    expect([...backToOwned.required]).toEqual(["box-a-52", "box-a-76"]);
    expect([...backToOwned.excluded]).toEqual(["box-a-53"]);
  });

  test("serializes timing, judgement fractions, mission constraints and reward rooms", () => {
    const caps = parseCapabilities(JSON.stringify(deckCapabilities));
    expect(caps).not.toBeNull();
    expect(caps!.frameRates).toEqual([30, 60, 90, 120]);
    expect(caps!.gekisouRangeRanks).toBe(true);
    expect(caps!.minMissionMembers).toBe(true);
    expect(caps!.minComboBonus).toBe(true);
    expect(caps!.minJustWindow).toBe(true);
    expect(caps!.luckSampling).toBe(true);

    const freeInput = {
      ...defaultDeckGoalInput("free"),
      musicId: 100001,
      difficulty: "expert" as const,
      frameRate: 120 as const,
      greatPercent: 5,
      goodPercent: 3,
      badPercent: 2,
      missPercent: 1,
    };
    expect(computes(caps!, freeInput)).toBe(true);
    const freeReq = JSON.parse(
      recommendationRequest(freeInput, {
        event: null,
        now: Date.parse("2026-09-05T00:00:00Z"),
        constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
      }),
    );
    expect(freeReq.goal).toMatchObject({
      kind: "freeLive",
      play: { greatFraction: 0.05, goodFraction: 0.03, badFraction: 0.02, missFraction: 0.01, frameRate: 120 },
    });

    const battleInput = {
      ...defaultDeckGoalInput("battle"),
      musicId: 100001,
      difficulty: "expert" as const,
      gekisouRank: 1,
      gekisouRanks: [1, 3, 2] as const,
      minComboBonus: 4,
      justWindowUnit: "percent" as const,
      justWindowPercent: 20,
      baseJustWindowMs: 25,
      luckSamplingMode: "manual" as const,
      luckSamples: 16,
    };
    expect(effectiveMinJustWindowMs(battleInput)).toBe(30);
    expect(computes(caps!, battleInput)).toBe(true);
    const battleReq = JSON.parse(
      recommendationRequest(battleInput, {
        event: null,
        now: Date.parse("2026-09-05T00:00:00Z"),
        constraints: {
          includeMembers: [],
          excludeMembers: [],
          excludeSnaps: [],
          minMissionMembers: [2, 1, 2],
        },
      }),
    );
    expect(battleReq.goal).toMatchObject({
      kind: "battleLive",
      rank: 1,
      ranks: [1, 3, 2],
      minComboBonus: 4,
      minJustWindowMs: 30,
      luckSamples: 16,
    });
    expect(battleReq.constraints.minMissionMembers).toEqual([2, 1, 2]);

    const context = { box: null, memberCatalog: new Map(), constraints: { includeMembers: [], excludeMembers: [] } };
    expect(checkGekisoConstraintFeasibility({
      ...context, constraints: { ...context.constraints, minMissionMembers: [2, 2, 2] },
    })).toEqual({ code: "invalid_mission_member_sum", sum: 6 });
    expect(checkGekisoConstraintFeasibility({ ...context, minComboBonus: MAX_GEKISO_COUNT + 1 }))
      .toEqual({ code: "invalid_gekiso_count", field: "minComboBonus" });

    const soloBattleRewardReq = JSON.parse(
      recommendationRequest(
        {
          ...defaultDeckGoalInput("eventPoints"),
          venue: "battleLive",
          musicId: 100001,
          rewardRoomMode: "solo",
        },
        {
          event: SAMPLE_EVENT,
          now: Date.parse("2026-09-05T00:00:00Z"),
          constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
        },
      ),
    );
    expect(soloBattleRewardReq.room).toEqual({ mode: "solo", players: 1, othersAverageScore: null });

    const battleFreeRewardReq = JSON.parse(
      recommendationRequest(
        {
          ...defaultDeckGoalInput("eventPoints"),
          venue: "freeLive",
          musicId: 100001,
          rewardRoomMode: "battle",
          rewardPlayers: 4,
          othersAverageScore: 950000,
        },
        {
          event: SAMPLE_EVENT,
          now: Date.parse("2026-09-05T00:00:00Z"),
          constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
        },
      ),
    );
    expect(battleFreeRewardReq.room).toEqual({ mode: "battle", players: 4, othersAverageScore: 950000 });
  });

  test("checkGekisoConstraintFeasibility validates distinct-character mission counts and ALL-mission cards", () => {
    const cards = [51, 52, 53, 54, 55].map((id) => createCard("member", `k${id}`, String(id), 1));
    const box: CardBox = { ...createBox("jp", "b-feas", 1), cards };
    // 51: COMBO (1), 52: ALL (4), 53: LUCK (2), 54: JUST (3), 55: COMBO (1)
    const catalog = new Map([
      [51, { id: 51, characterId: 1, gekisouMissionType: 1 }],
      [52, { id: 52, characterId: 2, gekisouMissionType: 4 }],
      [53, { id: 53, characterId: 3, gekisouMissionType: 2 }],
      [54, { id: 54, characterId: 4, gekisouMissionType: 3 }],
      [55, { id: 55, characterId: 5, gekisouMissionType: 1 }],
    ]);

    // 3 COMBO (51, 55 + ALL 52) + 2 LUCK (53 + ALL 52) is individually reachable per type!
    expect(
      checkGekisoConstraintFeasibility({
        box,
        memberCatalog: catalog,
        constraints: { includeMembers: [], excludeMembers: [], minMissionMembers: [3, 2, 0] },
      }),
    ).toBeNull();

    // Requiring 3 JUST when only 54 (JUST) and 52 (ALL) exist (2 distinct characters) is unreachable!
    expect(
      checkGekisoConstraintFeasibility({
        box,
        memberCatalog: catalog,
        constraints: { includeMembers: [], excludeMembers: [], minMissionMembers: [0, 0, 3] },
      }),
    ).toEqual({
      code: "mission_members_unreachable",
      missionIndex: 2,
      required: 3,
      available: 2,
    });
  });
});
