import type { BoxCard, CardBox, CardFieldName, CardKind } from "@/lib/box/model";
import { parseFraction, parseInterval, type DeckFraction, type DeckInterval } from "./interval";
import type { DeckAggregation } from "./goals";
import type { DeckParkingPlay } from "./parking";
import { isEventReward, type ChallengeWorth, type RewardTerm } from "./reward-mix";

/** The answer of a recommendation, `ournotes-deck.account-recommendation/1`, as the page reads it. */
export const ANSWER_FORMAT = "ournotes-deck.account-recommendation/1";

export interface DeckPair { member: number; snap: number | null }
export interface DeckPayoffValue { score: number; exact: DeckFraction | null; interval: DeckInterval | null }
export interface DeckValue extends DeckPayoffValue { payoff: DeckPayoffValue | null }
/** A team's value on one level: the expected weighted sum, and each term's own expectation in the order of the level's terms. */
export interface DeckTeamLevel { value: number; terms: number[] }
export interface DeckOrderStat { score: number; order: number[] }
export type DeckTimingInputKind = "hit" | "hold" | "release" | "flick" | "miss";
const TIMING_INPUT_KINDS = new Set<string>(["hit", "hold", "release", "flick", "miss"]);

export interface DeckTimingStep {
  step: number;
  timeMs: number;
  notes: number;
  noteIndices?: number[];
  noteTimesMs?: number[];
  inputTimesMs?: number[];
  inputKinds?: DeckTimingInputKind[];
  deliveryTimesMs?: number[];
  gain: number;
}
export interface DeckTimingWindow {
  event: number;
  member: number;
  startMs: number;
  endMs: number;
  unit: number;
  notes: number[];
  steps: DeckTimingStep[];
}
export interface DeckOrderTiming {
  order: number[];
  score: number;
  planBaseScore?: number;
  frameOriginMs?: number;
  best: number;
  worst?: number;
  optimal?: number;
  guideAvailable?: boolean;
  planIsOptimal?: boolean;
  advanceMs: number;
  windows: DeckTimingWindow[];
}
/** Score delta achieved by following the timing guide over its reference base score. */
export function timingPlanDelta(timing: Pick<DeckOrderTiming, "score" | "planBaseScore" | "best">): number {
  const base = typeof timing.planBaseScore === "number" && Number.isFinite(timing.planBaseScore)
    ? timing.planBaseScore
    : timing.score;
  return timing.best - base;
}
/** True when the timing plan evaluates under a non-zero live frame-origin alignment offset. */
export function hasAlternateFrameOrigin(timing: Pick<DeckOrderTiming, "frameOriginMs">): boolean {
  return typeof timing.frameOriginMs === "number" && Number.isFinite(timing.frameOriginMs) && Math.abs(timing.frameOriginMs) > 1e-6;
}
/** Whether a team's normal-live timing guide contains actionable or optimality-verified details worth rendering. */
export function hasActionableOrderTiming(timing: DeckOrderTiming | undefined): timing is DeckOrderTiming {
  if (!timing || timing.guideAvailable === false) return false;
  return timingPlanDelta(timing) > 0
    || timing.windows.length > 0
    || hasAlternateFrameOrigin(timing)
    || (typeof timing.optimal === "number" && timing.optimal > timing.score)
    || (typeof timing.worst === "number" && timing.worst < timing.score);
}
export interface DeckGekisoGuideAction {
  kind: string;
  event?: number;
  member?: number;
  range?: number;
  timeMs: number;
  noteIndices?: number[];
  noteTimesMs?: number[];
  inputTimesMs?: number[];
  included: boolean;
  gain?: number;
  comboGain?: number;
}
export interface DeckGekisoGuide {
  order: number[];
  frameRate: number;
  score?: number;
  best?: number;
  actions: DeckGekisoGuideAction[];
}
export interface DeckJustWindowRangeStats {
  notes: number;
  coveredNotes: number;
  minimumCoveredNotes: number;
  coverage: number;
  minimumCoverage: number;
  durationMs: number;
  coveredMs: number;
  minimumCoveredMs: number;
  longestMs: number;
  minimumLongestMs: number;
  peakMs: number;
  minimumPeakMs: number;
}
export interface DeckJustWindow {
  beforeMs: number;
  afterMs: number;
  meetsTarget: boolean;
  coverage?: {
    targetMs: number;
    plays: number;
    ranges: DeckJustWindowRangeStats[];
  };
}
export interface DeckSectionPerformance {
  versus: boolean;
  sampled: boolean;
  ranges: [number, number, number];
  baseMean: number;
  referenceBaseMean: number;
  bonusMean: number;
  totalMean: number;
  maxBaseLoss: number;
  allWin?: number;
  metrics?: [number, number, number];
  baselineMetrics?: [number, number, number];
}
export interface DeckTeamParking {
  plays: DeckParkingPlay[];
  allBoostPlays?: DeckParkingPlay[];
}
export interface DeckTeamSongScore {
  song: { musicId: number; difficulty: string };
  power: number;
  mean: number;
  min: number;
  median: number;
  max: number;
  sectionMetrics?: [number, number, number];
}
export interface DeckTeam {
  rank: number;
  rankCertified: boolean;
  song?: { musicId: number; difficulty: string };
  /** Shared Gekiso Arena: per-song breakdown across the selected song pool. */
  aggregate?: { kind: "mean"; songs: DeckTeamSongScore[] };
  leader: DeckPair;
  others: DeckPair[];
  power: number;
  value: DeckValue | null;
  bonusPercent?: number;
  /** A reward plan: the team's value on each level, in the order of the result's levels. */
  levels?: DeckTeamLevel[];
  orders: { count: number; min: DeckOrderStat; median: DeckOrderStat; max: DeckOrderStat } | null;
  bestOrder: DeckOrderStat | null;
  /** Gekisou steady/partial JUST window metrics for this formation. */
  justWindow?: DeckJustWindow;
  /** Gekiso Arena range-victory / section-priority performance breakdown. */
  sectionPerformance?: DeckSectionPerformance;
  /** Cumulative-Snap timing ceiling, frame origin, and per-window input schedule for the optimal order. */
  timing?: DeckOrderTiming;
  /** Gekisou skill/mission timing guide for the optimal order. */
  gekisoGuide?: DeckGekisoGuide;
  /** Exact event point parking options computed from this team's settlement parameters. */
  parking?: DeckTeamParking;
  /** Slots 0..4 of the formation screen; the leader sits in slot 2. */
  layout: { members: number[]; snaps: (number | null)[] };
}
export interface DeckOptimality { proven: boolean; lowerBound: number | null; upperBound: number | null; fraction: number | null }
export interface DeckIssue { path: string; code: string; message: string }
export type DeckPhase = "preprocess" | "search" | "proof" | "done";
export interface DeckAnswer {
  final: boolean;
  status: "ok" | "incomplete" | "invalid" | "failed";
  missing: DeckIssue[];
  errors: DeckIssue[];
  result: null | {
    phase: DeckPhase;
    coverage?: { covered: number; total: number; proven: number };
    elapsedMs: number | null;
    optimality: DeckOptimality;
    teams: DeckTeam[];
    coversAllOwnedCards: boolean;
    metric?: string;
    /** A reward plan: the levels teams are ranked by, the goal's own reward first on the first. */
    levels?: RewardTerm[][];
    aggregation: DeckAggregation;
    goalKind: string | null;
    exitReason: string | null;
    play?: { judged: number; misses: number } | null;
  };
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const num = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const int = (value: unknown): number => { if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error("Expected an integer"); return value; };

function pair(value: unknown): DeckPair {
  if (!record(value)) throw new Error("Invalid team member");
  return { member: int(value.member), snap: value.snap === null || value.snap === undefined ? null : int(value.snap) };
}
function value(raw: unknown): DeckValue | null {
  if (!record(raw) || num(raw.score) === null) return null;
  const payoff = record(raw.payoff) && num(raw.payoff.score) !== null ? { score: raw.payoff.score as number, exact: parseFraction(raw.payoff.exact), interval: parseInterval(raw.payoff.interval) } : null;
  return { score: raw.score as number, exact: parseFraction(raw.exact), interval: parseInterval(raw.interval), payoff };
}
function stat(raw: unknown): DeckOrderStat {
  if (!record(raw) || num(raw.score) === null || !Array.isArray(raw.order)) throw new Error("Invalid order statistic");
  return { score: raw.score as number, order: raw.order.map(int) };
}
function numArray(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return out.length > 0 ? out : undefined;
}
function orderTiming(raw: unknown): DeckOrderTiming | undefined {
  if (!record(raw)) return undefined;
  const score = num(raw.score), best = num(raw.best), advanceMs = num(raw.advanceMs);
  const planBaseScore = num(raw.planBaseScore), frameOriginMs = num(raw.frameOriginMs);
  const worst = num(raw.worst), optimal = num(raw.optimal);
  const guideAvailable = typeof raw.guideAvailable === "boolean" ? raw.guideAvailable : undefined;
  const planIsOptimal = typeof raw.planIsOptimal === "boolean" ? raw.planIsOptimal : undefined;
  if (score === null || best === null || advanceMs === null || !Array.isArray(raw.order) || !Array.isArray(raw.windows)) return undefined;
  return {
    order: raw.order.map(int),
    score,
    ...(planBaseScore !== null ? { planBaseScore } : {}),
    ...(frameOriginMs !== null ? { frameOriginMs } : {}),
    best,
    ...(worst !== null ? { worst } : {}),
    ...(optimal !== null ? { optimal } : {}),
    ...(guideAvailable !== undefined ? { guideAvailable } : {}),
    ...(planIsOptimal !== undefined ? { planIsOptimal } : {}),
    advanceMs: Math.trunc(advanceMs),
    windows: raw.windows.filter(record).flatMap((win) => {
      const event = num(win.event), member = num(win.member), startMs = num(win.startMs), endMs = num(win.endMs), unit = num(win.unit);
      if (event === null || member === null || startMs === null || endMs === null || unit === null || !Array.isArray(win.notes) || !Array.isArray(win.steps)) return [];
      return [{
        event: Math.trunc(event),
        member: Math.trunc(member),
        startMs: Math.trunc(startMs),
        endMs: Math.trunc(endMs),
        unit: Math.trunc(unit),
        notes: win.notes.filter((ms): ms is number => typeof ms === "number" && Number.isFinite(ms)).map(ms => Math.trunc(ms)),
        steps: win.steps.filter(record).flatMap((step) => {
          const s = num(step.step), timeMs = num(step.timeMs), notes = num(step.notes), gain = num(step.gain);
          if (s === null || timeMs === null || notes === null || gain === null) return [];
          const noteIndices = Array.isArray(step.noteIndices)
            ? step.noteIndices.filter((idx): idx is number => typeof idx === "number" && Number.isSafeInteger(idx) && idx >= 0)
            : null;
          const noteTimesMs = numArray(step.noteTimesMs);
          const inputTimesMs = numArray(step.inputTimesMs);
          const inputKinds = Array.isArray(step.inputKinds)
            ? step.inputKinds.filter((k): k is DeckTimingInputKind => typeof k === "string" && TIMING_INPUT_KINDS.has(k))
            : [];
          const deliveryTimesMs = numArray(step.deliveryTimesMs);
          return [{
            step: Math.trunc(s),
            timeMs: Math.trunc(timeMs),
            notes: Math.trunc(notes),
            ...(noteIndices ? { noteIndices } : {}),
            ...(noteTimesMs ? { noteTimesMs } : {}),
            ...(inputTimesMs ? { inputTimesMs } : {}),
            ...(inputKinds.length > 0 ? { inputKinds } : {}),
            ...(deliveryTimesMs ? { deliveryTimesMs } : {}),
            gain,
          }];
        }),
      }];
    }),
  };
}
function gekisoGuide(raw: unknown): DeckGekisoGuide | undefined {
  if (!record(raw) || !Array.isArray(raw.order) || !Array.isArray(raw.actions)) return undefined;
  const frameRate = num(raw.frameRate);
  if (frameRate === null || frameRate <= 0) return undefined;
  const actions: DeckGekisoGuideAction[] = raw.actions.filter(record).flatMap((act) => {
    const timeMs = num(act.timeMs);
    if (typeof act.kind !== "string" || timeMs === null) return [];
    const event = num(act.event), member = num(act.member), range = num(act.range);
    const gain = num(act.gain), comboGain = num(act.comboGain);
    const noteIndices = Array.isArray(act.noteIndices)
      ? act.noteIndices.filter((idx): idx is number => typeof idx === "number" && Number.isSafeInteger(idx) && idx >= 0)
      : [];
    const noteTimesMs = numArray(act.noteTimesMs);
    const inputTimesMs = numArray(act.inputTimesMs);
    return [{
      kind: act.kind,
      ...(event !== null ? { event: Math.trunc(event) } : {}),
      ...(member !== null ? { member: Math.trunc(member) } : {}),
      ...(range !== null ? { range: Math.trunc(range) } : {}),
      timeMs,
      ...(noteIndices.length > 0 ? { noteIndices } : {}),
      ...(noteTimesMs ? { noteTimesMs } : {}),
      ...(inputTimesMs ? { inputTimesMs } : {}),
      included: act.included === true,
      ...(gain !== null ? { gain } : {}),
      ...(comboGain !== null ? { comboGain } : {}),
    }];
  });
  if (!actions.length) return undefined;
  const score = num(raw.score), best = num(raw.best);
  return {
    order: raw.order.map(int),
    frameRate: Math.trunc(frameRate),
    ...(score !== null ? { score } : {}),
    ...(best !== null ? { best } : {}),
    actions,
  };
}
function justWindow(raw: unknown): DeckJustWindow | undefined {
  if (!record(raw)) return undefined;
  const beforeMs = num(raw.beforeMs), afterMs = num(raw.afterMs);
  if (beforeMs === null || afterMs === null) return undefined;
  let coverage: DeckJustWindow["coverage"];
  if (record(raw.coverage) && num(raw.coverage.targetMs) !== null && Array.isArray(raw.coverage.ranges)) {
    const ranges = raw.coverage.ranges.filter(record).map((r): DeckJustWindowRangeStats => ({
      notes: Math.max(0, Math.trunc(num(r.notes) ?? 0)),
      coveredNotes: num(r.coveredNotes) ?? 0,
      minimumCoveredNotes: Math.max(0, Math.trunc(num(r.minimumCoveredNotes) ?? 0)),
      coverage: num(r.coverage) ?? 0,
      minimumCoverage: num(r.minimumCoverage) ?? 0,
      durationMs: num(r.durationMs) ?? 0,
      coveredMs: num(r.coveredMs) ?? 0,
      minimumCoveredMs: num(r.minimumCoveredMs) ?? 0,
      longestMs: num(r.longestMs) ?? 0,
      minimumLongestMs: num(r.minimumLongestMs) ?? 0,
      peakMs: Math.trunc(num(r.peakMs) ?? 0),
      minimumPeakMs: Math.trunc(num(r.minimumPeakMs) ?? 0),
    }));
    if (ranges.length > 0) {
      coverage = {
        targetMs: raw.coverage.targetMs as number,
        plays: Math.max(0, Math.trunc(num(raw.coverage.plays) ?? 0)),
        ranges,
      };
    }
  }
  return {
    beforeMs: Math.trunc(beforeMs),
    afterMs: Math.trunc(afterMs),
    meetsTarget: raw.meetsTarget !== false,
    ...(coverage ? { coverage } : {}),
  };
}
function triple(raw: unknown): [number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 3) return undefined;
  const a = num(raw[0]), b = num(raw[1]), c = num(raw[2]);
  return a !== null && b !== null && c !== null ? [a, b, c] : undefined;
}
function sectionPerformance(raw: unknown): DeckSectionPerformance | undefined {
  if (!record(raw)) return undefined;
  const ranges = triple(raw.ranges);
  const baseMean = num(raw.baseMean), referenceBaseMean = num(raw.referenceBaseMean);
  const bonusMean = num(raw.bonusMean), totalMean = num(raw.totalMean);
  if (!ranges || baseMean === null || referenceBaseMean === null || bonusMean === null || totalMean === null) return undefined;
  const allWin = num(raw.allWin);
  const metrics = triple(raw.metrics);
  const baselineMetrics = triple(raw.baselineMetrics);
  return {
    versus: raw.versus === true,
    sampled: raw.sampled === true,
    ranges,
    baseMean,
    referenceBaseMean,
    bonusMean,
    totalMean,
    maxBaseLoss: num(raw.maxBaseLoss) ?? 0.03,
    ...(allWin !== null ? { allWin } : {}),
    ...(metrics ? { metrics } : {}),
    ...(baselineMetrics ? { baselineMetrics } : {}),
  };
}
function parkingPlays(raw: unknown): DeckParkingPlay[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(record).flatMap((p) => {
    const rank = num(p.rank), points = num(p.points);
    const scoreMin = num(p.scoreMin), scoreMax = num(p.scoreMax);
    const boosts = num(p.boosts), cpCost = num(p.cpCost), cpGain = num(p.cpGain);
    if (
      rank === null
      || points === null || points <= 0
      || scoreMin === null || scoreMax === null || scoreMin > scoreMax
      || boosts === null || cpCost === null || cpGain === null
    ) return [];
    return [{
      rank: Math.trunc(rank),
      points: Math.trunc(points),
      scoreMin: Math.trunc(scoreMin),
      scoreMax: Math.trunc(scoreMax),
      boosts: Math.max(0, Math.trunc(boosts)),
      cpCost: Math.max(0, Math.trunc(cpCost)),
      cpGain: Math.max(0, Math.trunc(cpGain)),
    }];
  });
}
function teamParking(raw: unknown): DeckTeamParking | undefined {
  if (!record(raw)) return undefined;
  const plays = parkingPlays(raw.plays);
  if (!plays.length) return undefined;
  const allBoostPlays = parkingPlays(raw.allBoostPlays);
  return {
    plays,
    ...(allBoostPlays.length > plays.length ? { allBoostPlays } : {}),
  };
}
function planLevels(raw: unknown): RewardTerm[][] {
  if (!Array.isArray(raw) || !raw.length) throw new Error("Invalid reward plan result");
  return raw.map(level => {
    if (!Array.isArray(level) || !level.length) throw new Error("Invalid reward plan level");
    return level.map(term => {
      if (!record(term) || !isEventReward(term.kind) || !Number.isSafeInteger(term.weight) || (term.weight as number) < 1) throw new Error("Invalid reward plan term");
      return { kind: term.kind, weight: term.weight as number };
    });
  });
}
function teamLevels(raw: unknown, levels: readonly RewardTerm[][]): DeckTeamLevel[] {
  if (!Array.isArray(raw) || raw.length !== levels.length) throw new Error("Missing reward plan values");
  return raw.map((level, index) => {
    if (!record(level) || !record(level.value) || num(level.value.score) === null || !Array.isArray(level.terms) || level.terms.length !== levels[index]!.length) throw new Error("Invalid reward plan value");
    return { value: level.value.score as number, terms: level.terms.map(term => {
      if (!record(term) || num(term.score) === null) throw new Error("Invalid reward plan term value");
      return term.score as number;
    }) };
  });
}
function team(raw: unknown, index: number, inheritedRankProof: boolean, levels: readonly RewardTerm[][] | null): DeckTeam {
  if (!record(raw) || !record(raw.layout) || !Array.isArray(raw.others)) throw new Error("Invalid team");
  const layout = raw.layout as Record<string, unknown>;
  if (!Array.isArray(layout.members) || layout.members.length !== 5 || !Array.isArray(layout.snaps) || layout.snaps.length !== 5) throw new Error("Invalid layout");
  const orders = record(raw.orders) ? { count: int(raw.orders.count), min: stat(raw.orders.min), median: stat(raw.orders.median), max: stat(raw.orders.max) } : null;
  const teamValue = value(raw.value);
  if (levels && !teamValue?.payoff) throw new Error("Missing reward plan payoff");
  const aggregate = record(raw.aggregate) && raw.aggregate.kind === "mean" && Array.isArray(raw.aggregate.songs)
    ? {
        kind: "mean" as const,
        songs: raw.aggregate.songs
          .filter(record)
          .filter(part => record(part.song) && Number.isInteger(part.song.musicId) && typeof part.song.difficulty === "string" && num(part.mean) !== null)
          .map(part => {
            const s = part.song as Record<string, unknown>;
            const mean = part.mean as number;
            const sectionMetrics = triple(part.sectionMetrics);
            return {
              song: { musicId: s.musicId as number, difficulty: s.difficulty as string },
              power: num(part.power) ?? 0,
              mean,
              min: num(part.min) ?? mean,
              median: num(part.median) ?? mean,
              max: num(part.max) ?? mean,
              ...(sectionMetrics ? { sectionMetrics } : {}),
            };
          }),
      }
    : undefined;
  const parsedTiming = orderTiming(raw.timing);
  const parsedGekisoGuide = gekisoGuide(raw.gekisoGuide);
  const parsedJustWindow = justWindow(raw.justWindow);
  const parsedSection = sectionPerformance(raw.sectionPerformance);
  const parsedParking = teamParking(raw.parking);
  const bonusPercent = num(raw.bonusPercent);
  return { rank: num(raw.rank) ?? index + 1, rankCertified: raw.rankCertified === undefined ? inheritedRankProof : raw.rankCertified === true, leader: pair(raw.leader), others: [0, 1, 2, 3].length ? raw.others.map(pair) : [], power: num(raw.power) ?? 0, value: teamValue, orders,
    ...(bonusPercent !== null ? { bonusPercent } : {}),
    ...(levels ? { levels: teamLevels(raw.levels, levels) } : {}),
    ...(record(raw.song) && Number.isInteger(raw.song.musicId) && typeof raw.song.difficulty === "string" ? { song: { musicId: raw.song.musicId as number, difficulty: raw.song.difficulty } } : {}),
    ...(aggregate && aggregate.songs.length > 0 ? { aggregate } : {}),
    bestOrder: record(raw.bestOrder) ? stat(raw.bestOrder) : null,
    ...(parsedJustWindow ? { justWindow: parsedJustWindow } : {}),
    ...(parsedSection ? { sectionPerformance: parsedSection } : {}),
    ...(parsedTiming ? { timing: parsedTiming } : {}),
    ...(parsedGekisoGuide ? { gekisoGuide: parsedGekisoGuide } : {}),
    ...(parsedParking ? { parking: parsedParking } : {}),
    layout: { members: layout.members.map(int), snaps: layout.snaps.map(item => item === null ? null : int(item)) } };
}
function issues(raw: unknown): DeckIssue[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(record).map(item => ({ path: String(item.path ?? ""), code: String(item.code ?? ""), message: String(item.message ?? "") }));
}

