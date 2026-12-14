import { describe, expect, test } from "bun:test";
import { countActiveAdvancedSettings, type DeckAdvancedSettingsInput } from "../src/lib/deck/config-mode";
import { defaultDeckGoalInput, type DeckGoalInput } from "../src/lib/deck/goals";

const count = (
  patch: Partial<DeckGoalInput> = {},
  extras: Omit<DeckAdvancedSettingsInput, "goal"> = {},
) => countActiveAdvancedSettings({ goal: { ...defaultDeckGoalInput(), ...patch }, ...extras });

describe("deck advanced settings count", () => {
  test("defaults count nothing", () => {
    expect(count()).toBe(0);
    expect(count({}, { arenaRuleSource: "auto" })).toBe(0);
  });

  test("hidden play assumptions count once each", () => {
    expect(count({ greatPercent: 5 })).toBe(1);
    expect(count({ goal: "free", goodPercent: 3 })).toBe(1);
    expect(count({ playMode: "pattern", missEvery: 30 })).toBe(1);
    expect(count({ justWindowMode: "steady", justWindowPercent: 20 })).toBe(1);
    expect(count({ justWindowPercent: 20 })).toBe(1);
    expect(count({ luckSamplingMode: "manual", luckSamples: 32 })).toBe(1);
    expect(count({ goal: "free", frameRate: 30 })).toBe(1);
    // Gekisou scenes have no frame-rate control, so a stale value must not count.
    expect(count({ goal: "battle", frameRate: 30 })).toBe(0);
  });

  test("a lower Just rate or a COMBO floor counts only when the request reads it", () => {
    expect(count({ justPercent: 50 })).toBe(1);
    expect(count({ minComboBonus: 50 })).toBe(1);
    expect(count({ justPercent: 50, minComboBonus: 50 })).toBe(2);
    // Greats already leave only 40% Just; a 50% Just rate does not change the effective share.
    expect(count({ greatPercent: 60, justPercent: 50 })).toBe(1);
    expect(count({ justPercent: 100, minComboBonus: 1 })).toBe(0);
    // Neither setting exists outside a Gekisou live.
    expect(count({ goal: "free", justPercent: 50, minComboBonus: 50 })).toBe(0);
  });

  test("settings the request ignores do not inflate the count", () => {
    expect(count({ goal: "battle", luckSamplingMode: "manual", luckSamples: 0 })).toBe(0);
    expect(count({ goal: "battle", justWindowMode: "steady", justWindowPercent: 0 })).toBe(0);
    // A free live's solo room is the default; its player count and rival scores are not read.
    expect(count({ goal: "eventPoints", venue: "freeLive", rewardRoomMode: "solo", rewardPlayers: 3 })).toBe(0);
    expect(count({ goal: "eventPoints", venue: "freeLive", rewardRoomMode: "solo", othersAverageScore: 1_200_000 })).toBe(0);
  });

  test("time limit, song rules, room grading and arena missions count", () => {
    expect(count({ timeLimit: 300 })).toBe(1);
    expect(count({ timeLimit: null })).toBe(1);
    expect(count({ songRules: { musicType: 1, missions: [0, 0, 0] } })).toBe(1);
    expect(count({ songRules: { musicType: 0, missions: [1, 0, 0] } })).toBe(1);
    // Missions only exist on Gekisou scenes; the same override does nothing on a free live.
    expect(count({ goal: "free", venue: "freeLive", songRules: { musicType: 0, missions: [1, 0, 0] } })).toBe(0);
    expect(count({ goal: "eventPoints", venue: "battleLive", rewardRoomMode: "solo" })).toBe(1);
    expect(count({ goal: "eventPoints", venue: "battleLive", rewardPlayers: 3 })).toBe(1);
    expect(count({ goal: "eventPoints", venue: "battleLive", othersAverageScore: 1_200_000 })).toBe(1);
    expect(count(
      { goal: "arena", venue: "arenaLive" },
      { arenaRuleSource: "custom", arenaCustomMissions: [1, 0, 0] },
    )).toBe(1);
  });

  test("a free live's solo grading is its default, not an advanced override", () => {
    expect(count({ goal: "eventPoints", venue: "freeLive", rewardRoomMode: "solo" })).toBe(0);
    expect(count({ goal: "eventPoints", venue: "freeLive", rewardRoomMode: "battle" })).toBe(1);
  });

  test("settings the selected goal does not read stay out of the count", () => {
    expect(count({ goal: "power", greatPercent: 5, justWindowMode: "steady" })).toBe(0);
    expect(count({ goal: "arena", venue: "arenaLive" }, { arenaRuleSource: "auto", arenaCustomMissions: [1, 0, 0] })).toBe(0);
  });

  test("counts every active setting together", () => {
    expect(count(
      { greatPercent: 5, timeLimit: 300, songRules: { musicType: 2, missions: [0, 0, 0] } },
    )).toBe(3);
  });
});
