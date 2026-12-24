import { describe, expect, test } from "bun:test";
import type { GachaDrawEntry } from "@/lib/gacha/data";
import { parseStageUrl, playMessage, readStageMessage, stageCards } from "@/lib/gacha/stage-protocol";

const draw = (kind: GachaDrawEntry["kind"], id: number, rarity: number, pickup = false): GachaDrawEntry => ({ kind, id, amount: 1, rarity, weight: 1, pickup });

describe("gacha stage protocol", () => {
  test("only an https page or a local one can be embedded", () => {
    expect(parseStageUrl("https://stage.example/1.0.0/index.html")?.origin).toBe("https://stage.example");
    expect(parseStageUrl("http://127.0.0.1:8931/index.html")?.origin).toBe("http://127.0.0.1:8931");
    for (const value of ["", "/stage/index.html", "http://stage.example/", "javascript:alert(1)", "https://user:pass@stage.example/", "https://stage.example/#x"]) {
      expect(parseStageUrl(value)).toBeNull();
    }
  });

  test("a draw becomes at most ten named cards", () => {
    expect(stageCards([draw("member", 51, 4, true), draw("support", 1, 2)], [true, false])).toEqual([
      { type: "member", id: 51, isNew: true, isPickup: true },
      { type: "support", id: 1, isNew: false, isPickup: false },
    ]);
    expect(stageCards([], [])).toBeNull();
    expect(stageCards(Array.from({ length: 11 }, () => draw("member", 1, 2)), [])).toBeNull();
    expect(stageCards([draw("item", 1, 0)], [])).toBeNull();
    expect(stageCards([draw("support", 90, 10)], [])).toBeNull();
    expect(playMessage({ id: "draw-1", gachaId: 7, playerName: "MoeNotes", cards: [] })).toEqual({ type: "notes-gacha:play", request: "draw-1", gachaId: 7, playerName: "MoeNotes", cards: [] });
  });

  test("messages of another kind or version are ignored and values are bounded", () => {
    expect(readStageMessage({ type: "notes-gacha:loader", v: 1, progress: 4 })).toEqual({ type: "loader", progress: 1 });
    expect(readStageMessage({ type: "notes-gacha:state", v: 1, request: "draw-1", phase: "reveal", progress: 1, revealed: 3, total: 10, error: "" }))
      .toEqual({ type: "state", request: "draw-1", phase: "reveal", progress: 1, revealed: 3, total: 10, error: "" });
    expect(readStageMessage({ type: "notes-gacha:state", v: 1, phase: "error", error: "x".repeat(900) })).toMatchObject({ request: "", revealed: 0, error: "x".repeat(300) });
    for (const value of [null, "text", { type: "notes-gacha:state", v: 2, phase: "ready" }, { type: "notes-gacha:state", v: 1, phase: "other" }, { type: "notes-gacha:stats", v: 1 }]) {
      expect(readStageMessage(value)).toBeNull();
    }
  });
});
