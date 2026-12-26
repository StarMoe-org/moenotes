import type { MusicDifficulty } from "@/lib/music/difficulty";
import { activeSongRules, type DeckArenaRule, type DeckSongRules } from "./arena";
import type { DeckEventEffect } from "./manual-event";
import { EVENT_REWARDS, MAX_TERM_WEIGHT, defaultRewardPlan, rewardLayout, rewardLevels, statedTerms,
  type ChallengeWorth, type EventReward, type RewardLayout, type RewardPlan, type RewardTerm } from "./reward-mix";

/**
 * What a team is for, in the player's terms, and the solver request (`ournotes-deck.recommendation-request/2`) each
 * goal sends. Event goals exist only while an event is held.
 */
export const EVENT_GOALS = ["challenge", "challengeSkip", "try", "trySkip", "challengePoints", "eventPoints", "eventItems"] as const;
export const EVERYDAY_GOALS = ["battle", "mission", "arena", "free", "skip", "power"] as const;
export const DECK_GOALS = [...EVENT_GOALS, ...EVERYDAY_GOALS] as const;
export type DeckGoal = typeof DECK_GOALS[number];
export const DEFAULT_DECK_GOAL: DeckGoal = "battle";
/** Aggregate the reachable random outcomes while keeping the declared play fixed. */
export type DeckAggregation = "expected" | "maximum";
/** Cumulative-counter delivery timing within legal base-judgement windows for ordinary maximum-score searches. */
export type DeckCumulativeTiming = "nominal" | "best" | "worst";
/** Native simulation frame rates (Hz) supported for normal played lives (`7f80fa3`, `6e20f08`). */
export const DECK_FRAME_RATES = [30, 60, 90, 120] as const;
export type DeckFrameRate = (typeof DECK_FRAME_RATES)[number];
export const DEFAULT_JUST_WINDOW_BASE_MS = 25;
export const DEFAULT_JUST_WINDOW_COVERAGE_PERCENT = 80;
export const MAX_GEKISO_INPUT_COUNT = 2_147_483_647;
export type DeckJustWindowMode = "off" | "steady" | "partial";
export interface DeckJustWindowPolicy {
  minimumMs: number;
  minCoverage: number;
  minDurationMs: number;
  minContinuousMs: number;
}
export const isEventGoal = (goal: DeckGoal): boolean => (EVENT_GOALS as readonly string[]).includes(goal);
export const isEventPayoffGoal = (goal: DeckGoal): boolean => goal === "challengePoints" || goal === "eventPoints" || goal === "eventItems";

/** Where an event live is played. */
export const DECK_VENUES = ["battleLive", "missionLive", "arenaLive", "freeLive", "challengeLive", "tryLive", "skip", "challengeSkip", "trySkip"] as const;
export type DeckVenue = typeof DECK_VENUES[number];
export const goalVenues = (goal: DeckGoal): readonly DeckVenue[] => goal === "challengePoints"
  ? DECK_VENUES.filter(venue => venue !== "challengeLive" && venue !== "challengeSkip") : DECK_VENUES;
/** Boosts spent on a battle, free or skipped live: 0..10. A challenge live spends challenge points instead. */
export const MAX_BOOST = 10;
export const CHALLENGE_POINT_COSTS = [200, 400, 800, 1600] as const;
export type ChallengePointCost = typeof CHALLENGE_POINT_COSTS[number];

export const REQUEST_FORMAT = "ournotes-deck.recommendation-request/2";
/** Default teams returned per run. */
export const RECOMMENDATION_COUNT = 5;
export const RESULT_COUNT_CHOICES = [1, 3, 5, 10, 20] as const;
export const MAX_RESULT_COUNT = 100;
/** Search time limits a player can choose, in seconds; null searches until the optimum is proven. */
export const TIME_LIMIT_CHOICES = [30, 60, 120, 300, null] as const;
export type DeckTimeLimit = typeof TIME_LIMIT_CHOICES[number];
export const DEFAULT_TIME_LIMIT: DeckTimeLimit = 60;
/** `MasterReward` resource type of an item. */
const ITEM_RESOURCE_TYPE = 1;

export interface DeckChallengeMusic { id: number; musicId: number; musicType?: number }

/** Whether an event defines at least one challenge live song. */
export function eventHasChallengeSongs(event: Pick<DeckEvent, "challengeMusics"> | null | undefined): boolean {
  return (event?.challengeMusics.length ?? 0) > 0;
}

/** Whether an event defines at least one trial song (`MasterTryMusic`). */
export function eventHasTrySongs(event: Pick<DeckEvent, "tryMusics"> | null | undefined): boolean {
  return (event?.tryMusics?.length ?? 0) > 0;
}

/** Whether a goal is available for the given event (`challenge*` need challenge songs; `try*` need trial songs). */
export function isGoalAvailableForEvent(
  goal: DeckGoal,
  event: Pick<DeckEvent, "challengeMusics" | "tryMusics"> | null | undefined,
): boolean {
  if (goal === "challenge" || goal === "challengeSkip") return eventHasChallengeSongs(event);
  if (goal === "try" || goal === "trySkip") return eventHasTrySongs(event);
  return true;
}

/** Whether an event payoff venue is available for the given event (`challenge*` / `try*` need event songs). */
export function isVenueAvailableForEvent(
  venue: DeckVenue,
  event: Pick<DeckEvent, "challengeMusics" | "tryMusics"> | null | undefined,
): boolean {
  if (venue === "challengeLive" || venue === "challengeSkip") return eventHasChallengeSongs(event);
  if (venue === "tryLive" || venue === "trySkip") return eventHasTrySongs(event);
  return true;
}

/** Return a patch that switches away from challenge/try goals or venues when the active event has no such songs. */
export function reconcileGoalForEvent(
  input: Pick<DeckGoalInput, "goal" | "venue">,
  event: Pick<DeckEvent, "challengeMusics" | "tryMusics"> | null | undefined,
): Partial<DeckGoalInput> | null {
  if (!event) return null;
  if (!eventHasChallengeSongs(event)) {
    if (input.goal === "challenge" || input.goal === "challengeSkip") {
      return { goal: "eventPoints", venue: "freeLive" };
    }
    if (isEventPayoffGoal(input.goal) && (input.venue === "challengeLive" || input.venue === "challengeSkip")) {
      return { venue: "freeLive" };
    }
  }
  if (!eventHasTrySongs(event)) {
    if (input.goal === "try" || input.goal === "trySkip") {
      return { goal: "eventPoints", venue: "freeLive" };
    }
    if (isEventPayoffGoal(input.goal) && (input.venue === "tryLive" || input.venue === "trySkip")) {
      return { venue: "freeLive" };
    }
  }
  return null;
}

