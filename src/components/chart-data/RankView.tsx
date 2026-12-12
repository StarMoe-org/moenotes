"use client";

import { useId, useMemo, type ReactNode } from "react";
import PrimaryTabs from "@/components/shared/PrimaryTabs";
import { matches, sortBy, type ChartRow } from "@/lib/chart-data/catalog";
import { EFF_RANKS, RANKS, SPEEDS, roomSize, type RankBy } from "@/lib/chart-data/query";
import { X_MAX, eventDominance, formatLength, lengthMs, orderRates, rank, rankThreshold, reachChance, requiredPower } from "@/lib/chart-data/ranking";
import { currentSnapRanking } from "@/lib/chart-data/snap-client";
import { currentSnapRank, snapRankFigures, snapRankStatusKey } from "@/lib/chart-data/snap-rank";
import SettingsPanel, { ChartControls, ScenarioPanel, ScenarioPicker } from "./SettingsPanel";
import { ChartEmpty, FilterSummary, Icon, LevelBadge, Seg, SongCell, fmt, fmtInt, type ChartDataContext } from "./shared";

type Col = "rank" | "song" | "level" | "time" | "bpm" | "notes" | "density" | "rate" | "perMinute" | "relative" | "dom"
  | "rankStatus" | "need" | "chance" | "perHour" | "goal" | "skip" | "score" | "delta";

interface Listed extends ChartRow {
  rankStatus?: string;
  needStatus?: string | undefined;
  rate?: number | null;
  perMinute?: number | null;
  need?: number | null;
  chance?: number | null;
  perHour?: number | null;
  goal?: number | null;
  dominatedBy?: number[];
  frontier?: boolean;
  score?: number | null;
  baselineScore?: number | null;
  delta?: number | null;
}

const snapActive = (ctx: ChartDataContext) => !!ctx.snap?.active && (ctx.state.rankBy === "efficiency" || ctx.state.rankBy === "event");

