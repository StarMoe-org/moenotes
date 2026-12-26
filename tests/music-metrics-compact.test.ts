import { describe, expect, test } from "bun:test";
import { MUSIC_METRICS_FORMAT, MusicDataError, parseMusicMetrics } from "../src/lib/chart-data/facts-adapter";
import type { ChartMetricRow, MusicMetricsDocument } from "../src/lib/chart-data/facts-types";
import type { MusicData } from "../src/lib/chart-data/types";
import { buildMetricsIndex, chartMetrics, formatBpm, formatDuration, formatNumber, formatPercent, lookupMetrics } from "../src/lib/music/metrics";
import { loadCompactSample } from "./helpers/music-compact-sample";

function syntheticMetrics(): MusicMetricsDocument {
  const row: ChartMetricRow = [10000103, 3, 120000, 180, 90, 180, 670, 6.7, 0.62, 4.21, 25.3, 44, 0.5, null];
  return { format: MUSIC_METRICS_FORMAT, songs: [[100001, [3, 2, 1], [row]]] };
}

describe("music-metrics compact contract", () => {
  test("parseMusicMetrics accepts valid 14-slot rows", () => {
    const doc = syntheticMetrics();
    const parsed = parseMusicMetrics(doc);
    expect(parsed).toEqual(doc);
  });

  test("parseMusicMetrics rejects corruption with MusicDataError", () => {
    const cases: Array<(m: any) => void> = [
      (m) => { m.format = "nnnotes.music-data/2"; },
      (m) => { m.songs[0].length = 2; },
      (m) => { m.songs[0][1] = [1, 2, 3, 4]; },
      (m) => { m.songs[0][2][0].length = 15; },
      (m) => { m.songs[0][2][0][0] = 0; },
      (m) => { m.songs[0][2].push(structuredClone(m.songs[0][2][0])); }, // duplicate scoreId
      (m) => { m.songs.push([100001, [1], []]); }, // duplicate musicId
      (m) => { m.songs[0][2][0][1] = 4; },
      (m) => { m.songs[0][2][0][2] = -5; }, // negative durationMs
      (m) => { m.songs[0][2][0][6] = 1.5; }, // non-int notes
      (m) => { m.songs[0][2][0][12] = 1.2; }, // justRate > 1
      (m) => { m.songs[0][2][0][12] = -0.1; }, // justRate < 0
      (m) => { m.songs[0][2][0][13] = Infinity; },
    ];
    for (const mutate of cases) {
      const m = syntheticMetrics() as any;
      mutate(m);
      expect(() => parseMusicMetrics(m)).toThrow(MusicDataError);
    }
  });

  test("buildMetricsIndex expands MusicMetricsDocument directly and preserves null slots (null vs 0)", () => {
    const doc = syntheticMetrics();
    doc.songs[0]![2].push([10000102, 2, null, null, null, null, null, null, null, null, null, 0, 0, 12.5]);
    const index = buildMetricsIndex(doc);
    expect(index.byScore.size).toBe(2);
    expect(index.byChart.size).toBe(2);
    const expert = lookupMetrics(index, 100001, "expert", 10000103);
    expect(expert).not.toBeNull();
    expect(expert).toMatchObject({
      scoreId: 10000103, musicId: 100001, difficulty: "expert", durationMs: 120000,
      bpm: 180, bpmMin: 90, bpmMax: 180, notes: 670, nps: 6.7, skillCoverage: 0.62,
      rate: 4.21, perMinute: 25.3, justNotes: 44, justRate: 0.5, luckPoints: null, missions: [3, 2, 1],
    });
    // lookup by scoreId has priority, falls back to `${musicId}:${difficulty}`.
    expect(lookupMetrics(index, 999, "expert", 10000103)).toBe(expert);
    expect(lookupMetrics(index, 100001, "expert", null)).toBe(expert);
    expect(lookupMetrics(index, 100001, "missing-diff", 999999)).toBeNull();
    const hard = lookupMetrics(index, 100001, "hard", 999999)!;
    expect(hard.difficulty).toBe("hard");
    expect(hard.luckPoints).toBe(12.5);
    expect(hard.justNotes).toBe(0);
    expect(hard.justRate).toBe(0);
    // Memoized on the document object reference.
    expect(buildMetricsIndex(doc)).toBe(index);
    expect(buildMetricsIndex(null)).toBe(buildMetricsIndex(undefined));

    // Same fields also come back from legacy MusicData branch untouched.
    const legacy: MusicData = {
      deck: { model: { power: 300000 }, kinds: [{ id: 0, effectType: 2000 }] },
      songs: [{
        id: 100001, gekisouMissions: [1, 2, 3], bgm: { length: { durationMs: 120000 } },
        charts: [{ scoreId: 10000103, difficulty: "expert", level: 28, notes: { judged: 670 } }],
      }],
    };
    const legacyIndex = buildMetricsIndex(legacy);
    expect(legacyIndex.byScore.get(10000103)).toEqual(chartMetrics(legacy, legacy.songs![0]!, legacy.songs![0]!.charts![0]!));
  });

  test("chartMetrics remains untouched for MusicData and buildMetricsIndex prefers metrics rows when given metrics doc", () => {
    const doc = syntheticMetrics();
    const index = buildMetricsIndex(doc);
    // rate 4.21 per unit power from the wire, not recomputed from weights.
    expect(index.byScore.get(10000103)?.rate).toBe(4.21);
  });
});

