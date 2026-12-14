import { describe, expect, test } from "bun:test";
import { mergeArenaPool, type ArenaPoolEntry } from "../src/lib/deck/arena-pool";

const song = (musicId: number): ArenaPoolEntry => ({ musicId, difficulty: "expert" });

describe("arena pool edits", () => {
  test("an edit that only sees the visible entries keeps the hidden ones", () => {
    const previous = [song(1), song(2), song(3), song(4), song(5), song(6)];
    // Shared mode shows the first five; removing one must not drop the sixth.
    const visible = previous.slice(0, 5);
    expect(mergeArenaPool(visible.slice(0, 4), previous, visible)).toEqual([song(1), song(2), song(3), song(4), song(6)]);
  });

  test("a payoff goal that shows one entry keeps the rest of the pool", () => {
    const previous = [song(1), song(2), song(3)];
    expect(mergeArenaPool([song(1)], previous, [song(1)])).toEqual(previous);
  });

  test("an emptied visible list clears the pool", () => {
    expect(mergeArenaPool([], [song(1), song(2)], [song(1)])).toEqual([]);
  });
});