/** Parse an answer text; throws on a text that is not an answer of this format. */
export function parseDeckAnswer(json: string): DeckAnswer {
  const raw: unknown = JSON.parse(json);
  if (!record(raw) || raw.format !== ANSWER_FORMAT) throw new Error("Not a recommendation answer");
  const status = raw.status;
  if (status !== "ok" && status !== "incomplete" && status !== "invalid" && status !== "failed") throw new Error("Unknown answer status");
  let result: DeckAnswer["result"] = null;
  if (status === "ok" && record(raw.result)) {
    const r = raw.result, o = record(r.optimality) ? r.optimality : {};
    const phase = r.phase === "preprocess" || r.phase === "search" || r.phase === "proof" || r.phase === "done" ? r.phase : "search";
    const account = record(r.account) && record(r.account.cards) ? r.account.cards : {};
    if (r.aggregation !== undefined && r.aggregation !== "expected" && r.aggregation !== "maximum") throw new Error("Unknown result aggregation");
    const metric = record(r.metric) ? r.metric : {};
    const levels = metric.kind === "combined" ? planLevels(metric.levels) : null;
    if (levels && r.aggregation === "maximum" && (!record(r.goal) || r.goal.kind !== "skip")) throw new Error("Invalid reward plan result");
    result = {
      ...(levels ? { levels } : {}),
      phase, elapsedMs: num(r.elapsedMs),
      ...(record(r.coverage) ? { coverage: { covered: int(r.coverage.covered), total: int(r.coverage.total), proven: int(r.coverage.proven) } } : {}),
      aggregation: r.aggregation === "maximum" ? "maximum" : "expected",
      goalKind: record(r.goal) && typeof r.goal.kind === "string" ? r.goal.kind : null,
      exitReason: typeof r.exitReason === "string" ? r.exitReason : null,
      metric: record(r.metric) && typeof r.metric.kind === "string" ? r.metric.kind : record(r.goal) && r.goal.kind === "power" ? "power" : "score",
      play: record(r.goal) && record(r.goal.play) && num(r.goal.play.judged) !== null && num(r.goal.play.misses) !== null
        ? { judged: r.goal.play.judged as number, misses: r.goal.play.misses as number } : null,
      optimality: { proven: o.proven === true, lowerBound: num(o.lowerBound), upperBound: num(o.upperBound), fraction: num(o.fraction) },
      teams: Array.isArray(r.teams) ? r.teams.map((raw, index) => team(raw, index, o.proven === true, levels)) : [],
      coversAllOwnedCards: account.coversAllOwnedCards !== false,
    };
  }
  return { final: raw.final === true, status, missing: issues(raw.missing), errors: issues(raw.errors), result };
}