/** Return the common song attribute (`1..5` or `99`) when a list of event songs shares one; else `0`. */
function sharedEventMusicType(musics: readonly DeckChallengeMusic[] | undefined): number {
  if (!musics || !musics.length) return 0;
  const types = new Set(
    musics
      .map((row) => row.musicType)
      .filter((t): t is number => typeof t === "number" && ((t >= 1 && t <= 5) || t === 99)),
  );
  return types.size === 1 ? [...types][0]! : 0;
}

/** Return the common song attribute (`1..5` or `99`) when a challenge event sets one on all challenge songs; else `0`. */
export function challengeEventMusicType(event: Pick<DeckEvent, "challengeMusics"> | null | undefined): number {
  return sharedEventMusicType(event?.challengeMusics);
}

/** Return the common song attribute (`1..5` or `99`) when a try event sets one on all trial songs; else `0`. */
export function tryEventMusicType(event: Pick<DeckEvent, "tryMusics"> | null | undefined): number {
  return sharedEventMusicType(event?.tryMusics);
}
export interface DeckArenaMusic { id: number; musicId: number }
/** A master event as the deck page reads it; times are master dates with their server offset. */
export interface DeckEvent {
  id: number;
  name: string;
  startAt: string;
  endAt: string;
  /** The event item an event live yields, or null. */
  itemId: number | null;
  challengeMusics: readonly DeckChallengeMusic[];
  tryMusics?: readonly DeckChallengeMusic[];
  /** Optional raw event effect rows used as a template for simulated/manual event bonus planning. */
  effects?: readonly DeckEventEffect[];
}

/** The event held at `now` (ms since the epoch); with several, the one ending first. */
export function heldEvent(events: readonly DeckEvent[], now: number, parse: (date: string) => number | null): DeckEvent | null {
  let held: { event: DeckEvent; end: number } | null = null;
  for (const event of events) {
    const start = parse(event.startAt), end = parse(event.endAt);
    if (start === null || end === null || now < start || now >= end) continue;
    if (!held || end < held.end) held = { event, end };
  }
  return held?.event ?? null;
}

/** Everything the goal controls set. Inputs a goal does not read are ignored when its request is built. */
export interface DeckGoalInput {
  goal: DeckGoal;
  aggregation: DeckAggregation;
  /** Ordinary maximum-score goal only: optimize or lower-bound cumulative-Snap delivery timing (`best` / `worst`), or keep `nominal`. */
  cumulativeTiming?: DeckCumulativeTiming;
  /** Ordinary played live frame rate (`30` / `60` / `90` / `120` Hz, default `60`). */
  frameRate?: DeckFrameRate;
  allSongs?: boolean;
  /** Multi-song search mode when `allSongs` is enabled on score goals: per-song top teams (`individual`) or one shared formation maximizing average score (`mean`). */
  multiSongMode?: "individual" | "mean";
  /** Optional song attribute / Gekisou range mission overrides for non-Arena played/skip goals. */
  songRules?: DeckSongRules;
  /** Event payoff goals: how the other rewards of the same live take part in the ranking. */
  rewards: RewardPlan;
  musicId: number | null;
  difficulty: MusicDifficulty;
  /** `MasterChallengeMusic._id` of the chosen challenge song: the venue's, or the one that rates challenge points. */
  challengeMusicId: number | null;
  /** `MasterTryMusic._id` of the chosen trial song. */
  tryMusicId?: number | null;
  /** The difficulty of the challenge live that rates challenge points. */
  rateDifficulty: MusicDifficulty;
  venue: DeckVenue;
  /** Teams returned per run (`1..100`, default `5`). */
  resultCount?: number;
  arenaMusicId: number | null;
  /** 1.1.0.100+ Gekiso Arena league/regulation rule; null when Auto schedule has no active season/regulation. */
  arenaRule?: DeckArenaRule | null;
  /** Multi-song pool for Gekiso Arena (`shared` or `individual` mode). */
  arenaSongEntries?: readonly { musicId: number; difficulty: MusicDifficulty }[];
  /** Gekisou range placement (1..5, default 1). */
  gekisouRank?: number;
  /** Per-range Gekisou placements (Ranges 1..3, each 1..5). */
  gekisouRanks?: readonly [number, number, number];
  /** Gekisou minimum opening COMBO BONUS (`1..=2147483647`, default `1`). */
  minComboBonus?: number;
  /** Gekisou JUST window constraint mode (`off` | `steady` permanent | `partial` skill-covered). */
  justWindowMode?: DeckJustWindowMode;
  /** Gekisou steady/partial JUST tap window target unit (`+%` over base tap window or `±ms` half-window). */
  justWindowUnit?: "percent" | "ms";
  justWindowPercent?: number;
  justWindowMs?: number;
  /** Minimum covered-note percentage (`0..100`) per section when `justWindowMode === "partial"`. */
  justWindowCoveragePercent?: number;
  /** Minimum covered duration (seconds) per section when `justWindowMode === "partial"`. */
  justWindowDurationSec?: number;
  /** Minimum longest continuous covered window (seconds) per section when `justWindowMode === "partial"`. */
  justWindowContinuousSec?: number;
  /** Base JUST tap half-window in ms from `MasterLiveJudgementTiming` (`25` ms default). */
  baseJustWindowMs?: number;
  /** Gekisou LUCK sampling mode (`auto` nominal/4-root vs `manual` seed count `0..n`). */
  luckSamplingMode?: "auto" | "manual";
  luckSamples?: number;
  playMode: "accuracy" | "pattern";
  missEvery: number;
  boosts: number;
  /** When the search stops with its best teams so far, unproven; null runs until it proves the optimum. */
  timeLimit: DeckTimeLimit;
  challengePoints: ChallengePointCost;
  /** Whole percents. */
  greatPercent: number;
  goodPercent?: number;
  badPercent?: number;
  missPercent?: number;
  justPercent: number;
  /** Power: count the chosen song's attribute and tag bonuses. */
  powerSong: boolean;
  /** Power: count the held event's parameter bonus. */
  eventParameter: boolean;
  /** Event room grading mode (`battle` vs `solo`) and room player count (`1..5`). */
  rewardRoomMode?: "battle" | "solo";
  rewardPlayers?: number;
  /** Battle event points: the other players' average score, or null for "the same as mine". */
  othersAverageScore: number | null;
}

export const defaultDeckGoalInput = (goal: DeckGoal = DEFAULT_DECK_GOAL): DeckGoalInput => ({
  goal, aggregation: "expected", rewards: defaultRewardPlan(), musicId: null, difficulty: "expert", challengeMusicId: null, tryMusicId: null, rateDifficulty: "expert", venue: "freeLive", boosts: 0, challengePoints: 200, resultCount: RECOMMENDATION_COUNT, timeLimit: DEFAULT_TIME_LIMIT,
  arenaMusicId: null,
  playMode: "accuracy", missEvery: 0,
  greatPercent: 0, justPercent: 100, powerSong: false, eventParameter: true, othersAverageScore: null,
});

