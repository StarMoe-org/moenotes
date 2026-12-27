import type { DataBand, DataProvenance, DataScoreRank, DataText, GekisouCatalog, ReplayReference } from "./types";

/** Format tags of the compact music contracts produced by updater/music_compact.py. */
export type MusicFactsFormat = "moenotes.music-facts/1";
export type MusicMetricsFormat = "moenotes.music-metrics/1";
export type MusicMasterFormat = "moenotes.music-master/1";

/** DIFFICULTIES index: 0 easy, 1 normal, 2 hard, 3 expert. */
export type DifficultyIndex = 0 | 1 | 2 | 3;
/** [center, radius] estimate (radius 0 for centers expanded from the wire). */
export type WireEstimate = readonly [number, number];

// ---------------------------------------------------------------- moenotes.music-metrics/1

/**
 * 14 slots: [0] scoreId, [1] diffIdx, [2] durationMs, [3] bpm, [4] bpmMin, [5] bpmMax, [6] notes (judged),
 * [7] nps, [8] skillCoverage, [9] rate, [10] perMinute, [11] justNotes, [12] justRate, [13] luckPoints.
 */
export type ChartMetricRow = [
  number, DifficultyIndex, number | null, number | null, number | null, number | null,
  number | null, number | null, number | null, number | null, number | null,
  number | null, number | null, number | null,
];

/** [musicId, missions (up to 3), chart metric rows in easy→expert order]. */
export type MusicMetricsSongRow = [number, number[], ChartMetricRow[]];

export interface MusicMetricsDocument {
  format: MusicMetricsFormat;
  songs: MusicMetricsSongRow[];
}

// ---------------------------------------------------------------- moenotes.music-facts/1

/** [rsC, rspC, rbC, rbpC, maxCombo, justCount, luckEst:[mean, radius]]. */
export type RangeFactRow = [number, number, number, number, number, number, WireEstimate];

/** [scoreEst:[c, r], scorePerfectC, weightsPlainC, rangeRows, rwPlainC]. */
export type ExpFactRow = [WireEstimate, number, number[], RangeFactRow[], number[][] | null];

/** [offScore, offWeightsPlain]. */
export type OffFactRow = [number, number[]];

/** [positions, skip, justNotes, unplayable, eventPos, rangeCount, bonusIdx]. */
export type DeckMetaRow = [number, number | null, number | null, string | null, number[] | null, number, number];

/** [main, min, max]. */
export type BpmFactRow = [number | null, number | null, number | null];

/**
 * 17 slots: [0] scoreId, [1] diffIdx, [2] level, [3] displayLevel, [4] judgedNotes, [5] kinds5
 * [tap, flick, slide, trace, combo], [6] bpm:[main, min, max], [7] bpmChanges:[[timeMs, bpm], ...],
 * [8] firstNoteMs, [9] lastJudgedNoteMs, [10] lastNoteMs, [11] musicLengthMs, [12] skillEventsMs,
 * [13] fevers:[[s, e], ...], [14] deckMeta, [15] exp, [16] off.
 */
export type ChartFactRow = [
  number, DifficultyIndex, number | null, number | null, number | null,
  number[], BpmFactRow, [number, number][], number | null, number | null, number | null, number | null,
  number[], [number, number][], DeckMetaRow, ExpFactRow | null, OffFactRow | null,
];

/** [musicId, bgmMs|null, bandIds, musicType, bonusIdx, missions (up to 3), jacket, charts]. */
export type SongFactRow = [number, number | null, number[], number | null, number, number[], string | null, ChartFactRow[]];

/** Language-independent provenance slice carried by music-facts. */
export interface MusicFactsProvenance {
  deck?: { name?: string; source?: string };
  exporter?: { name?: string; version?: string };
  developmentSample?: string;
  localModel?: DataProvenance["localModel"];
}

export interface MusicFactsDocument {
  format: MusicFactsFormat;
  power: number;
  plainKind: number;
  bonus: number[][][];
  provenance?: MusicFactsProvenance;
  songs: SongFactRow[];
}

// ---------------------------------------------------------------- moenotes.music-master/1

export interface MusicMasterSong {
  id: number;
  title?: DataText | null;
  ruby?: DataText | null;
  phonetic?: DataText | null;
  lyricist?: DataText | null;
  composer?: DataText | null;
  arranger?: DataText | null;
  bandName?: DataText | null;
  scoreRanks: DataScoreRank[];
}

export interface MusicMasterSnapshot {
  format: MusicMasterFormat;
  songs: MusicMasterSong[];
  bands: DataBand[];
  characters: DataBand[];
  gekisouCatalog: GekisouCatalog;
}

// ---------------------------------------------------------------- <musicSite>/build.json

export interface MusicBuildFilePointer {
  file: string;
  sha256?: string;
  bytes?: number;
}

export interface MusicBuildProvenance {
  region?: string;
  client?: DataProvenance["client"];
  masterVersion?: string;
  deckCommit?: string;
  exporterVersion?: string;
}

/** Marker payload at <musicSite>/build.json (moenotes.music-data-build/1) plus M4 compact pointers. */
export interface MusicBuildManifest {
  format?: string;
  file?: string;
  sha256?: string;
  bytes?: number;
  archive?: string;
  replay?: ReplayReference;
  songs?: number;
  charts?: number;
  jackets?: number;
  inputs?: Record<string, unknown>;
  siteRoot?: string;
  provenance?: MusicBuildProvenance;
  facts?: MusicBuildFilePointer;
  metrics?: MusicBuildFilePointer;
  master?: MusicBuildFilePointer;
}