/**
 * What an answer to the request that rates challenge points says they are worth: its best team's exact value for
 * the `cost` challenge points the challenge live spends. Null for an answer without a team.
 */
export function challengeWorth(answer: DeckAnswer, cost: number): ChallengeWorth | null {
  const exact = answer.result?.teams[0]?.value?.payoff?.exact;
  return exact ? { value: exact, cost } : null;
}

/** A solver answer whose WASM ran out of memory: the message the page shows instead of a generic crash. */
export const isOutOfMemory = (message: string): boolean => /out of memory|memory access out of bounds|allocation|RangeError.*memory/i.test(message);

/** The player growth areas an issue can point at. */
export type DeckPlayerIssueArea = "characters" | "bandItems" | "memory";

/** What an issue asks of the user. */
export type DeckIssueTarget =
  | { kind: "card"; cardKind: CardKind; masterId: string; field: CardFieldName | null; card: BoxCard | null }
  | { kind: "vip" }
  | { kind: "player"; area: DeckPlayerIssueArea; fieldKey?: string }
  | { kind: "request" }
  | { kind: "other" };

const CARD_FIELDS: Readonly<Record<string, CardFieldName>> = {
  _exp: "level", _awakeCount: "awake", _rank: "rank", _liveSkillLevel: "liveSkillLevel", _performanceSkillLevel: "gekisouSkillLevel",
};

