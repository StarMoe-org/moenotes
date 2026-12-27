import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { assetConfig, deckEngine } from "../src/config/assets";
import { join } from "node:path";
import { ACCOUNT_COVERAGE_PATHS, ACCOUNT_FORMAT } from "../src/lib/deck/account-envelope";
import { parseDeckAnswer } from "../src/lib/deck/answer";
import { computes, defaultDeckGoalInput, parseCapabilities, recommendationRequest } from "../src/lib/deck/goals";
import { sha256Hex, type DeckRecommendEngine } from "../src/lib/deck/runtime-source";

const root = join(import.meta.dir, "..", "public", "deck");
const engineDir = join(import.meta.dir, "..", "public", assetConfig.deck.engineRoot);
const runtimePath = join(engineDir, "runtime.json");

test("ournotes-deck WASM accepts frontend goals, continuation and team growth", async () => {
  const runtime: DeckRecommendEngine = JSON.parse(readFileSync(runtimePath, "utf8"));
  expect(runtime).toEqual(deckEngine);
  expect(runtime.model?.name).toBe("ournotes-deck");
  expect(runtime.model?.version).toBe("search-3467f5562766");
  async function verified(file: DeckRecommendEngine["wasm"]) {
    const buffer = await Bun.file(join(engineDir, file.url)).arrayBuffer();
    expect(buffer.byteLength).toBe(file.bytes);
    expect(await sha256Hex(buffer)).toBe(file.sha256);
    return buffer;
  }
  const { loadDeckSolverModule } = await import(join(root, "deck-worker-core.mjs"));
  const DeckSolver = await loadDeckSolverModule({ glue: await verified(runtime.js), wasm: await verified(runtime.wasm) });
  const data = JSON.parse(readFileSync(join(import.meta.dir, "fixtures/deck-data-110-slice.json"), "utf8"));
  for (const name of ["MasterArenaLeagueRegulation", "MasterTryMusic", "MasterTryMission"]) {
    data.master[name] ??= { columns: [], rows: [] };
  }
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const solver = new DeckSolver(bytes);
  try {
    expect(solver.datasetId).toBe(await sha256Hex(bytes.buffer));
    const capabilities = parseCapabilities(solver.capabilities())!;
    expect(capabilities).toMatchObject({ resume: true, teamGrowth: true, arenaRules: true });
    const account = JSON.stringify({
      format: ACCOUNT_FORMAT, server: "jp", datasetId: solver.datasetId, revision: "fixture",
      coverage: Object.fromEntries(ACCOUNT_COVERAGE_PATHS.map(key => [key, "complete"])),
      assumptions: [], declared: { _vip: { _rank: 1 } },
      account: { _player: {
        _memberCards: [51, 52, 53, 54, 55, 56].map(_masterId => ({ _masterId, _exp: 0, _rank: 1, _awakeCount: 1, _liveSkillLevel: 1, _performanceSkillLevel: 1 })),
        _supportCards: [{ _masterId: 76, _exp: 0, _rank: 1 }], _characters: [], _bandItems: [],
        _memory: { _members: [], _supports: [], _musicGroups: [] },
      } },
    });
    const constraints = { leader: "51", includeMembers: [], excludeMembers: [], excludeSnaps: [] };
    for (const goal of ["power", "skip", "free", "battle", "arena"] as const) {
      const input = defaultDeckGoalInput(goal);
      input.musicId = 100001;
      if (goal === "arena") input.arenaRule = { bandId: 1, musicType: 1, missions: [1, 1, 1], mode: "individual" };
      expect(computes(capabilities, input)).toBe(true);
      const request = recommendationRequest(input, { constraints, event: null, now: 0 }, { teams: 2 });
      const text = solver.recommend(account, request);
      const answer = parseDeckAnswer(text);
      expect(answer).toMatchObject({ status: "ok", final: true, result: { optimality: { proven: true } } });
      expect(answer.result!.teams).toHaveLength(2);
      const best = answer.result!.teams[0]!;
      expect(best.layout.members[2]).toBe(51);
      expect(best.layout.snaps).toContain(76);
      if (goal !== "power") expect(best.value?.score).toBeGreaterThan(0);
      if (goal !== "free") continue;
      expect(JSON.parse(text).continuation.teams).toHaveLength(2);
      const resumed = parseDeckAnswer(solver.recommend(account, request, undefined, 250, text));
      expect(resumed.result?.teams).toEqual(answer.result!.teams);
      const pairs = [best.leader, ...best.others];
      const team = { members: pairs.map(pair => pair.member), snaps: pairs.map(pair => pair.snap) };
      const report = JSON.parse(solver.evaluateGrowth(account, request, JSON.stringify(team)));
      expect(report).toMatchObject({ format: "moenotes.deck-growth/1", status: "ok", baseline: { power: best.power } });
      expect(report.scenarios.length).toBeGreaterThan(0);
    }
    // Section-priority Arena ignores declared placements, streams progress and returns a section breakdown.
    const sectionsInput = {
      ...defaultDeckGoalInput("arena"),
      musicId: 100001,
      timeLimit: 10,
      gekisouRank: 4,
      gekisouRanks: [4, 2, 1] as const,
      arenaRule: {
        bandId: 1, musicType: 1, missions: [1, 1, 1] as const,
        mode: "individual" as const, objective: "sections" as const, maxBaseLoss: 0.15,
      },
    };
    expect(computes(capabilities, sectionsInput)).toBe(true);
    const sectionsRequest = recommendationRequest(sectionsInput, { constraints, event: null, now: 0 }, { teams: 2 });
    const progress: string[] = [];
    const sectionsText = solver.recommend(account, sectionsRequest, (json: string) => progress.push(json), 0);
    const sectionsAnswer = parseDeckAnswer(sectionsText);
    expect(sectionsAnswer).toMatchObject({ status: "ok", final: true });
    expect(JSON.parse(sectionsText).result.goal.rank).toBe(1);
    expect(JSON.parse(sectionsText).result.goal.ranks).toBeUndefined();
    expect(sectionsAnswer.result!.teams.length).toBeGreaterThan(0);
    expect(sectionsAnswer.result!.teams[0]!.sectionPerformance).toBeDefined();
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.some((json) => {
      const answer = parseDeckAnswer(json);
      return answer.final === false && Boolean(answer.result?.teams[0]?.sectionPerformance);
    })).toBe(true);
    if (runtime.model?.version?.startsWith("search-")) {
      // A positive judgement release that cannot fire, plus the fixture's cumulative Snap skill.
      data.master.MasterSkillConditionSet.rows.push([13, 13, [17]]);
      data.master.MasterSkillCondition.rows.push([17, 1020, [], true, [44]]);
      data.master.MasterLiveSkillEffect.rows.push([56, 5, 1, 0, 13, [41, 46], 2004, 5, 1000, 0, 0, 0, 0, 0]);
      const snapIds = Array.from({ length: 26 }, (_, i) => 76 + i);
      const [, ...snapColumns] = data.master.MasterSupportCard.rows[0];
      for (const id of snapIds.slice(1)) data.master.MasterSupportCard.rows.push([id, ...snapColumns]);
      const releaseSolver = new DeckSolver(new TextEncoder().encode(JSON.stringify(data)));
      try {
        const boundAccount = JSON.stringify({ ...JSON.parse(account), datasetId: releaseSolver.datasetId });
        const input = { ...defaultDeckGoalInput("free"), musicId: 100001, timeLimit: null };
        const context = {
          constraints: { ...constraints, includeMembers: ["53"], includeSnaps: ["76"], excludeMembers: ["56"] },
          event: null, now: 0,
        };
        const request = recommendationRequest(input, context);
        const result = JSON.parse(releaseSolver.recommend(boundAccount, request)).result;
        expect(result.telemetry.environment.bounds).toMatchObject({ compiled: true, fallback: null });
        expect(result.optimality.proven).toBe(true);
        expect(result.teams).toHaveLength(5);
        for (const team of result.teams) {
          expect(team.layout.members).toEqual([52, 53, 51, 54, 55]);
          expect(team.layout.snaps).toContain(76);
        }
        const positions = result.teams.map((team: { layout: { snaps: number[] } }) => team.layout.snaps.indexOf(76));
        expect(new Set(positions).size).toBe(5);

        // With Bad judgements enabled, the 1020 judgement release becomes reachable and is now certified by 3467f55+.
        const withBad = recommendationRequest({ ...input, badPercent: 20 }, context);
        const certified = JSON.parse(releaseSolver.recommend(boundAccount, withBad)).result;
        expect(certified.telemetry.environment.traversal).toBe("composition");
        expect(certified.telemetry.environment.bounds).toMatchObject({ compiled: true, fallback: null });
        expect(certified.optimality.proven).toBe(true);
        expect(certified.teams).toHaveLength(5);
        expect(certified.teams[0].value.exact).toEqual({ numerator: "179062440", denominator: "120" });

        // Leave one slot open for equivalent Snaps and check the public-ID tie break.
        const tiedAccount = JSON.parse(boundAccount);
        tiedAccount.account._player._supportCards = snapIds.toReversed().map(_masterId => ({ _masterId, _exp: 0, _rank: 1 }));
        const maximum = JSON.parse(recommendationRequest({ ...input, aggregation: "maximum" }, context));
        maximum.constraints.includeSnaps = [];
        maximum.constraints.bindings = [51, 52, 53, 54].map(id => [id, null]);
        const tied = JSON.parse(releaseSolver.recommend(JSON.stringify(tiedAccount), JSON.stringify(maximum))).result;
        expect(tied.optimality.proven).toBe(true);
        expect(tied.telemetry.environment.traversal).toBe("composition");
        expect(tied.teams).toHaveLength(5);
        for (const [index, team] of tied.teams.entries()) {
          expect(team.layout.snaps).toEqual([null, null, null, null, snapIds[index]]);
          expect(team.value.exact).toEqual(tied.teams[0].value.exact);
        }
      } finally {
        releaseSolver.free();
      }
    }
  } finally {
    solver.free();
  }
}, 30000);