function useRanking(ctx: ChartDataContext) {
  const { state, pool, skills, lengthOf } = ctx;
  const { rankBy, speedBy, len, overhead, power, target } = state;
  const room = roomSize(state);
  const snap = snapActive(ctx) ? ctx.snap : null;
  const ranking = useMemo(() => {
    let list: Listed[] = pool;
    let hi: Col;
    let unsorted: Listed[] | null = null;
    const measured = snap ? currentSnapRanking(snap.profile, snap.source, snap.measurement, snap.analysis) : null;
    if (snap) {
      const power = snap.profile.power;
      list = pool.map((row) => {
        const result = measured?.rows.get(row.scoreId);
        const duration = lengthOf(row);
        const time = duration === null ? null : duration + overhead * 1000;
        if (rankBy === "event") {
          const rank = currentSnapRank(result, rankThreshold(row, target, 0), power, measured);
          const figures = rank.status === "complete" ? snapRankFigures(rank.result, time) : null;
          const baselineScore = rank.status === "complete" && rank.baseline ? rank.baseline.scoreSum / rank.baseline.orderCount : null;
          return { ...row, ...figures, score: figures?.score ?? null, baselineScore,
            delta: figures && baselineScore !== null ? figures.score - baselineScore : null,
            perHour: time !== null && time > 0 ? 3600000 / time : null,
            rankStatus: snapRankStatusKey(rank),
            needStatus: rank.status === "complete" ? rank.result.need.status === "exact" ? undefined
              : rank.result.need.status === "outsideDomain" ? "snap.rank.outsideDomain" : "snap.rank.unproven" : snapRankStatusKey(rank) };
        }
        const ratio = typeof result?.score === "number" && Number.isFinite(power) && power > 0 ? result.score / power : null;
        return { ...row, score: result?.score ?? null, baselineScore: result?.baselineScore ?? null, delta: result?.delta ?? null,
          rate: ratio, perMinute: ratio !== null && time !== null && time > 0 ? ratio * 60000 / time : null,
          perHour: time !== null && time > 0 ? 3600000 / time : null };
      });
      if (rankBy === "efficiency") {
        list = sortBy(list, (row) => row.perMinute);
        hi = "perMinute";
      } else {
        list = [...list].sort((a, b) => (b.goal ?? -Infinity) - (a.goal ?? -Infinity)
          || (a.need ?? Infinity) - (b.need ?? Infinity) || a.scoreId - b.scoreId);
        hi = "goal";
      }
    } else if (rankBy === "efficiency") {
      unsorted = list.filter((r) => r.weights);
      list = rank(unsorted as Array<ChartRow & { base: number; weights: number[] }>, { skills, source: len, overheadMs: overhead * 1000 });
      hi = "perMinute";
    } else if (rankBy === "event") {
      unsorted = list.filter((r) => r.weights && rankThreshold(r, target, room) !== null);
      const dom = eventDominance(unsorted, len, X_MAX, room);
      list = unsorted.map((r, i) => {
        const L = lengthMs(r, len);
        const perHour = L ? 3600000 / (L + overhead * 1000) : null;
        const chance = power ? reachChance(r, skills, power, target, 1, room) : null;
        return {
          ...r, need: requiredPower(r, skills, target, 1, room), chance, perHour,
          goal: chance === null || perHour === null ? null : chance * perHour, dominatedBy: dom[i] ?? [], frontier: (dom[i] ?? []).length === 0,
        };
      });
      list = power ? sortBy(list, (r) => (r.goal === null || r.goal === undefined ? null : r.goal - (r.need ?? 0) * 1e-12)) : sortBy(list, (r) => r.need, true);
      hi = power ? "goal" : "need";
    } else if (rankBy === "skip") {
      list = sortBy(list.filter((r) => r.skip !== null), (r) => r.skip);
      hi = "skip";
    } else if (rankBy === "speed") {
      list = sortBy(list, (r) => r[speedBy]);
      hi = speedBy === "density" ? "density" : "bpm";
    } else if (rankBy === "level") {
      list = sortBy(list, (r) => r.displayLevel * 1e5 + (r.notes || 0));
      hi = "level";
    } else if (rankBy === "notes") {
      list = sortBy(list, (r) => r.notes);
      hi = "notes";
    } else {
      list = sortBy(list, lengthOf, rankBy === "short");
      hi = "time";
    }
    const top = hi === "perMinute" ? list[0]?.perMinute ?? null : null;
    const ordered: Col[] = ["rank", "song", hi, "level"];
    if (rankBy === "event") {
      ordered.push("need");
      if (snap || power) ordered.push("chance");
      ordered.push("time", "perHour", snap ? "rankStatus" : "dom");
    } else {
      if (rankBy === "efficiency") {
        ordered.push("rate", "relative");
        if (!snap) ordered.push("dom");
      }
      ordered.push("time", "bpm", "notes", "density");
    }
    return { list, hi, cols: [...new Set(ordered)], unsorted, top, measurement: measured };
  }, [pool, skills, lengthOf, rankBy, speedBy, len, overhead, power, target, room, snap]);
  const matchesSearch = ranking.list.filter((row) => matches(row, state.search));
  const list = state.frontier && ranking.unsorted ? matchesSearch.filter((row) => row.frontier) : matchesSearch;
  const missingScores = !matchesSearch.length && pool.some((row) => matches(row, state.search));
  return { ...ranking, list, missingScores };
}

