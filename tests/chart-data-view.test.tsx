import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ChartsView from "../src/components/chart-data/ChartsView";
import RankView from "../src/components/chart-data/RankView";
import { clearChartFilters, type ChartDataContext } from "../src/components/chart-data/shared";
import { t } from "../src/i18n";
import { chartRows } from "../src/lib/chart-data/catalog";
import { inPool, parseChartDataQuery, serializeChartDataQuery } from "../src/lib/chart-data/query";
import type { MusicData } from "../src/lib/chart-data/types";

function context(query: string): ChartDataContext {
  const support = { battle: true, free: true, ranks: true, just: true };
  const state = parseChartDataQuery(query, { hasStats: true, support });
  const data: MusicData = {
    songs: [
      { id: 1, title: { en: "First" }, bandName: { en: "Band A" }, bandIds: [1], musicType: 1, charts: [
        { scoreId: 10, difficulty: "expert", level: 28, musicLengthMs: 100000, notes: { judged: 580 } },
        { scoreId: 11, difficulty: "hard", level: 22, musicLengthMs: 100000, notes: { judged: 300 } },
      ] },
      { id: 2, title: { en: "Second" }, bandName: { en: "Band B" }, bandIds: [2], musicType: 2, charts: [
        { scoreId: 20, difficulty: "expert", level: 24, musicLengthMs: 130000, notes: { judged: 700 } },
      ] },
    ],
  };
  const rows = chartRows(data).map(row => ({ ...row, base: 1, weights: [1, 1, 1, 1, 1] }));
  return {
    locale: "en-US", tr: (key, values) => t("en-US", `chartData.${key}`, values),
    data, rows, pool: rows.filter(row => inPool(row, state)), byScore: new Map(rows.map(row => [row.scoreId, row])), bands: new Map(),
    state, support, hasStats: true, update: patch => Object.assign(state, patch), skills: state.skills.map(value => value / 100),
    title: row => row.title?.en ?? "", bandName: row => row.bandName?.en ?? "", bandColor: () => "", jacketUrl: () => null,
    songHref: row => `#song-${row.musicId}`, previewHref: () => "#", lengthOf: row => row.chartMs,
    eff: () => ({ rate: null, perMinute: null }), openChart: () => {},
  };
}

test("rankings put the chosen measure next to the song and keep both detail actions", () => {
  for (const [rankBy, primary] of [["efficiency", "perMinute"], ["notes", "notes"], ["short", "time"], ["level", "level"]]) {
    const ctx = context(`?r=${rankBy}`);
    const html = renderToStaticMarkup(<RankView ctx={ctx} />);
    const headers = [...html.matchAll(/<th [^>]*class="c-(\w+)/g)].map(match => match[1]);
    expect(headers.slice(0, 3)).toEqual(["rank", "song", primary]);
    expect(new Set(headers).size).toBe(headers.length);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('href="#song-1"');
    expect(html).toContain('role="tabpanel"');
    if (rankBy === "notes") expect(html.indexOf('data-score-id="20"')).toBeLessThan(html.indexOf('data-score-id="10"'));
  }
});

test("skill order ranges are shown only when their formatted endpoints differ", () => {
  const ctx = context("?x=100,100,100,100,120");
  const row = ctx.pool[0]!;
  row.weights = [1, 1, 1, 1, 1.0001];
  expect(renderToStaticMarkup(<RankView ctx={ctx} />)).not.toContain("mn-cd-spread");
  row.weights = [1, 1, 1, 1, 1.1];
  expect(renderToStaticMarkup(<RankView ctx={ctx} />)).toContain("6.300–6.320");
});

test("calculation and formation panels start closed and Free Live omits Gekisou settings", () => {
  const ctx = context("?gk=free&r=event&tr=S&p=333000");
  const html = renderToStaticMarkup(<RankView ctx={ctx} formation={<div data-formation="mounted" />} />);
  expect(html).toContain(ctx.tr("calculationSettings"));
  expect(html).toContain(renderToStaticMarkup(<>{ctx.tr("snap.title")}</>));
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
  expect(html).not.toContain("data-formation");
  expect(html).toContain('value="333000"');
  expect(html).not.toContain(ctx.tr("scenario.room"));
  expect(html).not.toContain(ctx.tr("scenario.just"));
  expect(html).not.toContain(ctx.tr("scenario.ranks"));
});

test("clearing filters restores every difficulty without changing calculation or view settings", () => {
  const ctx = context("?v=charts&band=1&type=1&q=first&d=hard&frontier&r=event&gk=free&oh=45&tr=S&ax=displayLevel&ay=notes");
  clearChartFilters(ctx);
  const restored = parseChartDataQuery(serializeChartDataQuery(ctx.state, ctx), ctx);
  expect(restored).toMatchObject({ view: "charts", rankBy: "event", mode: "free", overhead: 45, target: "S", ay: "notes", search: "", band: "", types: [], frontier: false });
  expect(ctx.rows.every(row => inPool(row, restored))).toBe(true);
});

test("the scatter plot and band counts share filters and multiple difficulties count a song once", () => {
  const ctx = context("?v=charts&d=hard,expert&band=1&ay=notes");
  const html = renderToStaticMarkup(<ChartsView ctx={ctx} />);
  expect(html).toContain(ctx.tr("plotted", { n: 2 }));
  expect(html).toContain("Band A");
  expect(html).not.toContain("Band B");
  expect(html).toContain("<b>1</b>");
});

test("search misses offer a reset in either view and missing metrics get a distinct message", () => {
  const ctx = context("?q=missing");
  for (const View of [RankView, ChartsView]) {
    const html = renderToStaticMarkup(<View ctx={ctx} />);
    expect(html).toContain(ctx.tr("empty"));
    expect(html).toContain(ctx.tr("clear"));
  }
  const hidden = context("?q=second&frontier");
  expect(renderToStaticMarkup(<RankView ctx={hidden} />)).toContain(hidden.tr("clear"));
  const missing = context("?r=skip&ay=rate");
  expect(renderToStaticMarkup(<RankView ctx={missing} />)).toContain(missing.tr("noRankingData"));
  expect(renderToStaticMarkup(<ChartsView ctx={missing} />)).toContain(missing.tr("noPlotData"));
});