/** Effective Top-K result count (`1..MAX_RESULT_COUNT`). */
export function effectiveResultCount(input: Partial<Pick<DeckGoalInput, "resultCount">>, overrideTeams?: number): number {
  const raw = overrideTeams ?? input.resultCount ?? RECOMMENDATION_COUNT;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return RECOMMENDATION_COUNT;
  return Math.min(MAX_RESULT_COUNT, Math.max(1, Math.trunc(raw)));
}

/** The solver goal kind a goal input runs as. */
export function solverGoalKind(input: Pick<DeckGoalInput, "goal" | "venue">): string {
  switch (input.goal) {
    case "battle": return "battleLive";
    case "mission": return "missionLive";
    case "arena": return "arenaLive";
    case "skip": case "challengeSkip": case "trySkip": return "skip";
    case "free": return "freeLive";
    case "power": return "power";
    case "challenge": return "challengeLive";
    case "try": return "tryLive";
    case "challengePoints": case "eventPoints": case "eventItems":
      return input.venue === "challengeSkip" || input.venue === "trySkip" ? "skip" : input.venue;
  }
}
/** The solver metric kind, or null for power: the event payoff of event goals, otherwise the score. */
export function solverMetricKind(goal: DeckGoal): string | null {
  return goal === "power" ? null : isEventPayoffGoal(goal) ? goal : "score";
}
/** Whether the goal input plays a live with Gekisou sections. */
export const playsGekisou = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean => ["battleLive", "missionLive", "arenaLive"].includes(solverGoalKind(input));
export const isChallengeInput = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean => input.goal === "challenge" || input.goal === "challengeSkip" || isEventPayoffGoal(input.goal) && ["challengeLive", "challengeSkip"].includes(input.venue);
export const isTryInput = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean => input.goal === "try" || input.goal === "trySkip" || isEventPayoffGoal(input.goal) && ["tryLive", "trySkip"].includes(input.venue);
export const isNetworkInput = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean => ["battleLive", "arenaLive"].includes(solverGoalKind(input));
/** Whether the goal input reads a play style (a played live; not power or a skip). */
export const readsAccuracy = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean => !["power", "skip"].includes(solverGoalKind(input));
/** Whether a goal supports optimizing one shared formation for average score across all songs. */
export const supportsCrossSongMean = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean =>
  !isEventPayoffGoal(input.goal) && ["freeLive", "challengeLive", "tryLive", "battleLive", "missionLive"].includes(solverGoalKind(input));
/** Retain the objective preference for supported non-Gekisou played lives. */
export const effectiveAggregation = (input: Pick<DeckGoalInput, "goal" | "venue"> & Partial<Pick<DeckGoalInput, "aggregation" | "arenaRule" | "allSongs" | "multiSongMode">>): DeckAggregation =>
  readsAccuracy(input)
  && !(solverGoalKind(input) === "arenaLive" && (input.arenaRule?.mode === "shared" || input.arenaRule?.objective === "sections"))
  && !(input.allSongs && input.multiSongMode === "mean" && supportsCrossSongMean(input))
    ? input.aggregation ?? "expected"
    : "expected";
/** Whether a goal supports best/worst cumulative-counter delivery timing (`freeLive` / `challengeLive` maximum score). */
export const supportsCumulativeTiming = (
  input: Pick<DeckGoalInput, "goal" | "venue"> & Partial<Pick<DeckGoalInput, "aggregation" | "arenaRule" | "allSongs" | "multiSongMode">>,
): boolean =>
  !isEventPayoffGoal(input.goal)
  && ["freeLive", "challengeLive"].includes(solverGoalKind(input))
  && effectiveAggregation(input) === "maximum";
/** Active cumulative-delivery timing mode for the given goal input. */
export const effectiveCumulativeTiming = (
  input: Pick<DeckGoalInput, "goal" | "venue"> & Partial<Pick<DeckGoalInput, "aggregation" | "cumulativeTiming" | "arenaRule" | "allSongs" | "multiSongMode">>,
): DeckCumulativeTiming =>
  supportsCumulativeTiming(input) && (input.cumulativeTiming === "best" || input.cumulativeTiming === "worst")
    ? input.cumulativeTiming
    : "nominal";

/** Whether a goal supports selectable native frame rate (`30` / `60` / `90` / `120` Hz). */
export const supportsFrameRate = (input: Pick<DeckGoalInput, "goal" | "venue">): boolean =>
  readsAccuracy(input) && !playsGekisou(input);

export const effectiveFrameRate = (
  input: Pick<DeckGoalInput, "goal" | "venue"> & Partial<Pick<DeckGoalInput, "frameRate">>,
): DeckFrameRate =>
  supportsFrameRate(input) && input.frameRate && (DECK_FRAME_RATES as readonly number[]).includes(input.frameRate)
    ? input.frameRate
    : 60;

