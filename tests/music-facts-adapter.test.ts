import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AptitudeDetail from "../src/components/chart-data/AptitudeDetail";
import { chartRows, noteKinds } from "../src/lib/chart-data/catalog";
import {
  assembleMusicDataFromFacts,
  MUSIC_FACTS_FORMAT,
  MUSIC_MASTER_FORMAT,
  MusicDataError,
  parseMusicFacts,
  parseMusicMaster,
  synthKinds,
} from "../src/lib/chart-data/facts-adapter";
import type { MusicBuildManifest, MusicFactsDocument, MusicMasterSnapshot } from "../src/lib/chart-data/facts-types";
import { aptitudeData, rangeMeasures } from "../src/lib/chart-data/gekisou";
import { chartFigures, modelPower, plainKind } from "../src/lib/chart-data/ranking";
import { scenarioSupport, type Scenario } from "../src/lib/chart-data/scenario";
import type { ChartRow } from "../src/lib/chart-data/catalog";
import type { MusicData } from "../src/lib/chart-data/types";
import { buildSnapSourceCards } from "../src/lib/chart-data/snap-source-vms";
import type { ChartDataContext } from "../src/components/chart-data/shared";
import { t } from "../src/i18n";
import { loadCompactSample } from "./helpers/music-compact-sample";

const BUILD_URL = "https://cdn.invalid/music/zh-cn/build.json";

/** Synthetic compact docs using a NON-ZERO plainKind (= 2) so slot placement is tested explicitly. */
function syntheticCompact(plainKind = 2) {
  const bonus = [
    [[250, 190, 160, 100, 100], [250, 190, 160, 100, 100], [250, 190, 160, 100, 100]],
    [[220, 170, 140, 100, 100], [220, 170, 140, 100, 100], [220, 170, 140, 100, 100]],
  ];
  const rangeRow = (luckMean: number, luckRadius: number) =>
    [1200, 1100, 250, 230, 42, 38, [luckMean, luckRadius]] as [number, number, number, number, number, number, [number, number]];
  const facts: MusicFactsDocument = {
    format: MUSIC_FACTS_FORMAT,
    power: 300000,
    plainKind,
    bonus,
    provenance: {
      deck: { name: "ournotes-deck", source: "https://github.com/empty-sekai/ournotes-deck" },
      exporter: { name: "nnnotes", version: "0.2.7" },
    },
    songs: [
      [100001, 99989, [1], 1, 1, [3, 2, 1], "jacket_1", [
        [
          10000103, 3, 28, 28, 640, [520, 30, 50, 38, 2], [180, 175, 182], [[0, 180], [40000, 182]],
          5000, 90000, 91000, 92000, [10000, 20000], [[8000, 16000]],
          [4, 3, 250, null, [0, 1], 2, 1],
          [
            [450000, 12.5], 470000, [0.11, 0.22, 0.33, 0.44],
            [rangeRow(50, 2.5), rangeRow(80, 3.5)],
            [[1, 2], [3, 4], [5, 6], [7, 8]],
          ],
          [380000, [0.5, 0.6, 0.7, 0.8]],
        ],
        [
          10000102, 2, 26, null, null, [500, 20, 30, 10, 0], [170, null, 180], [],
          null, null, null, null, [], [],
          [4, null, null, "no-gekisou", null, 2, 1],
          null, null,
        ],
      ]],
    ],
  };
  const master: MusicMasterSnapshot = {
    format: MUSIC_MASTER_FORMAT,
    songs: [{
      id: 100001, title: { ja: "タイトル", en: "Title" }, ruby: { ja: "るび" }, phonetic: null,
      lyricist: { ja: "作詞" }, composer: { ja: "作曲" }, arranger: null, bandName: null,
      scoreRanks: [{ rank: "SS", requiredScore: 1000000, battleRequiredScore: 900000 }],
    }],
    bands: [{ id: 1, name: { ja: "バンド" }, mainColor: "#112233" }],
    characters: [{ id: 10, name: { ja: "キャラ" }, mainColor: "#445566" }],
    gekisouCatalog: {
      skills: [{ id: 11, mission: 3, maxLevel: 5, name: { ja: "スキル" } }],
      supportSkills: [], members: [{ id: 10, name: { ja: "キャラ" }, subtitle: null }], snaps: [],
    },
  };
  const build: MusicBuildManifest = {
    format: "moenotes.music-data-build/1",
    replay: { format: "nnnotes.replay-manifest/1", manifestUrl: "replay/abc/manifest.json", sha256: "a".repeat(64), charts: 2 },
    provenance: { region: "tw", client: { versionName: "1.3.1", versionCode: null }, masterVersion: "master-abc", deckCommit: "commit-abc", exporterVersion: "0.2.7" },
  };
  return { facts, master, build };
}

