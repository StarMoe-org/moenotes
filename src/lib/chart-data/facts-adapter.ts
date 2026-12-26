/**
 * Strict validators and pure view-model assembly for the M4 compact music contracts
 * (`moenotes.music-facts/1`, `moenotes.music-master/1`, `moenotes.music-metrics/1`).
 *
 * Wire tuple layouts mirror `updater/music_compact.py` slot-for-slot; do not renumber slots here
 * without bumping the producer's `COMPACT_RECIPE`.
 */

import { DIFFICULTIES } from "./catalog";
import type {
  ChartFactRow,
  DeckMetaRow,
  MusicBuildManifest,
  MusicFactsDocument,
  MusicMasterSnapshot,
  MusicMetricsDocument,
  SongFactRow,
} from "./facts-types";
import type { ChartDeck, DataChart, DataProvenance, DataSong, DeckKind, Estimate, ExpectedRange, MusicData, ReplayReference } from "./types";

export const MUSIC_FACTS_FORMAT = "moenotes.music-facts/1" as const;
export const MUSIC_MASTER_FORMAT = "moenotes.music-master/1" as const;
export const MUSIC_METRICS_FORMAT = "moenotes.music-metrics/1" as const;
export type { MusicFactsDocument, MusicMasterSnapshot, MusicMetricsDocument } from "./facts-types";

export class MusicDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MusicDataError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const numOrNull = (value: unknown): value is number | null => value === null || isNum(value);
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const intOrNull = (value: unknown): value is number | null => value === null || isInt(value);
const isDiffIdx = (value: unknown): value is 0 | 1 | 2 | 3 => value === 0 || value === 1 || value === 2 || value === 3;
const isPair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && isNum(value[0]) && isNum(value[1]);
const isEstPair = (value: unknown): value is [number, number] => isPair(value) && value[1] >= 0;
const isDataTextOrNull = (value: unknown): value is Record<string, string | undefined> | null =>
  value === null || (isRecord(value) && Object.values(value).every((entry) => entry === undefined || typeof entry === "string"));

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new MusicDataError(message);
}

function isNumTuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(isNum);
}

function isNumOrNullTuple(value: unknown, length: number): value is Array<number | null> {
  return Array.isArray(value) && value.length === length && value.every(numOrNull);
}

// ---------------------------------------------------------------- validators

/** Validate `moenotes.music-metrics/1` (mirrors validate_music_metrics in music_compact.py). */
export function parseMusicMetrics(raw: unknown): MusicMetricsDocument {
  requireCondition(isRecord(raw), "music-metrics: expected an object");
  requireCondition(raw.format === MUSIC_METRICS_FORMAT, `music-metrics: unsupported format ${String(raw.format)}`);
  requireCondition(Array.isArray(raw.songs), "music-metrics: songs must be an array");
  const seenSongs = new Set<number>(), seenScores = new Set<number>();
  for (const song of raw.songs) {
    requireCondition(Array.isArray(song) && song.length === 3, "music-metrics: song tuple must have 3 slots");
    const [musicId, missions, rows] = song;
    requireCondition(isInt(musicId) && musicId > 0 && !seenSongs.has(musicId), "music-metrics: invalid or duplicate musicId");
    seenSongs.add(musicId);
    requireCondition(Array.isArray(missions) && missions.length <= 3 && missions.every(isInt), "music-metrics: invalid missions");
    requireCondition(Array.isArray(rows), "music-metrics: rows must be an array");
    for (const row of rows) {
      requireCondition(Array.isArray(row) && row.length === 14, "music-metrics: ChartMetricRow must have 14 slots");
      const [scoreId, diffIdx, durationMs] = row;
      requireCondition(isInt(scoreId) && scoreId > 0 && !seenScores.has(scoreId), "music-metrics: invalid or duplicate scoreId");
      seenScores.add(scoreId);
      requireCondition(isDiffIdx(diffIdx), "music-metrics: invalid difficulty index");
      requireCondition(durationMs === null || (isNum(durationMs) && durationMs > 0), "music-metrics: invalid durationMs");
      for (const idx of [3, 4, 5, 7, 8, 9, 10, 13]) {
        requireCondition(numOrNull(row[idx]), `music-metrics: non-finite metric slot ${idx}`);
      }
      requireCondition(intOrNull(row[6]) && intOrNull(row[11]), "music-metrics: notes/justNotes must be integers or null");
      requireCondition(row[12] === null || (isNum(row[12]) && row[12] >= 0 && row[12] <= 1), "music-metrics: invalid justRate");
    }
  }
  return raw as unknown as MusicMetricsDocument;
}

