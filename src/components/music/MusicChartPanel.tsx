"use client";

import { useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { Icon } from "@/components/shared/icons";
import LevelSwitch from "@/components/shared/LevelSwitch";
import RewardChip from "@/components/shared/RewardChip";
import { getMusicRankingHref } from "@/lib/game-api/links";
import { getChartPreviewHref } from "@/lib/music/chart-preview";
import { getLivePlayHref } from "@/lib/music/live-player";
import type { MusicViewModel, SongDifficultyModel } from "@/lib/music/data";
import { MUSIC_DIFFICULTIES, type MusicDifficulty } from "@/lib/music/difficulty";
import type { GekisoTimingSegment, PerfectTimingEntry } from "@/lib/music/gekiso-timing";
import type { MusicComboTiersModel, MusicExpRewardsModel } from "@/lib/music/live-rewards";
import {
  GEKISOU_MISSION_KEYS,
  METRICS_OVERHEAD_MS,
  formatBpm,
  formatDuration,
  formatNumber,
  formatPercent,
  isGekisouMission,
  lookupMetrics,
  type ChartMetricsIndex,
} from "@/lib/music/metrics";
import type { ChartMetricsStatus } from "@/lib/music/use-chart-metrics";
import { useGekisoTiming } from "@/lib/music/use-gekiso-timing";

interface ChartPanelProps {
  locale: AppLocale;
  song: MusicViewModel;
  metrics: ChartMetricsIndex;
  status: ChartMetricsStatus;
  comboTiers: readonly MusicComboTiersModel[];
  perfectTimings?: readonly PerfectTimingEntry[];
  justJudgementTypes?: readonly number[];
}

const sectionHeader = "border-b border-divider px-3 py-2";
const subHeading = "text-caption text-muted";
const linkButton = "button button-outline button-small";

const EMPTY_PERFECT_TIMINGS: readonly PerfectTimingEntry[] = [];

export default function MusicChartPanel({ locale, song, metrics, status, comboTiers, perfectTimings = EMPTY_PERFECT_TIMINGS, justJudgementTypes }: ChartPanelProps) {
  const available = MUSIC_DIFFICULTIES.filter((difficulty) => song.difficulties.some((entry) => entry.difficulty === difficulty));
  const [picked, setPicked] = useState<MusicDifficulty>(available.includes("expert") ? "expert" : available.at(-1) ?? "expert");
  const difficulty = available.includes(picked) ? picked : available.at(-1);
  const activeChart = difficulty ? song.difficulties.find((entry) => entry.difficulty === difficulty) ?? null : null;
  const figures = difficulty && activeChart ? lookupMetrics(metrics, song.id, difficulty, activeChart.scoreId) : undefined;
  const missions = (song.gekisouMissions?.length ? song.gekisouMissions : figures?.missions ?? []).filter(isGekisouMission);
  const gekisoSegments = useGekisoTiming(activeChart?.chartKey, perfectTimings, missions.length > 0, justJudgementTypes);
  if (!difficulty || !activeChart) return null;
  const chart = activeChart;
  const loading = status === "loading";
  const value = (text: string) => (loading ? "…" : text);
  const tiers = comboTiers.find((entry) => entry.difficulty === difficulty)?.tiers ?? [];
  const difficultyLabel = (entry: MusicDifficulty) => t(locale, `music.difficultyLevels.${entry}`);
  const optionIndex = (entry: MusicDifficulty) => MUSIC_DIFFICULTIES.indexOf(entry);
  const hasAnyComboTiming = missions.some((mission, idx) => {
    if (mission !== 1) return false;
    const seg = gekisoSegments?.[idx];
    return Boolean(seg?.opening || seg?.ending);
  });

  const cells: Array<[string, ReactNode]> = [
    [t(locale, "music.chart.level"), chart.displayLevel],
    [t(locale, "music.chart.duration"), value(formatDuration(figures?.durationMs))],
    [t(locale, "music.chart.bpm"), value(formatBpm(figures))],
    [t(locale, "music.chart.notes"), formatNumber(figures?.notes ?? chart.notesCount, locale)],
    [t(locale, "music.chart.nps"), value(formatNumber(figures?.nps, locale, 2))],
    [t(locale, "music.chart.skillCoverage"), value(formatPercent(figures?.skillCoverage, locale))],
    [t(locale, "music.chart.rate"), value(formatNumber(figures?.rate, locale, 2))],
    [t(locale, "music.chart.perMinute"), value(formatNumber(figures?.perMinute, locale, 2))],
  ];

  return (
    <div className="paper overflow-hidden">
      <div className={sectionHeader}>
        <h2 className="text-subtitle">{t(locale, "music.chart.title")}</h2>
      </div>
      <div className="space-y-3 p-3">
        <LevelSwitch
          label={t(locale, "music.chart.difficulty")}
          value={optionIndex(difficulty)}
          options={available.map(optionIndex)}
          formatOption={(option) => difficultyLabel(MUSIC_DIFFICULTIES[option]!)}
          onChange={(option) => setPicked(MUSIC_DIFFICULTIES[option] ?? difficulty)}
        />

        <div className="border-b border-divider pb-2">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 tabular-nums sm:grid-cols-4">
            {cells.map(([label, content]) => (
              <div key={label} className="min-w-0">
                <dt className="text-caption text-muted [overflow-wrap:anywhere]">{label}</dt>
                <dd className="text-subtitle text-ink [overflow-wrap:anywhere]">{content}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-caption leading-5 text-muted">
            {status === "error" ? t(locale, "music.chart.unavailable") : t(locale, "music.chart.efficiencyHint", { overhead: METRICS_OVERHEAD_MS / 1000 })}
          </p>
        </div>

        {missions.length > 0 && (
          <section>
            <h3 className={subHeading}>{t(locale, "music.gekisou.title")}</h3>
            <ol className="mt-1 grid divide-y divide-divider sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {missions.map((mission, index) => {
                const seg = gekisoSegments?.[index];
                const comboSeg = mission === 1 ? seg : undefined;
                return (
                  <li key={index} className="min-w-0 px-1 py-1.5 text-center [overflow-wrap:anywhere]">
                    <span className="block text-caption text-muted">{t(locale, "music.gekisou.range", { index: index + 1 })}</span>
                    <span className="mt-0.5 block text-label text-primary">{t(locale, `music.gekisou.missions.${GEKISOU_MISSION_KEYS[mission]}`)}</span>
                    {seg && seg.notes !== undefined && seg.maxJust !== undefined && (
                      <div className="mt-1 flex flex-wrap items-center justify-center gap-1 text-caption tabular-nums">
                        <span className="text-muted">
                          {t(locale, "music.gekisou.sectionNotes", { count: seg.notes.toLocaleString(locale) })}
                        </span>
                        <span className={mission === 3 ? "text-primary" : "text-muted"}>
                          {t(locale, "music.gekisou.maxJust", { count: seg.maxJust.toLocaleString(locale) })}
                        </span>
                      </div>
                    )}
                    {comboSeg && (comboSeg.opening || comboSeg.ending) && (
                      <GekisoTimingBadges locale={locale} segment={comboSeg} />
                    )}
                  </li>
                );
              })}
            </ol>
            {hasAnyComboTiming && (
              <p className="mt-2 text-caption leading-5 text-muted">
                {t(locale, "music.gekisou.timingHint")}
              </p>
            )}
          </section>
        )}

        {tiers.length > 0 && (
          <section>
            <h3 className={subHeading}>{t(locale, "music.comboTiers.title")}</h3>
            <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
              {tiers.map((tier) => (
                <li key={tier.percent} className="flex items-center justify-between gap-2 border-b border-divider py-2">
                  <span className="shrink-0">
                    <span className="block text-label text-primary">
                      {tier.percent === 100 ? t(locale, "music.comboTiers.fullCombo") : t(locale, "music.comboTiers.tier", { percent: tier.percent })}
                    </span>
                    <span className="block font-mono text-caption text-muted">
                      {t(locale, "music.comboTiers.combo", { count: comboNeeded(chart, tier.percent).toLocaleString(locale) })}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-wrap justify-end gap-2">
                    {tier.rewards.map((reward, index) => <RewardChip key={index} reward={reward} locale={locale} variant="icon" />)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-wrap gap-2">
          <a href={getChartPreviewHref(locale, { musicId: song.id, difficulty })} className={linkButton}>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg>
            {t(locale, "music.chart.openPreview", { difficulty: difficultyLabel(difficulty) })}
          </a>
          <a href={getLivePlayHref(locale, { musicId: song.id, difficulty })} className={linkButton}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4h6l5 16H4z" /><path d="M6 15h12" /></svg>
            {t(locale, "music.playLabel", { difficulty: difficultyLabel(difficulty) })}
          </a>
          <a href={getMusicRankingHref(locale, song.id)} className={linkButton}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" /></svg>
            {t(locale, "music.ranking.title")}
          </a>
        </div>
      </div>
    </div>
  );
}

export function GekisoTimingBadges({ locale, segment }: { locale: AppLocale; segment: GekisoTimingSegment }) {
  const edges = (["opening", "ending"] as const).flatMap((edge) => {
    const item = segment[edge];
    if (!item) return [];
    const msValue = edge === "opening" ? segment.opening!.lateMs : segment.ending!.earlyMs;
    const msText = msValue.toLocaleString(locale, { maximumFractionDigits: 2 });
    const countText = item.notes.toLocaleString(locale);
    const label = t(locale, edge === "opening" ? "music.gekisou.timingOpening" : "music.gekisou.timingEnding");
    const notesLabel = t(locale, "music.gekisou.timingNotes", { count: countText });
    const summary = `${label} · ${notesLabel} · ${msText} ms`;
    return [{ edge, label, countText, msText, summary }];
  });
  if (edges.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1">
      {edges.map(({ edge, label, countText, msText, summary }) => (
        <span
          key={edge}
          title={summary}
          className="inline-flex items-center gap-1 bg-primary-light px-1 py-0.5 text-caption tabular-nums text-primary-text"
        >
          <Icon name={edge === "opening" ? "arrowForward" : "arrowBack"} className="h-3 w-3 shrink-0" />
          <span aria-hidden="true">{label}</span>
          <span aria-hidden="true">×{countText}</span>
          <span aria-hidden="true">{msText}ms</span>
          <span className="sr-only">{summary}</span>
        </span>
      ))}
    </div>
  );
}

function comboNeeded(chart: SongDifficultyModel, percent: number): number {
  return Math.ceil((chart.notesCount * percent) / 100);
}

export function MusicExpRewards({ locale, rewards }: { locale: AppLocale; rewards: MusicExpRewardsModel }) {
  if (!rewards.ranks.length || !rewards.fields.length) return null;
  return (
    <div className="paper overflow-hidden">
      <div className={sectionHeader}>
        <h2 className="text-subtitle">{t(locale, "music.expRewards.title")}</h2>
      </div>
      <div className="pb-2">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-divider text-sm">
            <thead className="bg-subtle text-left text-caption text-muted">
              <tr>
                <th scope="col" className="px-3 py-2">{t(locale, "music.live.rank")}</th>
                {rewards.fields.map((field) => <th key={field} scope="col" className="whitespace-nowrap px-3 py-2 text-right">{t(locale, `music.expRewards.fields.${field}`)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-divider tabular-nums">
              {rewards.ranks.map((rank) => (
                <tr key={rank.liveScoreRank}>
                  <th scope="row" className="px-3 py-2 text-left font-medium text-primary">{rank.rank}</th>
                  {rewards.fields.map((field) => (
                    <td key={field} className="px-3 py-2 text-right font-mono font-medium text-ink">{rank.values[field].toLocaleString(locale)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 px-3 text-caption text-muted">{t(locale, "music.expRewards.hint")}</p>
      </div>
    </div>
  );
}
