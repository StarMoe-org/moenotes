import { describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { getLivePlayerUrl, getLivePlayHref, parseLivePlayerMessage, toLivePlayerMessage } from "../src/lib/music/live-player";
import { DEFAULT_LIVE_PLAY_SETTINGS, parseLivePlaySettings } from "../src/lib/music/live-play-settings";

describe("live play addresses", () => {
  test("the page's link carries the chart and is localized", () => {
    expect(getLivePlayHref("zh-CN")).toBe("/tools/live-play");
    expect(getLivePlayHref("ja-JP", { musicId: 100003, difficulty: "hard" })).toBe("/ja/tools/live-play?music=100003&difficulty=hard");
  });

  test("the player is told where its files are and which of the game's languages to use", () => {
    const url = new URL(getLivePlayerUrl("zh-TW"));
    expect(`${url.origin}${url.pathname}`).toBe(`${assetConfig.livePlayer.site}/index.html`);
    expect(url.searchParams.get("assets")).toBe(assetConfig.livePlayer.assets);
    expect(url.searchParams.get("charts")).toBe(assetConfig.chartSite);
    const language = (locale: Parameters<typeof getLivePlayerUrl>[0]) => new URL(getLivePlayerUrl(locale)).searchParams.get("lang");
    expect([language("zh-CN"), language("zh-TW"), language("ja-JP"), language("ko-KR"), language("en-US"), language("fr-FR")])
      .toEqual(["zh-Hans", "zh-Hant", "ja", "ko", "en", "en"]);
  });
});

describe("live player messages", () => {
  test("commands", () => {
    expect(toLivePlayerMessage({ type: "exit" })).toEqual({ type: "notes-sl:exit" });
    expect(toLivePlayerMessage({ type: "play", musicId: 100001, difficulty: "expert", auto: false, settings: DEFAULT_LIVE_PLAY_SETTINGS }))
      .toEqual({ type: "notes-sl:play", music: 100001, difficulty: "expert", auto: false, settings: DEFAULT_LIVE_PLAY_SETTINGS });
  });

  test("anything but the player's own messages is ignored", () => {
    for (const data of [null, "notes-sl:state", 1, [], {}, { type: 1 }, { type: "other:state", phase: "ready" }, { type: "notes-sl:state", phase: "unknown" }, { type: "notes-sl:new" }]) {
      expect(parseLivePlayerMessage(data)).toBeNull();
    }
  });

  test("progress and errors", () => {
    expect(parseLivePlayerMessage({ type: "notes-sl:loader", v: 1, progress: 0.25 })).toEqual({ kind: "loader", progress: 0.25 });
    expect(parseLivePlayerMessage({ type: "notes-sl:loader", v: 1, progress: 7 })).toEqual({ kind: "loader", progress: 1 });
    expect(parseLivePlayerMessage({ type: "notes-sl:state", v: 1, phase: "loading", progress: "x" })).toEqual({ kind: "state", phase: "loading", progress: 0, error: "" });
    expect(parseLivePlayerMessage({ type: "notes-sl:audio", v: 1, running: false })).toEqual({ kind: "audio", running: false });
    expect(parseLivePlayerMessage({ type: "notes-sl:error", v: 1, code: "invalid_chart", message: "none" })).toEqual({ kind: "rejected", code: "invalid_chart", message: "none" });
  });

  test("a result keeps its counts and fills in what is missing", () => {
    const event = parseLivePlayerMessage({
      type: "notes-sl:result", v: 1, music: 100001, difficulty: "expert", auto: false, finished: true, score: 5765928, rank: "A", maxCombo: 768,
      judgements: { just: 0, perfect: 768, great: -1 }, fast: 3, late: Number.NaN, fullCombo: true, allPerfect: true,
    });
    expect(event).toEqual({
      kind: "result",
      result: {
        musicId: 100001, difficulty: "expert", auto: false, finished: true, score: 5765928, rank: "A", maxCombo: 768,
        judgements: { just: 0, perfect: 768, great: 0, good: 0, bad: 0, miss: 0 }, fast: 3, late: 0, fullCombo: true, allPerfect: true,
      },
    });
    expect(parseLivePlayerMessage({ type: "notes-sl:result", v: 1, difficulty: "master" })).toBeNull();
  });
});

describe("live play settings", () => {
  test("only known values within the game's ranges are taken from storage", () => {
    expect(parseLivePlaySettings(null)).toEqual(DEFAULT_LIVE_PLAY_SETTINGS);
    expect(parseLivePlaySettings("{broken")).toEqual(DEFAULT_LIVE_PLAY_SETTINGS);
    expect(parseLivePlaySettings(JSON.stringify({ noteSpeed: 9.5, timing: 8, mirror: true, fastSlow: "yes", other: 1 })))
      .toEqual({ ...DEFAULT_LIVE_PLAY_SETTINGS, noteSpeed: 9.5, mirror: true });
  });
});
