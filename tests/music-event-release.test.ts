import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state as buildCoreState } from "../src/lib/masterdata/build-core";
import { getBuildMusic, musicOn } from "../src/lib/masterdata/build-data";
import {
  buildMusicEventStartMap,
  effectiveMusicStartAt,
  normalizeMusic,
  type RawMusic,
} from "../src/lib/music/data";
import { isSpoiler } from "../src/lib/settings/spoiler";
import {
  isReleaseFacetReleasedAcrossServers,
  isReleaseFacetReleasedForServer,
} from "../src/lib/story/release";

const BASE_RAW: RawMusic = {
  id: 1,
  titleTextID: "title",
  jacketAssetName: "jacket",
  composerTextID: "composer",
  lyricistTextID: "lyricist",
  arrangerTextID: "arranger",
  bandIDs: [1],
  musicType: 2,
  startAt: "2026/12/18 15:00:00",
  easyID: 0,
  normalID: 0,
  hardID: 0,
  expertID: 0,
  musicSoundID: 0,
  jingleSoundID: 0,
  musicCategories: [1],
  liveScoreRankGroup: 1,
  anotherVocalIDs: [],
};

describe("event and challenge song release dates", () => {
  test("event song opens at MasterEvent.startAt when it is earlier than MasterLiveMusic.startAt", () => {
    const [candle] = normalizeMusic(
      [{ ...BASE_RAW, id: 100120, startAt: "2026/12/18 15:00:00" }],
      [],
      [],
      [],
      [{ id: "title", english: "Candle" }],
      "en-US",
      [],
      {
        events: [{ id: 8, startAt: "2026/12/09 12:00:00", musicId: 100120 }],
      },
    );

    expect(candle?.startAt).toBe("2026/12/09 12:00:00");
    expect(isSpoiler(candle?.startAt, Date.parse("2026-12-09T11:59:59+08:00"))).toBe(true);
    expect(isSpoiler(candle?.startAt, Date.parse("2026-12-12T03:37:42+08:00"))).toBe(false);
  });

  test("challenge live songs not set as MasterEvent.musicId also inherit their event start time", () => {
    const songs = normalizeMusic(
      [
        { ...BASE_RAW, id: 100115, startAt: "2026/11/07 15:00:00" },
        { ...BASE_RAW, id: 100118, startAt: "2026/11/07 15:00:00" },
        { ...BASE_RAW, id: 100005, startAt: "2026/01/01 0:00:00" },
      ],
      [],
      [],
      [],
      [],
      "en-US",
      [],
      {
        events: [{ id: 4, startAt: "2026/10/28 12:00:00", musicId: 100115 }],
        challengeMusic: [
          { eventId: 4, liveMusicId: 100115 },
          { eventId: 4, liveMusicId: 100118 },
          { eventId: 4, liveMusicId: 100005 },
        ],
      },
    );

    const byId = new Map(songs.map((song) => [song.id, song]));
    expect(byId.get(100115)?.startAt).toBe("2026/10/28 12:00:00");
    expect(byId.get(100118)?.startAt).toBe("2026/10/28 12:00:00");
    // Already-released catalog songs keep their earlier release date.
    expect(byId.get(100005)?.startAt).toBe("2026/01/01 0:00:00");
  });

  test("upcoming event songs remain gated until their event starts and sort by effective release date", () => {
    const songs = normalizeMusic(
      [
        { ...BASE_RAW, id: 100077, startAt: "2026/12/04 15:00:00" },
        { ...BASE_RAW, id: 100120, startAt: "2026/12/18 15:00:00" },
        { ...BASE_RAW, id: 100121, startAt: "2026/12/29 15:00:00" },
      ],
      [],
      [],
      [],
      [],
      "en-US",
      [],
      {
        events: [
          { id: 8, startAt: "2026/12/09 12:00:00", musicId: 100120 },
          { id: 9, startAt: "2026/12/20 12:00:00", musicId: 100121 },
        ],
      },
    );

    expect(songs.map((song) => song.id)).toEqual([100121, 100120, 100077]);
    const now = Date.parse("2026-12-12T03:37:42+08:00");
    expect(isSpoiler(songs[0]?.startAt, now)).toBe(true);
    expect(isSpoiler(songs[1]?.startAt, now)).toBe(false);
    expect(isSpoiler(songs[2]?.startAt, now)).toBe(false);
  });

  test("handles multiple events, blank music dates, and invalid timestamps safely", () => {
    const map = buildMusicEventStartMap(
      [
        { id: 1, startAt: "2026/12/20 12:00:00", musicId: 10 },
        { id: 2, startAt: "2026/12/05 12:00:00", musicId: 10 },
        { id: 3, startAt: "not-a-date", musicId: 11 },
      ],
      [{ eventId: 2, liveMusicId: 12 }],
    );

    expect(map.get(10)).toBe("2026/12/05 12:00:00");
    expect(map.has(11)).toBe(false);
    expect(map.get(12)).toBe("2026/12/05 12:00:00");

    expect(effectiveMusicStartAt("", "2026/12/05 12:00:00")).toBe("2026/12/05 12:00:00");
    expect(effectiveMusicStartAt("null", "2026/12/05 12:00:00")).toBe("2026/12/05 12:00:00");
    expect(effectiveMusicStartAt("not-a-date", "2026/12/05 12:00:00")).toBe("not-a-date");
    expect(effectiveMusicStartAt("2026/12/18 15:00:00", "not-a-date")).toBe("2026/12/18 15:00:00");
  });

  test("musicOn and getBuildMusic resolve regional event release dates and fall back when event tables are absent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "moenotes-music-event-"));
    const twDir = join(dir, "hk-tw-mo");
    const jpDir = join(dir, "jp");
    mkdirSync(twDir, { recursive: true });
    mkdirSync(jpDir, { recursive: true });

    const commonTables: Record<string, unknown> = {
      "MasterLiveMusicScore.json": { _allData: [] },
      "MasterCharacter.json": { _allData: [] },
      "MasterBand.json": { _allData: [{ _id: 1, _nameTextID: "band.1", _mainColorCode: "#112233" }] },
      "MasterText.json": {
        _allData: [
          { _id: "band.1", _english: "Band 1" },
          { _id: "song.candle", _english: "Candle", _japanese: "叶有灯" },
          { _id: "song.future", _english: "Future Song" },
        ],
      },
      "MasterSound.json": { _allData: [] },
      "MasterSoundCueSheet.json": { _allData: [] },
      "MasterLiveMusic.json": {
        _allData: [
          { ...BASE_RAW, id: 100120, titleTextID: "song.candle", startAt: "2026/12/18 15:00:00" },
          { ...BASE_RAW, id: 100121, titleTextID: "song.future", startAt: "2026/12/29 15:00:00" },
        ],
      },
    };

    for (const [file, payload] of Object.entries(commonTables)) {
      writeFileSync(join(twDir, file), JSON.stringify(payload));
      writeFileSync(join(jpDir, file), JSON.stringify(payload));
    }

    writeFileSync(join(twDir, "MasterEvent.json"), JSON.stringify({
      _allData: [
        { _id: 8, _startAt: "2026/12/09 12:00:00", _musicId: 100120 },
        { _id: 9, _startAt: "2026/12/20 12:00:00", _musicId: 100121 },
      ],
    }));
    writeFileSync(join(twDir, "MasterChallengeMusic.json"), JSON.stringify({ _allData: [] }));

    writeFileSync(join(jpDir, "MasterEvent.json"), JSON.stringify({
      _allData: [
        { _id: 8, _startAt: "2026/12/09 15:00:00", _musicId: 100120 },
        { _id: 9, _startAt: "2026/12/20 15:00:00", _musicId: 100121 },
      ],
    }));
    writeFileSync(join(jpDir, "MasterChallengeMusic.json"), JSON.stringify({ _allData: [] }));

    const prevDir = process.env.MOENOTES_MASTERDATA_DIR;
    const prevServers = process.env.MOENOTES_SERVERS;
    const snapshotKey = Symbol.for("moenotes.masterdata.build-snapshot");
    const serversKey = Symbol.for("moenotes.masterdata.build-servers");
    const globals = globalThis as Record<symbol, unknown>;
    const snapshotState = globals[snapshotKey] as { manifest?: unknown; index?: unknown; tables: Map<string, unknown> } | undefined;
    const prevBuildServers = globals[serversKey];
    const clearCaches = () => {
      if (snapshotState) {
        delete snapshotState.manifest;
        delete snapshotState.index;
        snapshotState.tables.clear();
      }
      buildCoreState.tables.clear();
      buildCoreState.selectors.clear();
    };

    try {
      process.env.MOENOTES_MASTERDATA_DIR = dir;
      process.env.MOENOTES_SERVERS = "tw,jp";
      delete globals[serversKey];
      clearCaches();

      const merged = await getBuildMusic("en-US");
      const candle = merged.find((song) => song.id === 100120)!;
      const future = merged.find((song) => song.id === 100121)!;

      expect(candle.startAt).toBe("2026/12/09 12:00:00");
      expect(candle.serverVariants?.jp?.startAt).toBe("2026/12/09 15:00:00+09:00");

      // At 2026-12-09 13:00 UTC+8, TW (12:00 UTC+8) is released while JP (15:00 JST = 14:00 UTC+8) is not yet released.
      const betweenRegions = Date.parse("2026-12-09T13:00:00+08:00");
      expect(isReleaseFacetReleasedForServer(candle, "tw", betweenRegions)).toBe(true);
      expect(isReleaseFacetReleasedForServer(candle, "jp", betweenRegions)).toBe(false);
      expect(isReleaseFacetReleasedAcrossServers(candle, betweenRegions)).toBe(false);

      // Once both regions have started Event 8, Candle is released across all regions while Event 9 stays hidden.
      const duringEvent8 = Date.parse("2026-12-12T03:37:42+08:00");
      expect(isReleaseFacetReleasedAcrossServers(candle, duringEvent8)).toBe(true);
      expect(isReleaseFacetReleasedAcrossServers(future, duringEvent8)).toBe(false);

      // Removing optional event tables still lets musicOn succeed using MasterLiveMusic.startAt.
      rmSync(join(twDir, "MasterEvent.json"));
      rmSync(join(twDir, "MasterChallengeMusic.json"));
      clearCaches();
      const fallbackSongs = await musicOn("tw", "en-US");
      expect(fallbackSongs.find((song) => song.id === 100120)?.startAt).toBe("2026/12/18 15:00:00");
    } finally {
      if (prevDir === undefined) delete process.env.MOENOTES_MASTERDATA_DIR;
      else process.env.MOENOTES_MASTERDATA_DIR = prevDir;
      if (prevServers === undefined) delete process.env.MOENOTES_SERVERS;
      else process.env.MOENOTES_SERVERS = prevServers;
      globals[serversKey] = prevBuildServers;
      clearCaches();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