/** Validate `moenotes.music-facts/1` (mirrors validate_music_facts in music_compact.py). */
export function parseMusicFacts(raw: unknown): MusicFactsDocument {
  requireCondition(isRecord(raw), "music-facts: expected an object");
  requireCondition(raw.format === MUSIC_FACTS_FORMAT, `music-facts: unsupported format ${String(raw.format)}`);
  requireCondition(isNum(raw.power) && raw.power > 0, "music-facts: invalid power");
  requireCondition(isInt(raw.plainKind) && raw.plainKind >= 0, "music-facts: invalid plainKind");
  const bonus = raw.bonus;
  requireCondition(Array.isArray(bonus) && bonus.length > 0, "music-facts: invalid bonus dictionary");
  for (const combo of bonus) {
    requireCondition(Array.isArray(combo) && combo.every((row) => Array.isArray(row) && row.every(isNum)), "music-facts: invalid bonus combination");
  }
  if (raw.provenance !== undefined) {
    requireCondition(isRecord(raw.provenance), "music-facts: invalid provenance");
    const prov = raw.provenance as Record<string, unknown>;
    if (prov.deck !== undefined) {
      requireCondition(isRecord(prov.deck) && (prov.deck.name === undefined || typeof prov.deck.name === "string")
        && (prov.deck.source === undefined || typeof prov.deck.source === "string"), "music-facts: invalid provenance.deck");
    }
    if (prov.exporter !== undefined) {
      requireCondition(isRecord(prov.exporter) && (prov.exporter.name === undefined || typeof prov.exporter.name === "string")
        && (prov.exporter.version === undefined || typeof prov.exporter.version === "string"), "music-facts: invalid provenance.exporter");
    }
  }
  requireCondition(Array.isArray(raw.songs), "music-facts: songs must be an array");
  const seenScores = new Set<number>();
  for (const song of raw.songs) {
    requireCondition(Array.isArray(song) && song.length === 8, "music-facts: SongFactRow must have 8 slots");
    requireCondition(isInt(song[0]) && song[0] > 0, "music-facts: invalid musicId");
    requireCondition(numOrNull(song[1]), "music-facts: invalid bgmMs");
    requireCondition(Array.isArray(song[2]) && song[2].every(isInt), "music-facts: invalid bandIds");
    requireCondition(intOrNull(song[3]), "music-facts: invalid musicType");
    requireCondition(isInt(song[4]) && song[4] >= 0 && song[4] < bonus.length, "music-facts: invalid song bonusIdx");
    requireCondition(Array.isArray(song[5]) && song[5].length <= 3 && song[5].every(isNum), "music-facts: invalid missions");
    requireCondition(song[6] === null || typeof song[6] === "string", "music-facts: invalid jacket");
    requireCondition(Array.isArray(song[7]), "music-facts: charts must be an array");
    for (const chart of song[7]) {
      requireCondition(Array.isArray(chart) && chart.length === 17, "music-facts: ChartFactRow must have 17 slots");
      requireCondition(isInt(chart[0]) && chart[0] > 0 && !seenScores.has(chart[0]), "music-facts: invalid or duplicate scoreId");
      seenScores.add(chart[0]);
      requireCondition(isDiffIdx(chart[1]), "music-facts: invalid difficulty index");
      for (const idx of [2, 3, 8, 9, 10, 11]) {
        requireCondition(numOrNull(chart[idx]), `music-facts: non-finite chart slot ${idx}`);
      }
      requireCondition(intOrNull(chart[4]), "music-facts: invalid judgedNotes");
      requireCondition(isNumTuple(chart[5], 5), "music-facts: invalid kinds5");
      requireCondition(isNumOrNullTuple(chart[6], 3), "music-facts: invalid bpm tuple");
      requireCondition(Array.isArray(chart[7]) && chart[7].every(isPair), "music-facts: invalid bpmChanges");
      requireCondition(Array.isArray(chart[12]) && chart[12].every(isNum), "music-facts: invalid skillEventsMs");
      requireCondition(Array.isArray(chart[13]) && chart[13].every(isPair), "music-facts: invalid fevers");

      const dm = chart[14];
      requireCondition(Array.isArray(dm) && dm.length === 7, "music-facts: deckMeta must have 7 slots");
      const [positions, skip, justNotes, unplayable, eventPos, rangeCount, bonusIdx] = dm;
      requireCondition(isInt(positions) && positions >= 0, "music-facts: invalid positions");
      requireCondition(numOrNull(skip) && numOrNull(justNotes), "music-facts: invalid skip/justNotes");
      requireCondition(unplayable === null || typeof unplayable === "string", "music-facts: invalid unplayable");
      requireCondition(eventPos === null || (Array.isArray(eventPos) && eventPos.every(isInt) && eventPos.length === (chart[12] as unknown[]).length),
        "music-facts: invalid eventPos");
      requireCondition(isInt(rangeCount) && rangeCount >= 0, "music-facts: invalid rangeCount");
      requireCondition(isInt(bonusIdx) && bonusIdx >= 0 && bonusIdx < bonus.length && rangeCount <= bonus[bonusIdx]!.length,
        "music-facts: bonusIdx/rangeCount mismatch");

      const exp = chart[15];
      if (exp !== null) {
        requireCondition(Array.isArray(exp) && exp.length === 5, "music-facts: exp must be null or a 5-slot tuple");
        const [scoreEst, scorePerfectC, weightsPlainC, rangeRows, rwPlainC] = exp;
        requireCondition(isEstPair(scoreEst), "music-facts: invalid scoreEst");
        requireCondition(isNum(scorePerfectC), "music-facts: invalid scorePerfect center");
        requireCondition(Array.isArray(weightsPlainC) && weightsPlainC.length === positions && weightsPlainC.every(isNum),
          "music-facts: weightsPlainC length must match positions");
        requireCondition(Array.isArray(rangeRows) && rangeRows.length === rangeCount, "music-facts: rangeRows length must match rangeCount");
        for (const rr of rangeRows) {
          requireCondition(Array.isArray(rr) && rr.length === 7, "music-facts: rangeRow must have 7 slots");
          for (const x of rr.slice(0, 6)) requireCondition(isNum(x), "music-facts: invalid rangeRow number");
          requireCondition(isEstPair(rr[6]), "music-facts: invalid luckEst");
        }
        if (rwPlainC !== null) {
          requireCondition(Array.isArray(rwPlainC) && rwPlainC.length === positions
            && rwPlainC.every((row) => Array.isArray(row) && row.length === rangeCount && row.every(isNum)),
            "music-facts: invalid rwPlainC dimensions");
        }
      }

      const off = chart[16];
      if (off !== null) {
        requireCondition(Array.isArray(off) && off.length === 2 && isNum(off[0]) && Array.isArray(off[1]) && off[1].every(isNum),
          "music-facts: invalid off tuple");
      }
    }
  }
  return raw as unknown as MusicFactsDocument;
}

