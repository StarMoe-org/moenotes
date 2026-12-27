"use client";

import { useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { ChartRow } from "@/lib/chart-data/catalog";
import type { ChartDataState } from "@/lib/chart-data/query";
import { DIFFICULTIES } from "@/lib/chart-data/ranking";
import { localizeDataText } from "@/lib/chart-data/text";
import { t } from "@/i18n";
import type { ScenarioSupport } from "@/lib/chart-data/scenario";
import type { DataBand, MusicData } from "@/lib/chart-data/types";
import type { SnapRankRequest, SnapRankingSource, SnapRankingState } from "@/lib/chart-data/snap-client";
import type { SnapEvaluationProfile } from "@/lib/chart-data/snap-types";
import { DIFFICULTY_SHORT_LABELS, isMusicDifficulty } from "@/lib/music/difficulty";
import { isEstimate } from "@/lib/chart-data/expectation";

/** Everything the views share: the data, the choices and the text helpers. */
export interface ChartDataContext {
  locale: AppLocale;
  /** `t(locale, "chartData.<key>")`. */
  tr: (key: string, values?: Record<string, string | number>) => string;
  data: MusicData;
  musicSite?: string;
  /** Every chart, with the figures of the current scenario. */
  rows: ChartRow[];
  byScore: ReadonlyMap<number, ChartRow>;
  bands: ReadonlyMap<string, DataBand>;
  /** The file has deck statistics (a file made with --no-deck has none). */
  hasStats: boolean;
  support: ScenarioSupport;
  state: ChartDataState;
  update: (patch: Partial<ChartDataState>) => void;
  /** Skill values as fractions (1 = +100 %). */
  skills: number[];
  title: (row: ChartRow) => string;
  bandName: (row: ChartRow) => string;
  bandColor: (row: ChartRow) => string;
  jacketUrl: (row: ChartRow) => string | null;
  songHref: (row: ChartRow) => string;
  previewHref: (row: ChartRow) => string;
  lengthOf: (row: ChartRow) => number | null;
  eff: (row: ChartRow) => { rate: number | null; perMinute: number | null };
  openChart: (scoreId: number) => void;
  /** The rows the band and difficulty filters leave. */
  pool: ChartRow[];
  snap?: { analysis?: SnapRankRequest | undefined; active: boolean; profile: SnapEvaluationProfile; measurement: SnapRankingState; source: SnapRankingSource | null } | undefined;
}

export const fmt = (v: number | null | undefined, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(d));
export const fmtInt = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v).toLocaleString() : "–");
/** Preserve numerical enclosures; rounding both ends can exclude the center or invent a zero-width interval. */
export const fmtBounds = (bounds: readonly [number, number] | null | undefined) => bounds && bounds.every(Number.isFinite) && bounds[0] <= bounds[1]
  ? `[${bounds[0]}, ${bounds[1]}]` : "–";
export const fmtEstimate = (value: unknown) => isEstimate(value)
  ? `${value[0]}${value[1] > 0 ? ` ${fmtBounds([value[0] - value[1], value[0] + value[1]])}` : ""}` : "–";
export const diffShort = (difficulty: string) => (isMusicDifficulty(difficulty) ? DIFFICULTY_SHORT_LABELS[difficulty] : difficulty.slice(0, 2).toUpperCase());

export function clearChartFilters(ctx: ChartDataContext) {
  ctx.update({ band: "", types: [], diffs: [...DIFFICULTIES], search: "", frontier: false });
}

export function FilterSummary({ ctx, count }: { ctx: ChartDataContext; count?: number }) {
  const { state, tr, locale, bands } = ctx;
  const labels = [
    count === undefined ? null : tr("chartsCount", { n: count }),
    state.diffs.length < DIFFICULTIES.length ? state.diffs.map(diffShort).join(" / ") : null,
    state.band ? localizeDataText(bands.get(state.band)?.name, locale) || `#${state.band}` : null,
    ...state.types.map((type) => t(locale, `cards.attributes.${type}`)),
    state.frontier && state.view === "rank" && !ctx.snap?.active && (state.rankBy === "efficiency" || state.rankBy === "event") ? tr("frontier") : null,
  ].filter(Boolean);
  return labels.length ? <span className="mn-cd-count" role="status">{labels.join(" · ")}</span> : null;
}

