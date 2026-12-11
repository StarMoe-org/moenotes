import { describe, expect, test } from "bun:test";
import { parsePlayerSnapshot, playerRankFromExp, playerRanksOf, snapshotLevel } from "../src/lib/account/player-profile";

const ranks = [
  { rank: 1, deltaExp: 0, cumulativeExp: 0 },
  { rank: 2, deltaExp: 250, cumulativeExp: 250 },
  { rank: 3, deltaExp: 10000, cumulativeExp: 10250 },
  { rank: 4, deltaExp: 15150, cumulativeExp: 25400 },
];

describe("the player rank reached with rank experience", () => {
  test("is the last row at or below the experience", () => {
    expect(playerRankFromExp(ranks, 0)).toBe(1);
    expect(playerRankFromExp(ranks, 249)).toBe(1);
    expect(playerRankFromExp(ranks, 250)).toBe(2);
    expect(playerRankFromExp(ranks, 10249)).toBe(2);
    expect(playerRankFromExp(ranks, 10250)).toBe(3);
    expect(playerRankFromExp(ranks, 2 ** 40)).toBe(4);
  });

  test("a missing rank experience is rank one, which protobuf JSON leaves out", () => {
    expect(playerRankFromExp(ranks, null)).toBe(1);
  });

  test("is unknown without the table", () => {
    expect(playerRankFromExp(undefined, 25400)).toBeNull();
    expect(playerRankFromExp([], 25400)).toBeNull();
  });

  test("the snapshot level prefers the computed rank over the stored one", () => {
    const snapshot = { server: "jp" as const, level: 8437, rankExp: 8436300 };
    expect(snapshotLevel(snapshot, { jp: ranks })).toBe(4);
    expect(snapshotLevel(snapshot, {})).toBe(8437);
    expect(snapshotLevel(snapshot, undefined)).toBe(8437);
  });

  test("only the servers with progression data are carried, without the unused fields", () => {
    expect(playerRanksOf({ jp: { playerRanks: ranks } })).toEqual({
      jp: ranks.map(({ rank, cumulativeExp }) => ({ rank, cumulativeExp })),
    });
  });
});

const root = {
  server: "jp",
  profileId: "55286871250",
  fetchedAt: 1797010972468,
  profile: { id: "55286871250", name: "す", rankExp: 8436300 },
  brief: { playerId: "55286871250", level: 8437, nickname: "す" },
  favorites: null,
};

describe("a player snapshot's level", () => {
  test("uses the rank starmoe-api computed from rankExp", () => {
    const snapshot = parsePlayerSnapshot({ ...root, rank: 110 });
    expect(snapshot?.level).toBe(110);
    expect(snapshot?.rankExp).toBe(8436300);
  });

  test("falls back to the brief level of an older stored file", () => {
    expect(parsePlayerSnapshot(root)?.level).toBe(8437);
  });

  test("takes rankExp whether the gateway writes a number or decimal text", () => {
    const text = parsePlayerSnapshot({ ...root, profile: { ...root.profile, rankExp: "8436300" } });
    expect(text?.rankExp).toBe(8436300);
  });

  test("a rank of one survives protobuf JSON leaving rankExp out", () => {
    const snapshot = parsePlayerSnapshot({ ...root, rank: 1, profile: { ...root.profile, rankExp: undefined } });
    expect(snapshot?.level).toBe(1);
    expect(snapshot?.rankExp).toBeNull();
  });
});