/** Validate `moenotes.music-master/1` (mirrors validate_music_master in music_compact.py). */
export function parseMusicMaster(raw: unknown): MusicMasterSnapshot {
  requireCondition(isRecord(raw), "music-master: expected an object");
  requireCondition(raw.format === MUSIC_MASTER_FORMAT, `music-master: unsupported format ${String(raw.format)}`);
  requireCondition(Array.isArray(raw.songs), "music-master: songs must be an array");
  for (const song of raw.songs) {
    requireCondition(isRecord(song) && isInt(song.id), "music-master: invalid song entry");
    for (const field of ["title", "ruby", "phonetic", "lyricist", "composer", "arranger", "bandName"]) {
      if (field in song) requireCondition(isDataTextOrNull(song[field]), `music-master: invalid song ${field}`);
    }
    requireCondition(Array.isArray(song.scoreRanks) && song.scoreRanks.every((rank) => isRecord(rank)
      && typeof rank.rank === "string" && isNum(rank.requiredScore)
      && (rank.battleRequiredScore === undefined || isNum(rank.battleRequiredScore))), "music-master: invalid scoreRanks");
  }
  for (const key of ["bands", "characters"] as const) {
    requireCondition(Array.isArray(raw[key]) && raw[key].every((entry) => isRecord(entry) && "id" in entry && "name" in entry
      && isDataTextOrNull(entry.name) && (entry.mainColor === undefined || entry.mainColor === null || typeof entry.mainColor === "string")),
      `music-master: invalid ${key}`);
  }
  const cat = raw.gekisouCatalog;
  requireCondition(isRecord(cat), "music-master: missing gekisouCatalog");
  for (const key of ["skills", "supportSkills"] as const) {
    const rows = cat[key];
    requireCondition(Array.isArray(rows) && rows.every((row) => isRecord(row) && isInt(row.id) && isDataTextOrNull(row.name ?? null)
      && Object.keys(row).every((k) => ["id", "mission", "maxLevel", "name"].includes(k))), `music-master: invalid gekisouCatalog.${key}`);
  }
  for (const key of ["members", "snaps"] as const) {
    const rows = cat[key];
    requireCondition(Array.isArray(rows) && rows.every((row) => isRecord(row) && isInt(row.id) && isDataTextOrNull(row.name ?? null)
      && (row.subtitle === undefined || isDataTextOrNull(row.subtitle))
      && Object.keys(row).every((k) => ["id", "name", "subtitle"].includes(k))), `music-master: invalid gekisouCatalog.${key}`);
  }
  return raw as unknown as MusicMasterSnapshot;
}

