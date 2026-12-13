import { activeSongRules, type DeckArenaMissions, type DeckArenaRuleSource } from "./arena";
import { DEFAULT_TIME_LIMIT, effectiveFrameRate, isEventPayoffGoal, isNetworkInput, playsGekisou, readsAccuracy, solverGoalKind, supportsFrameRate, type DeckGoalInput } from "./goals";

export interface DeckAdvancedSettingsInput {
  goal: DeckGoalInput;
  /** The all-card theoretical pool is an advanced toggle, hidden while the basic view is selected. */
  theoreticalMode?: boolean;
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
  theoreticalMode = false,
  arenaRuleSource = "auto",
  arenaCustomMissions = [0, 0, 0],
}: DeckAdvancedSettingsInput): number {
  const accuracy = readsAccuracy(goal);
  const gekisou = playsGekisou(goal);
  const kind = solverGoalKind(goal);
  const justWindowMode = goal.justWindowMode
    ?? ((goal.justWindowPercent ?? 0) > 0 || (goal.justWindowMs ?? 0) > 0 ? "steady" : "off");
  return [
    accuracy && goal.playMode === "pattern",
    accuracy && goal.greatPercent > 0,
    accuracy && !gekisou && ((goal.goodPercent ?? 0) > 0 || (goal.badPercent ?? 0) > 0 || (goal.missPercent ?? 0) > 0),
    supportsFrameRate(goal) && effectiveFrameRate(goal) !== 60,
    gekisou && justWindowMode !== "off",
    gekisou && goal.luckSamplingMode === "manual",
    isEventPayoffGoal(goal.goal) && (
      (goal.rewardRoomMode !== undefined && goal.rewardRoomMode !== (isNetworkInput(goal) ? "battle" : "solo"))
      || (goal.rewardPlayers !== undefined && goal.rewardPlayers !== 5)
      || goal.othersAverageScore !== null
    ),
    goal.timeLimit !== DEFAULT_TIME_LIMIT,
    kind !== "power" && kind !== "arenaLive" && activeSongRules(goal.songRules, gekisou) !== undefined,
    kind === "arenaLive" && arenaRuleSource === "custom" && arenaCustomMissions.some(mission => mission !== 0),
    theoreticalMode,
  ].filter(Boolean).length;
}