function rawJustWindowTargetMs(
  input: Partial<Pick<DeckGoalInput, "justWindowUnit" | "justWindowPercent" | "justWindowMs" | "baseJustWindowMs">>,
): number {
  const unit = input.justWindowUnit ?? "percent";
  if (unit === "ms") {
    const ms = input.justWindowMs ?? 0;
    return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  const pct = input.justWindowPercent ?? 0;
  if (typeof pct !== "number" || !Number.isFinite(pct) || pct <= 0) return 0;
  const base = typeof input.baseJustWindowMs === "number" && Number.isFinite(input.baseJustWindowMs) && input.baseJustWindowMs > 0
    ? input.baseJustWindowMs
    : DEFAULT_JUST_WINDOW_BASE_MS;
  return Number((base * (1 + pct / 100)).toFixed(4));
}

/** Resolved minimum steady JUST tap half-window in ms (`0` when unset or in `off`/`partial` mode). */
export function effectiveMinJustWindowMs(
  input: Partial<Pick<DeckGoalInput, "justWindowMode" | "justWindowUnit" | "justWindowPercent" | "justWindowMs" | "baseJustWindowMs">>,
): number {
  if (input.justWindowMode === "off" || input.justWindowMode === "partial") return 0;
  return rawJustWindowTargetMs(input);
}

/** Resolved partial skill-covered JUST window policy (`null` unless `justWindowMode === "partial"` with a positive target). */
export function effectiveJustWindowPolicy(
  input: Partial<Pick<DeckGoalInput,
    "justWindowMode" | "justWindowUnit" | "justWindowPercent" | "justWindowMs" | "baseJustWindowMs"
    | "justWindowCoveragePercent" | "justWindowDurationSec" | "justWindowContinuousSec">>,
): DeckJustWindowPolicy | null {
  if (input.justWindowMode !== "partial") return null;
  const minimumMs = rawJustWindowTargetMs(input);
  if (minimumMs <= 0) return null;
  const rawPct = input.justWindowCoveragePercent ?? DEFAULT_JUST_WINDOW_COVERAGE_PERCENT;
  const minCoverage = typeof rawPct === "number" && Number.isFinite(rawPct)
    ? Number((Math.max(0, Math.min(100, rawPct)) / 100).toFixed(4))
    : DEFAULT_JUST_WINDOW_COVERAGE_PERCENT / 100;
  const toMs = (sec: number | undefined) =>
    typeof sec === "number" && Number.isFinite(sec) && sec > 0
      ? Math.min(MAX_GEKISO_INPUT_COUNT, Math.round(sec * 1000))
      : 0;
  return {
    minimumMs,
    minCoverage,
    minDurationMs: toMs(input.justWindowDurationSec),
    minContinuousMs: toMs(input.justWindowContinuousSec),
  };
}

type RewardInput = Pick<DeckGoalInput, "goal"> & Partial<Pick<DeckGoalInput, "venue" | "rewards">>;
/** The rewards a goal input can count beside its own. A challenge live spends challenge points and earns none. */
export const mixableRewards = (input: Pick<DeckGoalInput, "goal"> & Partial<Pick<DeckGoalInput, "venue">>): readonly EventReward[] =>
  EVENT_REWARDS.filter(kind => kind !== input.goal && !(kind === "challengePoints" && ["challengeLive", "challengeSkip"].includes(input.venue ?? "freeLive")));
/** How an event payoff goal counts the other rewards of its venue; null while it ranks by its own reward alone. */
export const rewardLayoutOf = (input: RewardInput): RewardLayout | null =>
  isEventPayoffGoal(input.goal) && input.rewards ? rewardLayout(input.goal as EventReward, input.rewards, mixableRewards(input)) : null;
/** Whether challenge points are rated by the best challenge-live team, which is solved before the goal itself. */
export const usesChallengeRate = (input: RewardInput): boolean => rewardLayoutOf(input)?.auto === true;
export const usesEventItemRewards = (input: RewardInput): boolean => {
  const layout = rewardLayoutOf(input);
  return input.goal === "eventItems" || !!layout && (layout.converted.includes("eventItems") || layout.ties.includes("eventItems"));
};
/** The challenge live that rates challenge points: the goal's own reward plan on the chosen challenge song. */
export const challengeRateInput = (input: DeckGoalInput): DeckGoalInput => ({ ...input, allSongs: false, multiSongMode: "individual", venue: "challengeLive", difficulty: input.rateDifficulty });

/** Event objectives and event-boosted power require the held event's data. */
export const usesEventData = (input: Pick<DeckGoalInput, "goal" | "eventParameter">): boolean => isEventGoal(input.goal) || input.goal === "power" && input.eventParameter;

/** `DeckSolver.capabilities()`: what the loaded engine computes. */
export interface DeckSolverCapabilities {
  goals: readonly string[];
  metrics: Readonly<Record<string, readonly string[]>>;
  aggregations?: Partial<Record<DeckAggregation, Readonly<Record<string, readonly string[]>>>>;
  accuracy: { great: boolean; good?: boolean; bad?: boolean; miss?: boolean; just: boolean };
  patternPlay?: boolean;
  crossSong?: boolean;
  crossSongMean?: boolean;
  songRules?: boolean;
  resume?: boolean;
  eventItemRewards?: { selection: "exactResultGrade"; eventGroupField: "eventGroup"; rowsPerGrade: 1; probabilityMarker: 10000 };
  /** Combined metrics: levels compared in turn, each the expected weighted sum of several metrics with integer weights. */
  combinedMetric?: { maxLevels: number; maxTerms: number; maxWeight: number; goals?: readonly string[] };
  /** Gekisou lives with LUCK missions are computed. */
  luckMissions?: boolean;
  /** Plays with Great judgements are computed in LUCK lives, where a held judgement conversion changes the draws. */
  luckGreatConversions?: boolean;
  /** 1.1.0.100+ Gekiso Arena league/regulation rules and shared 5-song formation search. */
  arenaRules?: boolean;
  /** Gekiso Arena range-victory / section-priority search (`arena.objective = "sections"`). */
  arenaSections?: boolean;
  /** Gekisou range placements 1..5. */
  gekisouRank?: boolean;
  /** Per-range Gekisou placements `[r1, r2, r3]` (1..5). */
  gekisouRangeRanks?: boolean;
  /** Manual / simulated event bonus overrides (`eventEffects`) for future or custom event planning. */
  manualEventBonuses?: boolean;
  /** Fast single-card upgrade impact ranking (`evaluateGrowth`) on solved teams. */
  teamGrowth?: boolean;
  /** Optimal input timing and note-level guide fields (`planIsOptimal`, `frameOriginMs`, `inputTimesMs`). */
  optimalTimingGuide?: boolean;
  /** Gekisou timing guide (`timeline.guide`). */
  gekisoTimingGuide?: boolean;
  /** Exact event point parking calculator attached to event-PT results. */
  eventParking?: boolean;
  /** Best/worst cumulative-counter delivery timing optimization (`cumulativeTiming: "best" | "worst"`). */
  cumulativeTiming?: boolean;
  /** Supported frame rates (Hz) for ordinary played lives. */
  frameRates?: readonly number[];
  /** Bounded Gekisou mission member counts (`[COMBO, LUCK, JUST]`, sum <= 5). */
  minMissionMembers?: boolean;
  /** Gekisou minimum opening COMBO BONUS (`minComboBonus`). */
  minComboBonus?: boolean;
  /** Gekisou steady JUST tap window floor (`minJustWindowMs`). */
  minJustWindow?: boolean;
  /** Gekisou partial skill-covered JUST window policy (`justWindow`). */
  justWindowCoverage?: boolean;
  /** Configurable LUCK simulation seed counts (`luckSamples`). */
  luckSampling?: boolean;
  /** Supported event reward room grading modes (`battle` / `solo`). */
  rewardRoomModes?: readonly string[];
}

export function parseCapabilities(json: string | null): DeckSolverCapabilities | null {
  if (json === null) return null;
  let value: unknown;
  try { value = JSON.parse(json); } catch { return null; }
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const strings = (list: unknown) => Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  const numbers = (list: unknown) => Array.isArray(list) ? list.filter((item): item is number => typeof item === "number" && Number.isFinite(item)) : [];
  const metricMap = (value: unknown): Record<string, string[]> => {
    const map: Record<string, string[]> = {};
    if (value && typeof value === "object" && !Array.isArray(value)) for (const [kind, list] of Object.entries(value)) map[kind] = strings(list);
    return map;
  };
  const metrics = metricMap(raw.metrics);
  const aggregations: DeckSolverCapabilities["aggregations"] = {};
  if (raw.aggregations && typeof raw.aggregations === "object") for (const key of ["expected", "maximum"] as const) {
    const map = (raw.aggregations as Record<string, unknown>)[key];
    if (map !== undefined) aggregations[key] = metricMap(map);
  }
  const accuracy = raw.accuracy && typeof raw.accuracy === "object" ? raw.accuracy as Record<string, unknown> : {};
  const rewards = raw.eventItemRewards as Record<string, unknown> | null | undefined;
  const eventItemRewards: DeckSolverCapabilities["eventItemRewards"] = rewards && typeof rewards === "object"
    && rewards.selection === "exactResultGrade" && rewards.eventGroupField === "eventGroup"
    && rewards.rowsPerGrade === 1 && rewards.probabilityMarker === 10000
    ? { selection: "exactResultGrade", eventGroupField: "eventGroup", rowsPerGrade: 1, probabilityMarker: 10000 } : undefined;
  const combined = raw.combinedMetric as Record<string, unknown> | null | undefined;
  const combinedMetric: DeckSolverCapabilities["combinedMetric"] = combined && typeof combined === "object"
    && combined.kind === "combined" && combined.objective === "lexicographicWeightedExpectedSums" && combined.weights === "integer"
    && Number.isSafeInteger(combined.maxLevels) && Number.isSafeInteger(combined.maxTerms) && Number.isSafeInteger(combined.maxWeight)
    && (combined.goals === undefined || Array.isArray(combined.goals) && combined.goals.every(kind => typeof kind === "string"))
    ? { maxLevels: combined.maxLevels as number, maxTerms: combined.maxTerms as number, maxWeight: combined.maxWeight as number,
      ...(combined.goals === undefined ? {} : { goals: strings(combined.goals) }) } : undefined;
  const frameRates = numbers(raw.frameRates);
  const rewardRoomModes = strings(raw.rewardRoomModes);
  return { goals: strings(raw.goals), metrics, aggregations, ...(eventItemRewards ? { eventItemRewards } : {}), ...(combinedMetric ? { combinedMetric } : {}),
    crossSong: raw.crossSong === true, crossSongMean: raw.crossSongMean === true, songRules: raw.songRules === true,
    resume: raw.resume === true, luckMissions: raw.luckMissions === true, luckGreatConversions: raw.luckGreatConversions === true,
    arenaRules: raw.arenaRules === true, arenaSections: raw.arenaSections === true,
    gekisouRank: raw.gekisouRank === true, gekisouRangeRanks: raw.gekisouRangeRanks === true,
    manualEventBonuses: raw.manualEventBonuses === true, teamGrowth: raw.teamGrowth === true,
    optimalTimingGuide: raw.optimalTimingGuide === true,
    gekisoTimingGuide: raw.gekisoTimingGuide === true,
    eventParking: raw.eventParking === true,
    cumulativeTiming: raw.cumulativeTiming === true,
    ...(frameRates.length ? { frameRates } : {}),
    minMissionMembers: raw.minMissionMembers === true,
    minComboBonus: raw.minComboBonus === true,
    minJustWindow: raw.minJustWindow === true,
    justWindowCoverage: raw.justWindowCoverage === true,
    luckSampling: raw.luckSampling === true,
    ...(rewardRoomModes.length ? { rewardRoomModes } : {}),
    patternPlay: raw.patternPlay === true || !!raw.patternPlay && typeof raw.patternPlay === "object",
    accuracy: {
      great: accuracy.great === true,
      ...(accuracy.good === true ? { good: true } : {}),
      ...(accuracy.bad === true ? { bad: true } : {}),
      ...(accuracy.miss === true ? { miss: true } : {}),
      just: accuracy.just === true,
    } };
}

/** Whether the engine computes a goal input's goal kind and metric. */
export function computes(
  capabilities: DeckSolverCapabilities,
  input: Pick<DeckGoalInput, "goal" | "venue"> & Partial<Pick<DeckGoalInput,
    "playMode" | "greatPercent" | "goodPercent" | "badPercent" | "missPercent" | "justPercent"
    | "aggregation" | "cumulativeTiming" | "frameRate" | "rewards" | "arenaRule" | "gekisouRank" | "gekisouRanks"
    | "minComboBonus" | "justWindowMode" | "justWindowUnit" | "justWindowPercent" | "justWindowMs"
    | "justWindowCoveragePercent" | "justWindowDurationSec" | "justWindowContinuousSec" | "baseJustWindowMs"
    | "luckSamplingMode" | "luckSamples" | "allSongs" | "multiSongMode" | "songRules">>,
): boolean {
  const layout = rewardLayoutOf(input);
  if (layout) {
    const combined = capabilities.combinedMetric;
    if (!combined || effectiveAggregation(input) !== "expected" || combined.goals && !combined.goals.includes(solverGoalKind(input))) return false;
    const kinds = [layout.base, ...layout.converted, ...layout.ties];
    if (1 + layout.ties.length > combined.maxLevels || kinds.length > combined.maxTerms || combined.maxWeight < MAX_TERM_WEIGHT
      || kinds.some(kind => !(capabilities.metrics[solverGoalKind(input)] ?? []).includes(kind))) return false;
    // The challenge live that rates challenge points earns the other rewards of the plan.
    if (layout.auto && (!capabilities.goals.includes("challengeLive") || combined.goals && !combined.goals.includes("challengeLive")
      || kinds.some(kind => kind !== "challengePoints" && !(capabilities.metrics.challengeLive ?? []).includes(kind)))) return false;
  }
  if (usesEventItemRewards(input)) {
    const rewards = capabilities.eventItemRewards;
    if (!rewards || rewards.selection !== "exactResultGrade" || rewards.eventGroupField !== "eventGroup"
      || rewards.rowsPerGrade !== 1 || rewards.probabilityMarker !== 10000) return false;
  }
  if (input.goal === "challengePoints" && ["challengeLive", "challengeSkip"].includes(input.venue)) return false;
  const kind = solverGoalKind(input), metric = solverMetricKind(input.goal);
  const arenaSections = kind === "arenaLive" && input.arenaRule?.objective === "sections";
  if (kind === "arenaLive" && input.arenaRule !== undefined) {
    if (!capabilities.arenaRules) return false;
    if (input.arenaRule?.mode === "shared" && (isEventPayoffGoal(input.goal) || effectiveAggregation(input) !== "expected")) return false;
    if (arenaSections && (!capabilities.arenaSections || isEventPayoffGoal(input.goal) || effectiveAggregation(input) !== "expected")) return false;
  }
  if (kind !== "power" && kind !== "arenaLive" && activeSongRules(input.songRules, playsGekisou(input)) && !capabilities.songRules) return false;
  if (input.allSongs && input.multiSongMode === "mean") {
    if (!capabilities.crossSongMean || !supportsCrossSongMean(input) || effectiveAggregation(input) !== "expected") return false;
  }
  if (playsGekisou(input)) {
    // Section-priority Arena ignores declared placements, so it does not need the rank capabilities.
    if (!arenaSections && input.gekisouRank !== undefined && input.gekisouRank !== 1 && !capabilities.gekisouRank) return false;
    if (!arenaSections && input.gekisouRanks && input.gekisouRanks.some(r => r !== (input.gekisouRank ?? 1)) && !capabilities.gekisouRangeRanks) return false;
    if ((input.minComboBonus ?? 1) > 1 && !capabilities.minComboBonus) return false;
    if (effectiveMinJustWindowMs(input) > 0 && !capabilities.minJustWindow) return false;
    if (effectiveJustWindowPolicy(input) !== null && !capabilities.justWindowCoverage) return false;
    if (input.luckSamplingMode === "manual" && (input.luckSamples ?? 0) > 0 && !capabilities.luckSampling) return false;
  }
  if (effectiveCumulativeTiming(input) !== "nominal" && !capabilities.cumulativeTiming) return false;
  const frameRate = effectiveFrameRate(input);
  if (frameRate !== 60 && !(capabilities.frameRates ?? []).includes(frameRate)) return false;
  if (input.playMode === "pattern" && readsAccuracy(input) && !capabilities.patternPlay) return false;
  if (readsAccuracy(input) && input.playMode !== "pattern") {
    if ((input.greatPercent ?? 0) !== 0 && !capabilities.accuracy.great) return false;
    if (!playsGekisou(input)) {
      if ((input.goodPercent ?? 0) !== 0 && !capabilities.accuracy.good) return false;
      if ((input.badPercent ?? 0) !== 0 && !capabilities.accuracy.bad) return false;
      if ((input.missPercent ?? 0) !== 0 && !capabilities.accuracy.miss) return false;
    }
    if (playsGekisou(input) && (input.justPercent ?? 100) !== 100 && !capabilities.accuracy.just) return false;
  }
  if (!capabilities.goals.includes(kind)) return false;
  const aggregation = effectiveAggregation(input);
  const metrics = capabilities.aggregations?.[aggregation] ?? (aggregation === "expected" ? capabilities.metrics : {});
  return metric === null || (metrics[kind] ?? []).includes(metric);
}
/** Whether any venue of a goal is computed; a goal whose venues are all unsupported is shown as coming soon. */
export function computesGoal(capabilities: DeckSolverCapabilities, goal: DeckGoal): boolean {
  const venues: readonly DeckVenue[] = isEventPayoffGoal(goal) ? goalVenues(goal) : ["freeLive"];
  return venues.some(venue => computes(capabilities, { goal, venue }));
}

/** What the goal input still needs before it can run. */
export type DeckGoalGap = "song" | "challengeSong" | "trySong" | "event" | "eventItem" | "arenaSong" | "arenaSchedule" | "play" | "rewardMix" | "rateSong" | null;
export function goalGap(input: DeckGoalInput, event: DeckEvent | null): DeckGoalGap {
  if (isEventGoal(input.goal) && !event) return "event";
  const layout = rewardLayoutOf(input);
  if (layout && (!statedTerms(layout, input.rewards) || effectiveAggregation(input) !== "expected")) return "rewardMix";
  if (usesEventItemRewards(input) && !event?.itemId) return "eventItem";
  if (layout?.auto && !event?.challengeMusics.some(row => row.id === input.challengeMusicId)) return "rateSong";
  const kind = solverGoalKind(input);
  if (readsAccuracy(input) && input.playMode === "pattern" && (!Number.isSafeInteger(input.missEvery) || input.missEvery < 0)) return "play";
  if (kind === "arenaLive" && input.arenaRule !== undefined) {
    if (!input.arenaRule) return "arenaSchedule";
    if (input.arenaRule.mode === "shared") {
      if (isEventPayoffGoal(input.goal) || effectiveAggregation(input) !== "expected") return "arenaSchedule";
      return (input.arenaSongEntries?.length ?? 0) > 0 || input.musicId !== null ? null : "arenaSong";
    }
    if (input.allSongs) return null;
    return (input.arenaSongEntries?.length ?? 0) > 0 || input.musicId !== null ? null : "arenaSong";
  }
  if (input.allSongs && kind !== "power") return null;
  if (kind === "arenaLive") return input.arenaMusicId === null ? "arenaSong" : null;
  if (isChallengeInput(input)) return input.challengeMusicId !== null && event?.challengeMusics.some(row => row.id === input.challengeMusicId) ? null : "challengeSong";
  if (isTryInput(input)) return input.tryMusicId != null && event?.tryMusics?.some(row => row.id === input.tryMusicId) ? null : "trySong";
  if (kind === "power") return input.powerSong && input.musicId === null ? "song" : null;
  return input.musicId === null ? "song" : null;
}

/** Card choices for this run only; excluded cards still count as owned. Member card and snap master IDs. */
export interface DeckRunConstraints {
  includeMembers: readonly string[];
  includeSnaps?: readonly string[];
  excludeMembers: readonly string[];
  excludeSnaps: readonly string[];
  leader?: string | null;
  noSnaps?: boolean;
  /** Minimum COMBO, LUCK, and JUST Gekisou member counts (`0..=5`, sum `<= 5`). */
  minMissionMembers?: readonly [number, number, number];
}

/** JST DateTime ticks (100 ns since 0001-01-01, wall clock in UTC+9) of an epoch time in ms. */
export function jstTicks(epochMs: number): string {
  const ms = BigInt(Math.trunc(epochMs)) + 9n * 3_600_000n;
  return String(ms * 10_000n + 621_355_968_000_000_000n);
}

const fraction = (percent: number) => Math.round(Math.min(100, Math.max(0, percent))) / 100;
const ids = (values: readonly string[]) => values.map(value => {
  if (!/^[1-9][0-9]*$/.test(value)) throw new Error("Card IDs must be positive integers");
  return value;
});

/** The levels a goal input ranks by, or null for a goal ranked by one reward. `worth` rates challenge points for a plan that reads it. */
export function requestLevels(input: DeckGoalInput, worth: ChallengeWorth | null = null): RewardTerm[][] | null {
  const layout = rewardLayoutOf(input);
  if (!layout) return null;
  const levels = rewardLevels(layout, input.rewards, worth);
  if (!levels) throw new Error(layout.auto && !worth ? "The worth of a challenge point is not known yet" : "A reward rate is missing");
  return levels;
}

export interface DeckRecommendationContext {
  event: DeckEvent | null;
  now: number;
  constraints: DeckRunConstraints;
  /** True when the user explicitly selected a template/historical event or simulated bonuses outside live window. */
  manualEvent?: boolean;
  /** Custom simulated event bonus rows overriding the template event's `MasterEventEffect` table. */
  eventEffects?: readonly DeckEventEffect[];
}

/**
 * The request that rates challenge points, or null for a goal input that does not read their worth: the best team
 * of the challenge live on the chosen challenge song, for the goal's reward and the rewards converted at stated rates.
 */
export function challengeRateRequest(input: DeckGoalInput, context: DeckRecommendationContext): string | null {
  return usesChallengeRate(input) ? recommendationRequest(challengeRateInput(input), context, { teams: 1 }) : null;
}

/**
 * The request text of a goal input. Throws when `goalGap` is not null. The held event's ID is sent for event
 * objectives and power with event bonuses enabled. A goal input that rates challenge points by a challenge live
 * takes its `worth` from the answer to `challengeRateRequest`.
 */
export function recommendationRequest(input: DeckGoalInput, context: DeckRecommendationContext,
  options: { worth?: ChallengeWorth | null; teams?: number; songScope?: { field: "musicIds" | "challengeMusicIds" | "tryMusicIds" | "arenaMusicIds"; ids: readonly number[] } } = {}): string {
  if (input.goal === "challengePoints" && ["challengeLive", "challengeSkip"].includes(input.venue)) throw new Error("Challenge Live spends challenge points; choose an ordinary venue to earn them");
  const gap = goalGap(input, context.event);
  if (gap) throw new Error(`The goal still needs: ${gap}`);
  const kind = solverGoalKind(input), event = context.event;
  const isGekisou = playsGekisou(input);
  const great = fraction(input.greatPercent);
  const good = isGekisou ? 0 : fraction(Math.min(input.goodPercent ?? 0, Math.max(0, 100 - input.greatPercent)));
  const bad = isGekisou ? 0 : fraction(Math.min(input.badPercent ?? 0, Math.max(0, 100 - input.greatPercent - (input.goodPercent ?? 0))));
  const miss = isGekisou ? 0 : fraction(Math.min(input.missPercent ?? 0, Math.max(0, 100 - input.greatPercent - (input.goodPercent ?? 0) - (input.badPercent ?? 0))));
  const hasLowerJudgements = good > 0 || bad > 0 || miss > 0;
  const timing = effectiveCumulativeTiming(input);
  const frameRate = effectiveFrameRate(input);
  const extraAccuracyFields = `${good > 0 ? `,"goodFraction":${good}` : ""}${bad > 0 ? `,"badFraction":${bad}` : ""}${miss > 0 ? `,"missFraction":${miss}` : ""}`;
  const playTail = `${extraAccuracyFields}${timing !== "nominal" ? `,"cumulativeTiming":${JSON.stringify(timing)}` : ""}${frameRate !== 60 ? `,"frameRate":${frameRate}` : ""}`;
  const accuracy = isGekisou
    ? `{"greatFraction":${great},"justFraction":${fraction(Math.min(input.justPercent, 100 - input.greatPercent))}}`
    : `{"greatFraction":${great}${extraAccuracyFields}}`;
  const play = input.playMode === "pattern"
    ? `"play":{"kind":"pattern","greatFraction":${great},"justFraction":${isGekisou ? fraction(Math.min(input.justPercent, 100 - input.greatPercent)) : 0},"missEvery":${input.missEvery}${playTail}}`
    : (timing !== "nominal" || frameRate !== 60 || hasLowerJudgements)
      ? `"play":{"greatFraction":${great}${playTail}}`
      : `"accuracy":${accuracy}`;
  const song = `"musicId":${input.musicId},"difficulty":${JSON.stringify(input.difficulty)}`;
  // Section-priority Arena compares range wins as 1st vs 2nd place; the declared placements do not apply.
  const arenaSections = kind === "arenaLive" && !isEventPayoffGoal(input.goal) && input.arenaRule?.objective === "sections";
  const rank = arenaSections ? 1 : Math.min(5, Math.max(1, Math.trunc(input.gekisouRank ?? 1)));
  const clampRank = (value: number) => Math.min(5, Math.max(1, Math.trunc(value)));
  const rawRanks = !arenaSections && isGekisou && kind !== "missionLive" && input.gekisouRanks
    ? [clampRank(input.gekisouRanks[0]), clampRank(input.gekisouRanks[1]), clampRank(input.gekisouRanks[2])] as const
    : null;
  const ranksJson = rawRanks && rawRanks.some(r => r !== rank) ? `,"ranks":${JSON.stringify(rawRanks)}` : "";
  const minComboBonus = isGekisou && Number.isSafeInteger(input.minComboBonus) && (input.minComboBonus ?? 1) > 1
    ? Math.min(MAX_GEKISO_INPUT_COUNT, input.minComboBonus!)
    : null;
  const justWindowPolicy = isGekisou ? effectiveJustWindowPolicy(input) : null;
  const minJustWindowMs = isGekisou && !justWindowPolicy ? effectiveMinJustWindowMs(input) : 0;
  const luckSamples = isGekisou && input.luckSamplingMode === "manual" && Number.isSafeInteger(input.luckSamples) && (input.luckSamples ?? 0) > 0
    ? Math.min(MAX_GEKISO_INPUT_COUNT, input.luckSamples!)
    : null;
  const justWindowJson = justWindowPolicy
    ? `,"justWindow":${JSON.stringify(justWindowPolicy)}`
    : minJustWindowMs > 0
      ? `,"minJustWindowMs":${minJustWindowMs}`
      : "";
  const gekisouExtras = `${ranksJson}${minComboBonus !== null ? `,"minComboBonus":${minComboBonus}` : ""}${justWindowJson}${luckSamples !== null ? `,"luckSamples":${luckSamples}` : ""}`;
  let goal: string;
  switch (kind) {
    case "battleLive": case "missionLive": goal = `{"kind":"${kind}",${song}${kind === "battleLive" ? `,"rank":${rank}` : ""}${gekisouExtras},${play}}`; break;
    case "arenaLive": {
      if (input.arenaRule) {
        const useSections = arenaSections;
        const arenaJson = JSON.stringify({
          bandId: input.arenaRule.bandId,
          musicType: input.arenaRule.musicType,
          missions: [input.arenaRule.missions[0], input.arenaRule.missions[1], input.arenaRule.missions[2]],
          ...(input.arenaRule.mode ? { mode: input.arenaRule.mode } : {}),
          ...(useSections ? {
            objective: "sections",
            maxBaseLoss: typeof input.arenaRule.maxBaseLoss === "number" && Number.isFinite(input.arenaRule.maxBaseLoss)
              ? Math.max(0, Math.min(1, input.arenaRule.maxBaseLoss))
              : 0.03,
          } : {}),
        });
        const entries = input.arenaSongEntries && input.arenaSongEntries.length > 0 && !options.songScope
          ? input.arenaSongEntries.map(entry => ({ musicId: entry.musicId, difficulty: entry.difficulty }))
          : null;
        goal = entries
          ? `{"kind":"arenaLive","arena":${arenaJson},"songs":${JSON.stringify(entries)},"rank":${rank}${gekisouExtras},${play}}`
          : `{"kind":"arenaLive","arena":${arenaJson},${song},"rank":${rank}${gekisouExtras},${play}}`;
      } else {
        goal = `{"kind":"arenaLive","arenaMusicId":${input.arenaMusicId},"difficulty":${JSON.stringify(input.difficulty)},"rank":${rank}${gekisouExtras},${play}}`;
      }
      break;
    }
    case "freeLive": goal = `{"kind":"freeLive",${song},${play}}`; break;
    case "challengeLive": goal = `{"kind":"challengeLive","challengeMusicId":${input.challengeMusicId},"difficulty":${JSON.stringify(input.difficulty)},${play}}`; break;
    case "tryLive": goal = `{"kind":"tryLive"${options.songScope ? "" : `,"tryMusicId":${input.tryMusicId ?? null}`},"difficulty":${JSON.stringify(input.difficulty)},${play}}`; break;
    case "skip":
      goal = isChallengeInput(input)
        ? `{"kind":"skip","challengeMusicId":${input.challengeMusicId},"difficulty":${JSON.stringify(input.difficulty)}}`
        : isTryInput(input)
          ? `{"kind":"skip"${options.songScope ? "" : `,"tryMusicId":${input.tryMusicId ?? null}`},"difficulty":${JSON.stringify(input.difficulty)}}`
          : `{"kind":"skip",${song}}`;
      break;
    default: goal = `{"kind":"power"${input.powerSong ? `,"musicId":${input.musicId}` : ""},"eventParameter":${input.eventParameter && !!event}}`;
  }
  if (options.songScope) {
    if (!options.songScope.ids.length) throw new Error("The song scope is empty");
    const multiSongPrefix = input.multiSongMode === "mean" && supportsCrossSongMean(input) ? `"multiSong":"mean",` : "";
    goal = goal.replace("{", `{${multiSongPrefix}${JSON.stringify(options.songScope.field)}:${JSON.stringify(options.songScope.ids)},`);
  }
  if (kind !== "power" && kind !== "arenaLive") {
    const rule = activeSongRules(input.songRules, isGekisou);
    if (rule) goal = goal.replace("{", `{"songRules":${JSON.stringify(rule)},`);
  }
  const parts = [`"format":${JSON.stringify(REQUEST_FORMAT)}`, `"goal":${goal}`];
  if (effectiveAggregation(input) === "maximum") parts.push('"aggregation":"maximum"');
  const consumption = isChallengeInput(input) ? input.challengePoints : Math.min(MAX_BOOST, Math.max(0, Math.trunc(input.boosts)));
  if (isEventPayoffGoal(input.goal)) {
    const fields = (kind: EventReward) => `"kind":${JSON.stringify(kind)},"eventId":${event!.id}${kind === "eventItems" ? `,"resourceType":${ITEM_RESOURCE_TYPE},"resourceId":${event!.itemId}` : ""}`;
    const levels = requestLevels(input, options.worth ?? null);
    const metric = levels ? `{"kind":"combined","consumption":${consumption},"levels":[${levels.map(terms => `[${terms.map(term => `{${fields(term.kind)},"weight":${term.weight}}`).join(",")}]`).join(",")}]}`
      : `{${fields(input.goal as EventReward)},"consumption":${consumption}}`;
    const clock = kind === "skip" ? `{"kind":"skip","serverNowJstTicks":${jstTicks(context.now)}}`
      : `{"kind":"played","liveStartJstTicks":null,"serverNowJstTicks":${jstTicks(context.now)}}`;
    parts.push(`"metric":${metric}`, `"eventContext":{"resultClock":${clock},"rewardProjection":true}`);
    const players = Math.min(5, Math.max(1, Math.trunc(input.rewardPlayers ?? 5)));
    const othersJson = input.othersAverageScore === null ? "null" : String(Math.max(0, Math.trunc(input.othersAverageScore)));
    if (isNetworkInput(input)) {
      if (input.rewardRoomMode === "solo") {
        parts.push(`"room":{"mode":"solo","players":1,"othersAverageScore":null}`);
      } else {
        parts.push(`"room":{"players":${players},"othersAverageScore":${othersJson}}`);
      }
    } else if (kind === "freeLive" && input.rewardRoomMode === "battle") {
      parts.push(`"room":{"mode":"battle","players":${players},"othersAverageScore":${othersJson}}`);
    }
  } else if (kind !== "power") parts.push(`"metric":{"kind":"score"}`);
  const { includeMembers, includeSnaps, excludeMembers, excludeSnaps, leader, noSnaps, minMissionMembers } = context.constraints;
  const leaderJson = leader == null || leader === "" ? "null" : ids([leader])[0]!;
  if (event && usesEventData(input) && (context.manualEvent || context.eventEffects !== undefined)) {
    parts.push('"manualEvent":true');
    if (context.eventEffects !== undefined) {
      parts.push(`"eventEffects":${JSON.stringify(context.eventEffects)}`);
    }
  }
  const requiredSnapsPart = !noSnaps && includeSnaps && includeSnaps.length > 0 ? `,"includeSnaps":[${ids(includeSnaps).join(",")}]` : "";
  const missionPart = isGekisou && minMissionMembers && minMissionMembers.some(v => v > 0)
    ? `,"minMissionMembers":${JSON.stringify([minMissionMembers[0], minMissionMembers[1], minMissionMembers[2]])}`
    : "";
  parts.push(`"eventIds":[${event && usesEventData(input) ? event.id : ""}]`,
    `"constraints":{"leader":${leaderJson},"includeMembers":[${ids(includeMembers).join(",")}]${requiredSnapsPart},"excludeMembers":[${ids(excludeMembers).join(",")}],"excludeSnaps":[${ids(excludeSnaps).join(",")}],"noSnaps":${noSnaps === true ? "true" : "false"}${missionPart}}`,
    `"k":${effectiveResultCount(input, options.teams)}`, `"limits":{"timeLimitMs":${input.timeLimit === null ? "null" : input.timeLimit * 1000}}`);
  return `{${parts.join(",")}}`;
}