function assemble(facts = syntheticCompact().facts, master = syntheticCompact().master, build = syntheticCompact().build) {
  return assembleMusicDataFromFacts(parseMusicFacts(facts), parseMusicMaster(master), {
    buildUrl: BUILD_URL, replay: build.replay, provenance: build.provenance,
  });
}

describe("compact music facts validators", () => {
  test("parseMusicFacts accepts valid wire tuples including a non-zero plainKind", () => {
    const { facts } = syntheticCompact();
    const parsed = parseMusicFacts(facts);
    expect(parsed).toEqual(facts);
    expect(parsed.plainKind).toBe(2);
  });

  test("parseMusicFacts fails closed with MusicDataError on corrupt inputs", () => {
    const corruptions: Array<(f: any) => void> = [
      (f) => { f.format = "moenotes.music-facts/99"; },
      (f) => { f.power = 0; },
      (f) => { f.power = NaN; },
      (f) => { f.plainKind = -1; },
      (f) => { f.bonus = []; },
      (f) => { f.songs[0].length = 7; },
      (f) => { f.songs[0][4] = 99; }, // song bonusIdx out of range
      (f) => { f.songs[0][7][0].length = 16; },
      (f) => { f.songs[0][7][0][1] = 4; }, // diffIdx
      (f) => { f.songs[0][7][0][5] = [1, 2]; }, // kinds5 length
      (f) => { f.songs[0][7][0][6] = [180, "bad", 180]; },
      (f) => { f.songs[0][7][0][14][5] = 4; }, // rangeCount > bonus row count
      (f) => { f.songs[0][7][0][14][6] = 9; }, // bonusIdx out of range
      (f) => { f.songs[0][7][0][15][2].pop(); }, // weightsPlainC length != positions
      (f) => { f.songs[0][7][0][15][3].pop(); }, // rangeRows length != rangeCount
      (f) => { f.songs[0][7][0][15][0][1] = -1; }, // negative radius
      (f) => { f.songs[0][7][0][15][3][0][6][1] = -2; }, // negative luck radius
      (f) => { f.songs[0][7][0][15][4][0].length = 1; }, // rwPlainC range dimension
      (f) => { f.songs[0][7][0][15][4].pop(); }, // rwPlainC positions dimension
      (f) => { f.songs[0][7][0][14][4] = [0]; }, // eventPos length mismatch with skillEventsMs
      (f) => { f.songs[0][7][1][0] = f.songs[0][7][0][0]; }, // duplicate scoreId
      (f) => { f.songs[0][7][0][16][1][0] = Infinity; }, // non-finite off weight
    ];
    for (const mutate of corruptions) {
      const f = structuredClone(syntheticCompact().facts) as any;
      mutate(f);
      expect(() => parseMusicFacts(f)).toThrow(MusicDataError);
    }
  });

  test("parseMusicMaster validates slim schema and rejects description leaks / bad scoreRanks", () => {
    const master = syntheticCompact().master;
    expect(parseMusicMaster(master).songs[0]?.id).toBe(100001);
    for (const mutate of [
      (m: any) => { m.format = "nnnotes.music-data/2"; },
      (m: any) => { m.gekisouCatalog.skills[0].description = { ja: "x" }; },
      (m: any) => { m.gekisouCatalog.skills[0].extra = 1; },
      (m: any) => { m.songs[0].scoreRanks = [{ rank: "SS", requiredScore: "bad" }]; },
      (m: any) => { m.bands = [{ name: "no-id" }]; },
    ]) {
      const copy = structuredClone(master) as any;
      mutate(copy);
      expect(() => parseMusicMaster(copy)).toThrow();
      try { parseMusicMaster(copy); } catch (error) { expect((error as Error).name).toBe("MusicDataError"); }
    }
  });
});