/** The player growth field an issue names, when its message carries one. */
function playerIssueFieldKey(area: DeckPlayerIssueArea, message: string): string | undefined {
  if (area === "memory") return "memory";
  if (area === "bandItems") {
    const id = /band item _masterId (\d+)/.exec(message)?.[1] ?? /band item (\d+) is not listed/.exec(message)?.[1];
    return id ? `bandItem.${id}` : undefined;
  }
  const id = /character _masterId (\d+)/.exec(message)?.[1]
    ?? /characters (\d+)/.exec(message)?.[1];
  return id ? `characterRank.${id}` : undefined;
}

/**
 * Map an issue back to the Box: a card (by the `_masterId` the message names, the list the path names and the field
 * the path ends with), the declared VIP rank, a player area, or the request.
 */
export function issueTarget(issue: DeckIssue, box: CardBox | null): DeckIssueTarget {
  const { path } = issue;
  if (path.startsWith("declared._vip")) return { kind: "vip" };
  const list = /^_player\._(memberCards|supportCards)\[\d+\](?:\.(_\w+))?/.exec(path);
  if (list) {
    const cardKind: CardKind = list[1] === "memberCards" ? "member" : "snap";
    const masterId = /_masterId (\d+)/.exec(issue.message)?.[1];
    if (!masterId) return { kind: "other" };
    const field = list[2] ? CARD_FIELDS[list[2]] ?? null : null;
    const card = box?.cards.find(item => item.kind === cardKind && item.identity.value === masterId) ?? null;
    return { kind: "card", cardKind, masterId, field: cardKind === "snap" && (field === "awake" || field === "liveSkillLevel" || field === "gekisouSkillLevel") ? null : field, card };
  }
  if (path.startsWith("_player._characters")) return playerTarget("characters", issue.message);
  if (path.startsWith("_player._bandItems")) return playerTarget("bandItems", issue.message);
  if (path.startsWith("_player._memory")) return playerTarget("memory", issue.message);
  if (path === "request" || /^(goal|metric|aggregation|constraints|eventIds|eventContext|room|limits|k)\b/.test(path)) return { kind: "request" };
  return { kind: "other" };
}

