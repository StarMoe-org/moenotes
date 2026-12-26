import { describe, expect, test } from "bun:test";
import { pickerDraftActions, togglePickEntry, type PickerDraftEntry } from "../src/lib/music/picker-draft";

const pick = (musicId: number, difficulty: PickerDraftEntry["difficulty"] = "expert"): PickerDraftEntry => ({ musicId, difficulty });

describe("multi-select music draft", () => {
  test("a pick toggles an entry and keeps the draft order", () => {
    let draft = togglePickEntry([pick(1)], pick(2), 5);
    draft = togglePickEntry(draft, pick(3), 5);
    expect(draft).toEqual([pick(1), pick(2), pick(3)]);
    draft = togglePickEntry(draft, pick(2), 5);
    expect(draft).toEqual([pick(1), pick(3)]);
  });

  test("the cap ignores a new pick, except a cap of one replaces the entry", () => {
    expect(togglePickEntry([pick(1), pick(2)], pick(3), 2)).toEqual([pick(1), pick(2)]);
    expect(togglePickEntry([pick(1)], pick(2), 1)).toEqual([pick(2)]);
  });

  test("confirming commits exactly the edited draft", () => {
    const draft = togglePickEntry(togglePickEntry([pick(1)], pick(2), 5), pick(3), 5);
    const committed: PickerDraftEntry[][] = [];
    let closes = 0;
    pickerDraftActions(draft, (entries) => committed.push(entries), () => { closes += 1; }).confirm();
    expect(committed).toEqual([[pick(1), pick(2), pick(3)]]);
    expect(closes).toBe(1);
  });

  test("cancelling a modified draft commits nothing", () => {
    const draft = togglePickEntry(togglePickEntry([pick(1)], pick(2), 5), pick(3), 5);
    const committed: PickerDraftEntry[][] = [];
    let closes = 0;
    pickerDraftActions(draft, (entries) => committed.push(entries), () => { closes += 1; }).cancel();
    expect(committed).toEqual([]);
    expect(closes).toBe(1);
  });
});