describe("assembleMusicDataFromFacts", () => {
  test("expands weights/rangeWeights only at plainKind slot with null elsewhere, synthKinds without holes", () => {
    const { facts } = syntheticCompact(2);
    const view = assemble();
    expect(view.format).toBe(MUSIC_FACTS_FORMAT);
    expect(plainKind(view)).toBe(2);
    expect(modelPower(view)).toBe(300000);
    expect(view.deck?.kinds).toHaveLength(3);
    view.deck?.kinds?.forEach((k) => expect(k && typeof k === "object" && Number.isInteger(k.id)).toBe(true));
    expect(view.deck?.gekisouAptitude).toBeNull();
    expect(aptitudeData(view)).toBe(false);

    const c0 = view.songs![0]!.charts![0]!;
    expect(c0.difficulty).toBe("expert");
    expect(c0.fullComboCount).toBe(640);
    expect(noteKinds(c0.notes?.byOperateType)).toEqual({ tap: 520, flick: 30, slide: 50, trace: 38, combo: 2 });
    expect(c0.bpm).toEqual({ main: 180, min: 175, max: 182, changes: [{ timeMs: 0, bpm: 180 }, { timeMs: 40000, bpm: 182 }] });
    const d = c0.deck!;
    expect("expectation" in d).toBe(true);
    expect(d.ranges).toHaveLength(2);
    expect(d.ranges![0]).toMatchObject({ index: 0, mission: 3, rankBonusPercent: 220, rankBonusPercents: [220, 170, 140, 100, 100] });
    expect(d.events).toEqual([[0, 10000], [1, 20000]]);
    const exp = d.expectation!;
    expect(exp.weights).toHaveLength(3);
    expect(exp.weights[0]).toBeNull();
    expect(exp.weights[1]).toBeNull();
    expect(exp.weights[2]).toEqual([[0.11, 0], [0.22, 0], [0.33, 0], [0.44, 0]]);
    expect(exp.rangeWeights).toHaveLength(3);
    expect(exp.rangeWeights![0]).toBeNull();
    expect(exp.rangeWeights![2]).toEqual([[[1, 0], [2, 0]], [[3, 0], [4, 0]], [[5, 0], [6, 0]], [[7, 0], [8, 0]]]);
    expect(exp.ranges[0]!.luckPoints).toEqual([50, 2.5]);
    expect("lotResults" in exp.ranges[0]!).toBe(false);
    expect(d.offSeeds).toHaveLength(1);
    expect(d.offSeeds![0]).toMatchObject({ seed: 0, score: 380000 });
    expect(d.offSeeds![0]!.weights).toHaveLength(3);
    expect(d.offSeeds![0]!.weights[0]).toBeNull();
    expect(d.offSeeds![0]!.weights[2]).toEqual([0.5, 0.6, 0.7, 0.8]);

    // Second chart (unplayable): expectation explicitly null, offSeeds [].
    const d1 = view.songs![0]!.charts![1]!.deck!;
    expect(d1.unplayable).toBe("no-gekisou");
    expect(d1.expectation).toBeNull();
    expect("expectation" in d1).toBe(true);
    expect(d1.offSeeds).toEqual([]);
    expect(d1.ranges).toHaveLength(2);
    expect(rangeMeasures(d1)).toEqual([]);

    expect(facts.power).toBe(300000); // untouched
  });

  test("injects snapshot provenance and absolute replay URL from build.json only, never invents master version", () => {
    const view = assemble();
    expect(view.provenance).toMatchObject({
      region: "tw", client: { versionName: "1.3.1" },
      master: { version: "master-abc" },
      deck: { name: "ournotes-deck", commit: "commit-abc" },
      exporter: { name: "nnnotes", version: "0.2.7" },
    });
    expect(view.replay?.manifestUrl).toBe(new URL("replay/abc/manifest.json", BUILD_URL).href);

    const { facts, master } = syntheticCompact();
    const noProv = assembleMusicDataFromFacts(parseMusicFacts(facts), parseMusicMaster(master), { buildUrl: BUILD_URL });
    expect(noProv.replay).toBeUndefined();
    expect(noProv.provenance?.master?.version).toBe("");
    expect(noProv.provenance?.master?.version).not.toBe(master.songs[0]?.id as unknown as string);
  });

  test("merges master text and scoreRanks by musicId, falls back safely when MM lacks a song", () => {
    const { facts, master, build } = syntheticCompact();
    master.songs = []; // simulate missing MM row
    const view = assemble(facts, master, build);
    expect(view.songs![0]).toMatchObject({ id: 100001, title: null, scoreRanks: [] });
    expect(view.songs![0]!.bgm?.length).toEqual({ durationMs: 99989, lengthMs: 99989 });

    const full = assemble();
    expect(full.songs![0]).toMatchObject({
      title: { ja: "タイトル", en: "Title" }, ruby: { ja: "るび" }, bandName: null,
      scoreRanks: [{ rank: "SS", requiredScore: 1000000, battleRequiredScore: 900000 }],
    });
  });

  test("is pure (accepts deep-frozen inputs) and memoizes by (facts, master, cacheKey)", () => {
    const { facts, master, build } = syntheticCompact();
    const freezeDeep = (value: unknown): void => {
      if (value && typeof value === "object") {
        Object.values(value).forEach(freezeDeep);
        Object.freeze(value);
      }
    };
    freezeDeep(facts); freezeDeep(master); freezeDeep(build);
    const arg = { buildUrl: BUILD_URL, replay: build.replay, provenance: build.provenance };
    const a = assembleMusicDataFromFacts(facts, master, arg);
    const b = assembleMusicDataFromFacts(facts, master, { ...arg });
    expect(a).toBe(b);
    // Different buildUrl / replay manifest changes cache key -> distinct object.
    const c = assembleMusicDataFromFacts(facts, master, { ...arg, buildUrl: "https://cdn.invalid/music/en-us/build.json" });
    expect(c).not.toBe(a);
    expect(c.replay?.manifestUrl).not.toBe(a.replay?.manifestUrl); // relative replay pointer resolves against its buildUrl
    const d = assembleMusicDataFromFacts(facts, master, { ...arg, buildUrl: "https://cdn.invalid/music/en-us/build.json" }, "custom-key");
    const e = assembleMusicDataFromFacts(facts, master, { ...arg, buildUrl: "https://cdn.invalid/music/en-us/build.json" }, "custom-key");
    expect(d).toBe(e);
  });

  test("passes assertSourceMusic whitelist in snap-source-vms with facts format", () => {
    const view = assemble();
    const emptyTable = { columns: [], rows: [] };
    const deckData = {
      provenance: { region: "tw", master: { version: "master-abc" }, deck: { commit: "commit-abc" } },
      master: { MasterCharacter: emptyTable, MasterGekisouSkillEffect: emptyTable, MasterMemberCard: emptyTable, MasterSupportCard: emptyTable },
    } as any;
    expect(() => buildSnapSourceCards(deckData, view, undefined, "en-US")).not.toThrow();
    expect(() => buildSnapSourceCards(deckData, { ...view, format: "nnnotes.music-data/99" }, undefined, "en-US")).toThrow("another replay snapshot");
  });

  test("AptitudeDetail renders nothing when deck.gekisouAptitude is null/absent (no empty pending box)", () => {
    const view = assemble();
    const data: MusicData = { ...view, deck: { ...view.deck, gekisouAptitude: null } };
    const state = { mode: "battle", ranks: [1, 1, 1], just: 1, great: 0, power: 0 } as ChartDataContext["state"];
    const row = { scoreId: 10000103, stats: data.songs![0]!.charts![0]!.deck!, unplayable: null } as unknown as ChartRow;
    const ctx = {
      data, state, locale: "en-US", tr: (key: string, values?: Record<string, string | number>) => t("en-US", `chartData.${key}`, values),
    } as unknown as ChartDataContext;
    expect(renderToStaticMarkup(createElement(AptitudeDetail, { ctx, row }))).toBe("");
  });
});