// ---------------------------------------------------------------- assembly

/** Sparse-safe `deck.kinds`: plain descriptor at `plainKind`, `{id: i}` at every other index (no array holes). */
export function synthKinds(plainKind: number): DeckKind[] {
  return Array.from({ length: plainKind + 1 }, (_, i): DeckKind => i === plainKind
    ? {
      id: plainKind, effectType: 2000, durationMs: 5000, skillTargetIds: [],
      skillConditionGroup: 0, skillReleaseConditionGroup: 0, effectLimitCount: 0, effectExecuteLimitCount: 0,
    }
    : { id: i });
}

/** Expand 5-group counts [tap, flick, slide, trace, combo] to representative NoteOperateType keys. */
export function noteKindsToOp(kinds5: readonly number[]): Record<string, number> {
  return { 1: kinds5[0]!, 40: kinds5[1]!, 20: kinds5[2]!, 60: kinds5[3]!, 120: kinds5[4]! };
}

function expandDeck(dm: DeckMetaRow, exp: ChartFactRow[15], off: ChartFactRow[16], missions: readonly number[], bonus: number[][][], plainKind: number, skillEventsMs: readonly number[]): ChartDeck {
  const [positions, skip, justNotes, unplayable, eventPos, rangeCount, bonusIdx] = dm;
  const bonusRows = bonus[bonusIdx]!;
  const ranges = Array.from({ length: rangeCount }, (_, i) => {
    const percents = bonusRows[i] ?? [];
    return { index: i, mission: missions[i]!, rankBonusPercent: percents[0]!, rankBonusPercents: [...percents] };
  });
  const events = skillEventsMs.map((ms, i) => [eventPos ? eventPos[i]! : i, ms] as const);

  let expectation: NonNullable<ChartDeck["expectation"]> | null = null;
  if (exp !== null) {
    const [scoreEst, scorePerfectC, weightsPlainC, rangeRows, rwPlainC] = exp;
    const weights: NonNullable<ChartDeck["expectation"]>["weights"] = Array.from({ length: plainKind + 1 }, (_, k): readonly Estimate[] | null => k === plainKind
      ? weightsPlainC.map((c): Estimate => [c, 0]) : null);
    const rw: NonNullable<NonNullable<ChartDeck["expectation"]>["rangeWeights"]> | null = rwPlainC === null ? null
      : Array.from({ length: plainKind + 1 }, (_, k) => k === plainKind
        ? rwPlainC.map((row) => row.map((v): Estimate => [v, 0]))
        : null);
    const rangesOut: ExpectedRange[] = rangeRows.map((rr) => ({
      rangeScore: [rr[0], 0],
      rangeScorePerfect: [rr[1], 0],
      rankBonus: [rr[2], 0],
      rankBonusPerfect: [rr[3], 0],
      maxCombo: rr[4],
      justCount: rr[5],
      luckPoints: [rr[6][0], rr[6][1]],
    }));
    expectation = {
      score: [scoreEst[0], scoreEst[1]],
      scorePerfect: [scorePerfectC, 0],
      weights,
      rangeWeights: rw,
      ranges: rangesOut,
    };
  }

  const offWeights = (row: readonly number[]): Array<readonly (number | null)[] | null> =>
    Array.from({ length: plainKind + 1 }, (_, k) => (k === plainKind ? row : null));
  const offSeeds = off === null ? [] : [{ seed: 0, score: off[0], weights: offWeights(off[1]) }];

  return {
    positions,
    skip,
    justNotes: justNotes!,
    unplayable,
    ranges,
    events,
    expectation,
    offSeeds,
    gekisouAptitude: null,
  };
}