export default function RankView({ ctx, formation }: { ctx: ChartDataContext; formation?: ReactNode }) {
  const { tr, state, update, hasStats } = ctx;
  const id = useId();
  const tabId = (key: RankBy) => `${id}-${key}`;
  const active = snapActive(ctx);
  const scoring = state.rankBy === "efficiency" || state.rankBy === "event";
  const ranking = useRanking(ctx);
  const { measurement } = ranking;
  const tabs = RANKS.filter((k) => hasStats || (!!ctx.snap?.active && (k === "efficiency" || k === "event")) || !EFF_RANKS.has(k)).map((k) => ({ value: k, label: tr(`rankBy.${k}`) }));
  return (
    <>
      <PrimaryTabs
        className="mn-cd-tabs"
        tabs={tabs}
        value={state.rankBy}
        onChange={(rankBy) => update({ rankBy })}
        label={tr("views.rank")}
        tabId={tabId}
        panelId={id}
      />
      <div id={id} role="tabpanel" aria-labelledby={tabId(state.rankBy)}>
        <ChartControls
          ctx={ctx}
          leading={<>
            <FilterSummary ctx={ctx} count={ranking.list.length} />
            {scoring && <ScenarioPicker ctx={ctx} />}
            {state.rankBy === "event" && <span className="mn-cd-count">{state.target} · {tr("power")} {fmtInt(state.power)}</span>}
            {state.rankBy === "speed" && (
              <Seg label={tr("rankBy.speed")} value={state.speedBy} onPick={(speedBy) => update({ speedBy })} options={SPEEDS.map((k) => ({ value: k, label: tr(`speedBy.${k}`) }))} />
            )}
          </>}
          formation={scoring || !hasStats || ctx.snap?.active ? formation : null}
        >
          {scoring && <>
            <ScenarioPanel ctx={ctx} showMode={false} rooms={state.rankBy === "event" && !active} />
            <SettingsPanel ctx={ctx} event={state.rankBy === "event"} />
            {active && <p className="mn-cd-hint">{tr(state.rankBy === "event" ? "snap.eventMeasurementHint" : "snap.normalizedMeasurementHint", { power: fmtInt(ctx.snap!.profile.power) })}</p>}
            {active && <p className="mn-cd-hint">{tr("snap.frontierUnavailable")}</p>}
          </>}
        </ChartControls>
        {!hasStats && !active && <p className="mn-cd-hint warn">{tr("noStats")}</p>}
        {active && ctx.pool.length > 0 && (
          <p className="mn-cd-snap-state" role={measurement?.error ? "alert" : "status"}>
            {measurement?.error?.code === "invalid-selection" ? tr("snap.invalidSelection")
              : !ctx.snap?.source ? tr("snap.loadUnavailable")
              : measurement?.status === "complete" ? state.rankBy === "event"
                ? tr("snap.rank.summary", { ready: [...measurement.rows.values()].filter(row => row.rank?.status === "complete").length, total: measurement.total })
                : tr("snap.ready", { n: measurement.done })
              : measurement?.status === "needs-context" ? tr("snap.needsContext")
              : measurement?.status === "unsupported" ? tr("snap.unsupportedScenario")
              : measurement?.status === "error" ? tr("snap.calculationError")
              : tr("snap.calculating", { done: measurement?.done ?? 0, total: measurement?.total ?? ctx.pool.length })}
            {measurement?.orderProgress ? ` · ${tr("snap.rank.orders", { done: measurement.orderProgress.completed, total: measurement.orderProgress.total })}` : null}
          </p>
        )}
        {ranking.list.length ? <RankTable key={state.rankBy} ctx={ctx} ranking={ranking} />
          : ranking.missingScores ? <ChartEmpty ctx={ctx} missing="rank" /> : <ChartEmpty ctx={ctx} />}
      </div>
    </>
  );
}