describe("synthKinds", () => {
  test("returns plainKind+1 dense kinds whose plainKind() resolves back to plainKind", () => {
    for (const pk of [0, 1, 5]) {
      const kinds = synthKinds(pk);
      expect(kinds).toHaveLength(pk + 1);
      expect(kinds.every((k) => k && typeof k.id === "number")).toBe(true);
      expect(plainKind({ deck: { kinds } })).toBe(pk);
    }
  });
});

// ---------------------------------------------------------------- Golden 404-chart parity on real sample

const sample = loadCompactSample();
const realTest = sample ? test : test.skip;

realTest("golden 404-chart parity: assembled facts view matches legacy MusicData across scenarios and 10009100 avoids aptitude", () => {
  const s = sample!;
  expect(s.legacy.songs).toHaveLength(101);
  expect(s.factsDoc.format).toBe(MUSIC_FACTS_FORMAT);
  const buildUrl = "https://cdn.invalid/music/zh-cn/build.json";
  const view = assembleMusicDataFromFacts(
    parseMusicFacts(s.factsDoc),
    parseMusicMaster(s.masterDoc),
    { buildUrl, replay: s.build.replay, provenance: s.build.provenance },
  );
  expect(view.format).toBe(MUSIC_FACTS_FORMAT);
  expect(view.songs).toHaveLength(101);
  expect(view.provenance?.region).toBe(s.legacy.provenance?.region);
  expect(view.provenance?.master?.version).toBe(s.legacy.provenance?.master?.version);
  expect(view.provenance?.deck?.commit).toBe(s.legacy.provenance?.deck?.commit);
  expect(view.provenance?.client).toEqual(s.legacy.provenance?.client);
  expect(view.replay?.manifestUrl).toBe(new URL(s.build.replay!.manifestUrl, buildUrl).href);
  expect(plainKind(view)).toBe(s.factsDoc.plainKind);

  // Memoization identity on repeated calls prevents useEffect([data]) thrashing.
  expect(assembleMusicDataFromFacts(s.factsDoc, s.masterDoc, { buildUrl, replay: s.build.replay, provenance: s.build.provenance })).toBe(view);

  const scenarios: Scenario[] = [
    { id: "battle", mode: "battle", ranks: [1, 1, 1], just: 1, great: 0 },
    { id: "free", mode: "free", ranks: [1, 1, 1], just: 1, great: 0 },
    { id: "free", mode: "free", ranks: [2, 3, 4], just: 0.6, great: 0.25 },
    { id: "battle", mode: "battle", ranks: [5, 2, 3], just: 0.73, great: 0.11 },
    { id: "battle", mode: "battle", ranks: [2, 4, 5], just: 0, great: 0.5 },
    { id: "battle", mode: "battle", ranks: [3, 1, 2], just: 0.42, great: 0.2 },
  ];
  const projectRows = (rows: ChartRow[]) => rows.map((r) => ({
    scoreId: r.scoreId, musicId: r.musicId, difficulty: r.difficulty, level: r.level, displayLevel: r.displayLevel,
    notes: r.notes, kinds: r.kinds, bpm: r.bpm, bpmMax: r.bpmMax, bpmMin: r.bpmMin, bpmChanges: r.bpmChanges,
    density: r.density, bgmMs: r.bgmMs, chartMs: r.chartMs, base: r.base, baseRange: r.baseRange, seeds: r.seeds,
    skip: r.skip, unplayable: r.unplayable, weights: r.weights, title: r.title, bandName: r.bandName, bandIds: r.bandIds,
    scoreRanks: r.scoreRanks,
  }));

  for (const sc of scenarios) {
    expect(projectRows(chartRows(view, sc))).toEqual(projectRows(chartRows(s.legacy, sc)));
  }
  expect(scenarioSupport(view)).toEqual(scenarioSupport(s.legacy));

  // Per-chart range measures, deck expectation fields and chart 10009100 sanity.
  const legacyByScore = new Map<number, { s: NonNullable<MusicData["songs"]>[number]; c: NonNullable<NonNullable<MusicData["songs"]>[number]["charts"]>[number] }>();
  for (const song of s.legacy.songs!) for (const chart of song.charts!) legacyByScore.set(chart.scoreId, { s: song, c: chart });
  let rangeChecked = 0, nonZeroLuckRadius = 0;
  for (const song of view.songs!) {
    for (const chart of song.charts!) {
      const ref = legacyByScore.get(chart.scoreId)!;
      expect(rangeMeasures(chart.deck)).toEqual(rangeMeasures(ref.c.deck));
      rangeChecked++;
      const lp = chart.deck?.expectation?.ranges?.map((r) => r.luckPoints[1]) ?? [];
      if (lp.some((r) => r > 0)) nonZeroLuckRadius++;
    }
  }
  expect(rangeChecked).toBe(404);
  expect(nonZeroLuckRadius).toBeGreaterThan(0);

  // Chart 10009100 is present and computes ordinary efficiency figures with zero aptitude layer.
  const row10009100 = chartRows(view).find((r) => r.scoreId === 10009100);
  expect(row10009100).toBeDefined();
  expect(row10009100!.base).toBeGreaterThan(0);
  expect(row10009100!.weights?.length).toBeGreaterThan(0);
  const ref10009100 = legacyByScore.get(10009100)!;
  expect(row10009100!.base).toBe(chartFigures(ref10009100.c.deck, plainKind(view), modelPower(view))?.base);
  expect(aptitudeData(view)).toBe(false);
});