export function ChartEmpty({ ctx, missing }: { ctx: ChartDataContext; missing?: "rank" | "axes" }) {
  const { tr } = ctx;
  return (
    <div className="mn-cd-empty" role="status">
      <b>{tr(missing === "axes" ? "noPlotData" : missing === "rank" ? "noRankingData" : "empty")}</b>
      {missing === "rank" ? (
        <button type="button" className="button button-flat" onClick={() => ctx.update({ rankBy: "level" })}>{tr("rankBy.level")}</button>
      ) : !missing && <button type="button" className="button button-flat" onClick={() => clearChartFilters(ctx)}>{tr("clear")}</button>}
    </div>
  );
}

const ICONS = {
  star: "m12 2 2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z",
  out: "M7 17 17 7M9 7h8v8",
  swap: "M4 8h14l-4-4M20 16H6l4 4",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4",
  image: "M4 5h16v14H4zM4 15l4-4 5 5 3-3 4 4M15 9h.01",
  play: "M8 5v14l11-7z",
} as const;

export function Icon({ name, className = "mn-cd-ic" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "star" ? 1.4 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Heading({ level = 2, title, children }: { level?: 2 | 3; title: ReactNode; children?: ReactNode }) {
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <div className="mn-cd-sec-head">
      <Tag>{title}</Tag>
      {children ? <div className="mn-cd-tail">{children}</div> : null}
    </div>
  );
}

export function Jacket({ ctx, row, size = "" }: { ctx: ChartDataContext; row: ChartRow; size?: "" | "sm" | "xl" }) {
  const url = ctx.jacketUrl(row);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className={`mn-cd-jk${size ? ` ${size}` : ""}`} style={{ ["--band" as string]: ctx.bandColor(row) }}>
      <span className="mn-cd-jk-fallback" aria-hidden="true">{ctx.title(row).slice(0, 1)}</span>
      {url && failed !== url ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(url)} /> : null}
    </span>
  );
}

export function LevelBadge({ ctx, row }: { ctx: ChartDataContext; row: ChartRow }) {
  return (
    <span className={`mn-cd-lv d-${row.difficulty}`} title={ctx.tr(`difficulties.${row.difficulty}`)}>
      <small>{diffShort(row.difficulty)}</small>{String(row.displayLevel)}
    </span>
  );
}

/** The link to the song's page on this site (credits, vocals, audio, jacket, chart previews). */
export function SongLink({ ctx, row, label }: { ctx: ChartDataContext; row: ChartRow; label?: string }) {
  return (
    <a
      className={label ? "mn-cd-moe-btn" : "mn-cd-moe"}
      href={ctx.songHref(row)}
      title={ctx.tr("songPageHint")}
      aria-label={label ? undefined : `${ctx.tr("songPage")} · ${ctx.title(row)}`}
      onClick={(event) => event.stopPropagation()}
    >
      {label ?? null}
      <Icon name="out" />
    </a>
  );
}

export function SongCell({ ctx, row }: { ctx: ChartDataContext; row: ChartRow }) {
  return (
    <div className="mn-cd-song">
      <Jacket ctx={ctx} row={row} />
      <div className="mn-cd-song-text">
        <div className="mn-cd-song-title">
          <button
            type="button"
            className="mn-cd-song-open"
            title={ctx.title(row)}
            aria-haspopup="dialog"
            aria-label={`${ctx.title(row)} · ${ctx.tr(`difficulties.${row.difficulty}`)} ${row.displayLevel}`}
            onClick={(event) => { event.stopPropagation(); ctx.openChart(row.scoreId); }}
          >
            {ctx.title(row)}
          </button>
          <SongLink ctx={ctx} row={row} />
        </div>
        <div className="mn-cd-song-band"><LevelBadge ctx={ctx} row={row} /><i className="mn-cd-dot" style={{ background: ctx.bandColor(row) }} /><span>{ctx.bandName(row)}</span></div>
      </div>
    </div>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

export function Seg<T extends string>({ options, value, onPick, variant = "seg", label }: {
  options: ReadonlyArray<SegOption<T>>;
  value: T;
  onPick: (value: T) => void;
  variant?: "seg" | "mini";
  label?: string;
}) {
  return (
    <div className={variant === "mini" ? "mn-cd-seg mini" : "mn-cd-seg"} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          title={option.title}
          onClick={() => onPick(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
