import { readFileSync } from "node:fs";
import type { GameSaveTables } from "@/lib/box/game-save";
import type { DeckData } from "@/lib/deck/deck-data";
import type { DeckSolverCapabilities } from "@/lib/deck/goals";

export function loadDeckFixture(): { rawBytes: Uint8Array<ArrayBuffer>; data: DeckData } {
  const rawBytes = new Uint8Array(readFileSync(new URL("./deck-data-110-slice.json", import.meta.url)));
  return { rawBytes, data: JSON.parse(new TextDecoder().decode(rawBytes)) };
}

export const deckSaveTables: GameSaveTables = {
  server: "jp",
  characters: ["1", "2", "3", "4", "5"],
  characterRanks: [[1, 0], [2, 1]],
  members: { "51": 3, "52": 3, "53": 3, "54": 3, "55": 3 },
  memberLevels: { "3": [[1, 0], [60, 321650]] },
  snaps: { "76": 3 },
  snapLevels: { "3": [[1, 0], [60, 321650]] },
  bandItems: {},
  memoryMusicGroups: [],
  memoryMusics: {},
};

export const deckCapabilities = {
  goals: ["freeLive", "battleLive", "arenaLive"],
  metrics: { freeLive: ["score"], battleLive: ["score", "eventPoints"], arenaLive: ["score"] },
  aggregations: { maximum: { freeLive: ["score"] } },
  accuracy: { great: true, good: true, bad: true, miss: true, just: true },
  frameRates: [30, 60, 90, 120],
  cumulativeTiming: true,
  optimalTimingGuide: true,
  gekisoTimingGuide: true,
  eventParking: true,
  crossSong: true,
  crossSongMean: true,
  songRules: true,
  luckMissions: true,
  luckGreatConversions: true,
  luckSampling: true,
  minMissionMembers: true,
  minComboBonus: true,
  minJustWindow: true,
  justWindowCoverage: true,
  gekisouRank: true,
  gekisouRangeRanks: true,
  arenaRules: true,
  arenaSections: true,
} satisfies DeckSolverCapabilities;