function RankTable({ ctx, ranking }: { ctx: ChartDataContext; ranking: ReturnType<typeof useRanking> }) {
  const { tr, state } = ctx;
  const { list, hi, cols, unsorted, top } = ranking;
  const barValue = (r: Listed): number | null | undefined => (hi === "time" ? ctx.lengthOf(r) : hi === "level" ? r.displayLevel : hi === "bpm" ? r[state.speedBy]
    : hi ? (r[hi as keyof Listed] as number | null | undefined) : null);
  const barMax = Math.max(...list.map(barValue).filter((v): v is number => Number.isFinite(v)), 0);
  const bar = (v: number | null | undefined, text: ReactNode) => (
    <span className="mn-cd-bar" style={{ ["--w" as string]: `${barMax && typeof v === "number" ? Math.max(0, Math.min(100, (100 * v) / barMax)) : 0}%` }}>{text}</span>
  );
  const head = (k: Col) => k === "rankStatus" ? tr("snap.rank.status") : k === "score" || k === "delta" ? tr(`snap.${k}`)
    : k === "bpm" && state.rankBy === "speed" && state.speedBy === "bpmMax" ? tr("speedBy.bpmMax") : tr(`col.${k}`);
  const names = (r: Listed) => (r.dominatedBy ?? []).map((j) => unsorted?.[j]).filter((x): x is Listed => !!x)
    .map((x) => `${ctx.title(x)} ${tr(`difficulties.${x.difficulty}`)}`).join(tr("listSeparator"));

  const cell = (k: Col, r: Listed, i: number): ReactNode => {
    switch (k) {
      case "rank": return <span className={`mn-cd-no${i < 3 ? " top" : ""}`}>{String(i + 1)}</span>;
      case "song": return <SongCell ctx={ctx} row={r} />;
      case "level": return hi === "level" ? bar(r.displayLevel, <LevelBadge ctx={ctx} row={r} />) : <LevelBadge ctx={ctx} row={r} />;
      case "time": { const L = ctx.lengthOf(r); return hi === "time" ? bar(L, formatLength(L)) : formatLength(L); }
      case "bpm": {
        const main = state.rankBy === "speed" && state.speedBy === "bpmMax" ? r.bpmMax : r.bpm;
        const text = <>{String(main ?? "–")}{r.bpmMin !== r.bpmMax ? <small title={tr("detail.bpmChanges", { n: r.bpmChanges - 1 })}>{` ${r.bpmMin}–${r.bpmMax}`}</small> : null}</>;
        return hi === "bpm" ? bar(main, text) : text;
      }
      case "notes": return hi === "notes" ? bar(r.notes, fmtInt(r.notes)) : fmtInt(r.notes);
      case "score": return <span title={typeof r.baselineScore === "number" ? `${tr("snap.baseline")}: ${fmtInt(r.baselineScore)}` : undefined}>{fmtInt(r.score)}</span>;
      case "delta": return typeof r.delta === "number" ? <span title={`${tr("snap.baseline")}: ${fmtInt(r.baselineScore)}`}>{r.delta > 0 ? "+" : ""}{fmtInt(r.delta)}</span> : "–";
      case "density": return hi === "density" ? bar(r.density, fmt(r.density)) : fmt(r.density);
      case "rate": {
        if (snapActive(ctx) || !r.weights || ctx.skills.every((value) => value === ctx.skills[0])) return fmt(r.rate, 3);
        const values = orderRates(r as ChartRow & { base: number }, ctx.skills);
        const low = fmt(values[0], 3), high = fmt(values.at(-1), 3);
        return <>{fmt(r.rate, 3)}{low !== high && <small className="mn-cd-spread" title={tr("tipSpread")}>{`${low}–${high}`}</small>}</>;
      }
      case "rankStatus": return r.rankStatus ? tr(r.rankStatus) : "–";
      case "need": if (r.needStatus) return tr(r.needStatus); return hi === "need" ? bar(r.need, fmtInt(r.need)) : fmtInt(r.need);
      case "chance": return r.chance === null || r.chance === undefined ? r.rankStatus ? tr(r.rankStatus) : "–"
        : <span className={`mn-cd-chance c${Math.round((r.chance || 0) * 4)}`}>{`${(100 * r.chance).toFixed(r.chance > 0 && r.chance < 0.01 ? 1 : 0)}%`}</span>;
      case "perHour": return fmt(r.perHour, 1);
      case "goal": return r.goal == null && r.rankStatus ? tr(r.rankStatus) : bar(r.goal, fmt(r.goal, 2));
      case "perMinute": return bar(r.perMinute, fmt(r.perMinute, 3));
      case "relative": return top && typeof r.perMinute === "number" ? `${((100 * r.perMinute) / top).toFixed(1)}%` : "";
      case "dom": return snapActive(ctx) ? "–" : r.frontier
        ? <span className="mn-cd-front"><Icon name="star" />{tr("onFrontier")}</span>
        : <span className="mn-cd-beaten" title={tr(state.rankBy === "event" ? "tipDomEvent" : "tipDom", { charts: names(r) })}>{tr("dominatedBy", { n: (r.dominatedBy ?? []).length })}</span>;
      case "skip": return bar(r.skip, fmt(r.skip, 3));
    }
  };
  const tdClass = (k: Col) => ["num", "level", "time", "bpm", "notes", "density", "rate", "need", "chance", "perHour", "goal", "perMinute", "relative", "skip", "score", "delta"].includes(k)
    ? `num${k === "relative" ? " dim" : ""}` : k === "song" ? "song-td" : k === "rank" ? "rank" : "";

  return (
    <div className="mn-cd-table-box">
      <div className="mn-cd-table-scroll" tabIndex={0} role="region" aria-label={tr(`rankBy.${state.rankBy}`)}>
        <table className="mn-cd-rank-table" data-rank-by={state.rankBy}>
          <thead>
            <tr>{cols.map((k) => <th key={k} scope="col" className={`c-${k}${k === hi ? " hi" : ""}`}>{head(k)}</th>)}</tr>
          </thead>
          <tbody>
            {list.map((r, i) => (
              <tr
                key={r.scoreId}
                data-score-id={r.scoreId}
                title={snapActive(ctx) && typeof r.score === "number" ? tr("snap.measurementRow", {
                  score: fmtInt(r.score), baseline: fmtInt(r.baselineScore), delta: `${typeof r.delta === "number" && r.delta > 0 ? "+" : ""}${fmtInt(r.delta)}`,
                }) : undefined}
                className={r.frontier && unsorted ? "on-front" : undefined}
                onClick={() => ctx.openChart(r.scoreId)}
              >
                {cols.map((k) => <td key={k} className={`${tdClass(k)} c-${k}${k === hi ? " hi" : ""}`}>{cell(k, r, i)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
