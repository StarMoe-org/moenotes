import { activeSongRules, type DeckArenaMissions, type DeckArenaRuleSource } from "./arena";
import { DEFAULT_TIME_LIMIT, effectiveFrameRate, effectiveJustWindowPolicy, effectiveMinJustWindowMs, isEventPayoffGoal, isNetworkInput, playsGekisou, readsAccuracy, solverGoalKind, supportsFrameRate, type DeckGoalInput } from "./goals";

export interface DeckAdvancedSettingsInput {
  goal: DeckGoalInput;
  arenaRuleSource?: DeckArenaRuleSource;
  arenaCustomMissions?: DeckArenaMissions;
}

/**
 * Count the advanced-only settings that keep shaping the search while the basic view hides their controls.
 * The basic view shows this count so a hidden play assumption, JUST window, song-rule override or custom
 * arena mission is never applied silently. Values the selected goal does not read are left out, so a stale
 * setting from another goal cannot inflate the count.
 */
export function countActiveAdvancedSettings({
  goal,
  arenaRuleSource = "auto",
  arenaCustomMissions = [0, 0, 0],
}: DeckAdvancedSettingsInput): number {
  const accuracy = readsAccuracy(goal);
  const gekisou = playsGekisou(goal);
  const kind = solverGoalKind(goal);
  const network = isNetworkInput(goal);
  const defaultRoomMode = network ? "battle" : "solo";
  const roomMode = goal.rewardRoomMode ?? defaultRoomMode;
  return [
    accuracy && goal.playMode === "pattern",
    accuracy && goal.greatPercent > 0,
    // The effective Just share is min(justPercent, 100 - greatPercent); a lower Just rate still shapes the search.
    gekisou && goal.justPercent < 100 - goal.greatPercent,
    accuracy && !gekisou && ((goal.goodPercent ?? 0) > 0 || (goal.badPercent ?? 0) > 0 || (goal.missPercent ?? 0) > 0),
    supportsFrameRate(goal) && effectiveFrameRate(goal) !== 60,
    // Only a positive JUST window target reaches the request.
    gekisou && (effectiveJustWindowPolicy(goal) !== null || effectiveMinJustWindowMs(goal) > 0),
    gekisou && (goal.minComboBonus ?? 1) > 1,
    // A manual LUCK mode without samples is ignored by the request.
    gekisou && goal.luckSamplingMode === "manual" && (goal.luckSamples ?? 0) > 0,
    isEventPayoffGoal(goal.goal) && (
      (goal.rewardRoomMode !== undefined && goal.rewardRoomMode !== defaultRoomMode)
      || (roomMode !== "solo" && (
        (goal.rewardPlayers !== undefined && goal.rewardPlayers !== 5)
        || goal.othersAverageScore !== null
      ))
    ),
    goal.timeLimit !== DEFAULT_TIME_LIMIT,
    kind !== "power" && kind !== "arenaLive" && activeSongRules(goal.songRules, gekisou) !== undefined,
    kind === "arenaLive" && arenaRuleSource === "custom" && arenaCustomMissions.some(mission => mission !== 0),
  ].filter(Boolean).length;
}