export interface AssembleMusicBuild {
  buildUrl: string;
  replay?: ReplayReference;
  provenance?: {
    region?: string;
    client?: DataProvenance["client"];
    masterVersion?: string;
    deckCommit?: string;
  };
}

const ASSEMBLED_CACHE_LIMIT = 4;
// Two-level WeakMap keyed by input object identity: no strong reference pins `facts` or `master` alive.
const assembledCache = new WeakMap<object, WeakMap<object, Map<string, MusicData>>>();

/**
 * Pure expansion of `facts` + `master` + `<site>/build.json` snapshot metadata into a `MusicData` view model.
 * Memoized on `(facts, master, cacheKey)` so repeated renders receive the identical `MusicData` reference.
 * Inputs are never mutated and `master.version` is only ever taken from `build.provenance.masterVersion`.
 */
export function assembleMusicDataFromFacts(
  facts: MusicFactsDocument,
  master: MusicMasterSnapshot,
  build: AssembleMusicBuild,
  cacheKey?: string,
): MusicData {
  const memoKey = cacheKey ?? [
    build.buildUrl, build.replay?.sha256 ?? "", build.replay?.manifestUrl ?? "",
    build.provenance?.region ?? "", build.provenance?.masterVersion ?? "", build.provenance?.deckCommit ?? "",
  ].join("\n");
  let byMaster = assembledCache.get(facts);
  const cached = byMaster?.get(master)?.get(memoKey);
  if (cached) return cached;

  const plainKind = facts.plainKind;
  const masterSongs = new Map(master.songs.map((song) => [song.id, song] as const));
  const provenance: DataProvenance = {
    ...(facts.provenance?.developmentSample !== undefined ? { developmentSample: facts.provenance.developmentSample } : {}),
    ...(facts.provenance?.localModel !== undefined ? { localModel: facts.provenance.localModel } : {}),
    ...(facts.provenance?.exporter !== undefined ? { exporter: facts.provenance.exporter } : {}),
    region: build.provenance?.region ?? "",
    master: { version: build.provenance?.masterVersion ?? "" },
    deck: { ...(facts.provenance?.deck ?? {}), ...(build.provenance?.deckCommit !== undefined ? { commit: build.provenance.deckCommit } : {}) },
    ...(build.provenance?.client !== undefined ? { client: build.provenance.client } : {}),
  };

  const songs: DataSong[] = facts.songs.map((row) => {
    const mm = masterSongs.get(row[0]);
    const textFields: Partial<Pick<DataSong, "title" | "ruby" | "phonetic" | "lyricist" | "composer" | "arranger" | "bandName" | "scoreRanks">> = mm
      ? {
        title: mm.title ?? null, ruby: mm.ruby ?? null, phonetic: mm.phonetic ?? null,
        lyricist: mm.lyricist ?? null, composer: mm.composer ?? null, arranger: mm.arranger ?? null,
        bandName: mm.bandName ?? null, scoreRanks: mm.scoreRanks ?? [],
      }
      : { title: null, scoreRanks: [] };
    const charts: DataChart[] = row[7].map((c) => {
      return {
        scoreId: c[0],
        difficulty: DIFFICULTIES[c[1]],
        level: c[2]!,
        displayLevel: c[3]!,
        fullComboCount: c[4]!,
        notes: { judged: c[4]!, byOperateType: noteKindsToOp(c[5]) },
        bpm: {
          main: c[6][0]!, min: c[6][1]!, max: c[6][2]!,
          changes: c[7].map(([timeMs, bpm]) => ({ timeMs, bpm })),
        },
        firstNoteMs: c[8]!,
        lastJudgedNoteMs: c[9]!,
        lastNoteMs: c[10]!,
        musicLengthMs: c[11]!,
        skillEventsMs: c[12],
        fevers: c[13],
        deck: expandDeck(c[14], c[15], c[16], row[5], facts.bonus, plainKind, c[12]),
      };
    });
    return {
      id: row[0],
      ...textFields,
      bandIds: row[2],
      ...(row[3] !== null ? { musicType: row[3] } : {}),
      gekisouMissions: row[5],
      ...(row[6] !== null ? { jacket: row[6] } : {}),
      bgm: { length: { durationMs: row[1], lengthMs: row[1] } },
      charts,
    };
  });

  const view: MusicData = {
    format: facts.format,
    languages: ["ja", "en", "zh-Hant", "zh-Hans", "ko"],
    provenance,
    bands: master.bands,
    characters: master.characters,
    gekisouCatalog: master.gekisouCatalog,
    deck: { model: { power: facts.power }, kinds: synthKinds(plainKind), gekisouAptitude: null },
    songs,
    ...(build.replay ? {
      replay: { ...build.replay, manifestUrl: new URL(build.replay.manifestUrl, build.buildUrl).href },
    } : {}),
  };

  if (!byMaster) {
    byMaster = new WeakMap();
    assembledCache.set(facts, byMaster);
  }
  let byKey = byMaster.get(master);
  if (!byKey) {
    byKey = new Map();
    byMaster.set(master, byKey);
  }
  byKey.delete(memoKey);
  byKey.set(memoKey, view);
  while (byKey.size > ASSEMBLED_CACHE_LIMIT) byKey.delete(byKey.keys().next().value!);
  return view;
}

// Keep `MusicBuildManifest` type reachable from adapter consumers without importing it twice.
export type { MusicBuildManifest, SongFactRow };