function playerTarget(area: DeckPlayerIssueArea, message: string): DeckIssueTarget {
  const fieldKey = playerIssueFieldKey(area, message);
  return { kind: "player", area, ...(fieldKey ? { fieldKey } : {}) };
}

/** Issues grouped for the page: per card (in Box order), then VIP, player areas, the request and the rest. */
export interface DeckIssueGroups {
  cards: { card: BoxCard | null; cardKind: CardKind; masterId: string; fields: CardFieldName[]; issues: DeckIssue[] }[];
  vip: DeckIssue[];
  player: { area: DeckPlayerIssueArea; fieldKey?: string; issues: DeckIssue[] }[];
  request: DeckIssue[];
  other: DeckIssue[];
}
export function groupIssues(answer: DeckAnswer, box: CardBox | null): DeckIssueGroups {
  const groups: DeckIssueGroups = { cards: [], vip: [], player: [], request: [], other: [] };
  for (const issue of [...answer.errors, ...answer.missing]) {
    const target = issueTarget(issue, box);
    if (target.kind === "card") {
      let entry = groups.cards.find(item => item.cardKind === target.cardKind && item.masterId === target.masterId);
      if (!entry) groups.cards.push(entry = { card: target.card, cardKind: target.cardKind, masterId: target.masterId, fields: [], issues: [] });
      if (target.field && !entry.fields.includes(target.field)) entry.fields.push(target.field);
      entry.issues.push(issue);
    } else if (target.kind === "vip") groups.vip.push(issue);
    else if (target.kind === "player") {
      let entry = groups.player.find(item => item.area === target.area);
      if (!entry) groups.player.push(entry = { area: target.area, ...(target.fieldKey ? { fieldKey: target.fieldKey } : {}), issues: [] });
      else if (!entry.fieldKey && target.fieldKey) entry.fieldKey = target.fieldKey;
      entry.issues.push(issue);
    } else if (target.kind === "request") groups.request.push(issue);
    else groups.other.push(issue);
  }
  const order = (entry: DeckIssueGroups["cards"][number]) => entry.card ? box!.cards.indexOf(entry.card) : Number.MAX_SAFE_INTEGER;
  groups.cards.sort((a, b) => order(a) - order(b));
  return groups;
}