const sample = loadCompactSample();
const realTest = sample ? test : test.skip;

realTest("404-chart parity: buildMetricsIndex(MusicMetricsDocument) matches legacy chartMetrics within wire precision and exact display strings", () => {
  const s = sample!;
  const metricsIndex = buildMetricsIndex(s.metricsDoc);
  const legacyIndex = buildMetricsIndex(s.legacy);
  expect(metricsIndex.byScore.size).toBe(404);
  expect(metricsIndex.byChart.size).toBe(404);
  expect(legacyIndex.byScore.size).toBe(404);

  const close = (legacy: number | null, compact: number | null, tol: number, label: string) => {
    if (legacy === null || compact === null) {
      expect({ label, compact }).toEqual({ label, compact: legacy });
      return;
    }
    expect(Math.abs(legacy - compact), label).toBeLessThanOrEqual(tol);
  };

  let compared = 0, formattedChecks = 0, nonNullLuck = 0, nullLuck = 0;
  for (const [scoreId, lm] of legacyIndex.byScore) {
    const mm = metricsIndex.byScore.get(scoreId)!;
    expect(mm, `scoreId ${scoreId} present in compact metrics`).toBeDefined();
    expect(mm.scoreId).toBe(lm.scoreId);
    expect(mm.musicId).toBe(lm.musicId);
    expect(mm.difficulty).toBe(lm.difficulty);
    expect(mm.missions).toEqual(lm.missions);
    expect(mm.durationMs).toBe(lm.durationMs);
    expect(mm.bpm).toBe(lm.bpm);
    expect(mm.bpmMin).toBe(lm.bpmMin);
    expect(mm.bpmMax).toBe(lm.bpmMax);
    expect(mm.notes).toBe(lm.notes);
    expect(mm.justNotes).toBe(lm.justNotes);

    // Wire precision: nps 4, skillCoverage/rate 6, perMinute 5, luckPoints 3 decimals.
    close(lm.nps, mm.nps, 5.1e-5, `nps ${scoreId}`);
    close(lm.skillCoverage, mm.skillCoverage, 5.1e-7, `skillCoverage ${scoreId}`);
    close(lm.rate, mm.rate, 5.1e-7, `rate ${scoreId}`);
    close(lm.perMinute, mm.perMinute, 5.1e-6, `perMinute ${scoreId}`);
    close(lm.luckPoints, mm.luckPoints, 5.1e-4, `luckPoints ${scoreId}`);

    // luckPoints null must stay null (never serialized as 0).
    expect(mm.luckPoints === null).toBe(lm.luckPoints === null);
    if (mm.luckPoints === null) nullLuck++; else nonNullLuck++;

    // Precomputed justRate uses real judged-note counts from notes; it is a valid share in [0, 1].
    expect(mm.justRate).not.toBeNull();
    expect(mm.justRate!).toBeGreaterThanOrEqual(0);
    expect(mm.justRate!).toBeLessThanOrEqual(1);

    // Formatting parity (100% of sampled chart strings).
    expect(formatBpm(mm)).toBe(formatBpm(lm));
    expect(formatDuration(mm.durationMs)).toBe(formatDuration(lm.durationMs));
    expect(formatPercent(mm.skillCoverage, "zh-CN", 1)).toBe(formatPercent(lm.skillCoverage, "zh-CN", 1));
    expect(formatPercent(mm.justRate, "zh-CN", 1)).not.toBe("—");
    expect(formatNumber(mm.rate, "zh-CN", 2)).toBe(formatNumber(lm.rate, "zh-CN", 2));
    expect(formatNumber(mm.perMinute, "zh-CN", 2)).toBe(formatNumber(lm.perMinute, "zh-CN", 2));
    formattedChecks += 6;
    compared++;
  }
  expect(compared).toBe(404);
  expect(formattedChecks).toBe(404 * 6);
  expect(nonNullLuck + nullLuck).toBe(404);
  expect(nonNullLuck).toBeGreaterThan(0);
  expect(nullLuck).toBeGreaterThan(0);

  // lookupMetrics works with both index and real chart metadata.
  const first = metricsIndex.byChart.keys().next().value as string;
  const [musicId, diff] = first.split(":");
  expect(lookupMetrics(metricsIndex, Number(musicId), diff!)).toBeDefined();
});
