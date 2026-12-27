"use client";

import Collapse from "@mui/material/Collapse";
import { memo, useCallback, useEffect, useId, useMemo, useState } from "react";
import { AttributeFilter, FilterButton, FilterSection } from "@/components/shared/BaseFilters";
import { Icon as ViewIcon } from "@/components/shared/icons";
import CollectionToolbar from "@/components/shared/CollectionToolbar";
import SiriusLoader from "@/components/shared/SiriusLoader";
import type { AppLocale } from "@/config/locales";
import { assetConfig, musicDataSiteFor } from "@/config/assets";
import { GAME_SERVERS } from "@/config/servers";
import { serverAssetUrl } from "@/lib/assets/release";
import { useContentServer } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { localizePath } from "@/i18n/routing";
import Modal from "@/components/shared/Modal";
import { replaceUrl } from "@/lib/browser/history";
import { chartRows } from "@/lib/chart-data/catalog";
import { fetchMusicFactsView } from "@/lib/chart-data/client";
import { DIFFICULTIES, perMinute, scoreRate } from "@/lib/chart-data/ranking";
import { inPool, parseChartDataQuery, playScenario, serializeChartDataQuery, VIEWS, type ChartDataState, type QueryContext, type View } from "@/lib/chart-data/query";
import { scenarioSupport } from "@/lib/chart-data/scenario";
import { useForceJapaneseTitles } from "@/lib/music/title-preference";
import { localizeDataSongTitle, localizeDataText } from "@/lib/chart-data/text";
import type { MusicData } from "@/lib/chart-data/types";
import { chartSnapProfile, snapDisplayedMeasurement, snapMeasurementPlan } from "@/lib/chart-data/snap-profile";
import { createSnapLegalityContext } from "@/lib/chart-data/snap-legality";
import { emptySnapRanking, isCurrentSnapCatalogue, type SnapRankingCatalogue, type SnapRankingSource, type SnapRankingState } from "@/lib/chart-data/snap-client";
import { getChartPreviewHref } from "@/lib/music/chart-preview";
import { getMusicJacketUrl } from "@/lib/music/data";
import { isMusicDifficulty } from "@/lib/music/difficulty";
import { MUSIC_TYPES } from "@/lib/music/filter";
import { getRoutePathById } from "@/lib/route/registry";
import ChartDetail from "./ChartDetail";
import ChartsView from "./ChartsView";
import GuideView from "./GuideView";
import RankView from "./RankView";
import SnapRankingController from "./SnapRankingController";
import SnapRankingPanel from "./SnapRankingPanel";
import { Icon, clearChartFilters, diffShort, type ChartDataContext } from "./shared";

interface Props {
  locale: AppLocale;
  guide: ChartDataGuide;
}

type Load = { status: "loading" | "error" } | { status: "ready"; data: MusicData };
// The covered view refreshes when the modal closes; detail edits need only repaint the detail.
const detailOpen = (ctx: ChartDataContext) => ctx.state.chart !== null && ctx.byScore.has(ctx.state.chart);
const BackgroundRankView = memo(RankView, (_, next) => detailOpen(next.ctx));
const BackgroundChartsView = memo(ChartsView, (_, next) => detailOpen(next.ctx));

export default function ChartDataTool({ locale, guide }: Props) {
  const server = useContentServer(locale, GAME_SERVERS);
  const musicSite = musicDataSiteFor(server, locale);
  return <ChartDataView key={musicSite} locale={locale} guide={guide} musicSite={musicSite} server={server} />;
}

function ChartDataView({ locale, guide, musicSite, server }: Props & { musicSite: string; server: typeof GAME_SERVERS[number] }) {
  const tr = useCallback((key: string, values?: Record<string, string | number>) => t(locale, `chartData.${key}`, values), [locale]);
  const forceJapaneseTitles = useForceJapaneseTitles();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>("rank");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterId = useId();
  const [restored, setRestored] = useState(false);
  const [state, setState] = useState<ChartDataState | null>(null);
  const [snapRequested, setSnapRequested] = useState(false);
  const [snapCatalogue, setSnapCatalogue] = useState<SnapRankingCatalogue | null>(null);
  const [snapCatalogueError, setSnapCatalogueError] = useState(false);
  const [snapAttempt, setSnapAttempt] = useState(0);
  const [snapMeasurement, setSnapMeasurement] = useState<SnapRankingState>(emptySnapRanking);

  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("v");
    if ((VIEWS as readonly string[]).includes(v ?? "")) setView(v as View);
    setRestored(true);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    fetchMusicFactsView(controller.signal, musicSite)
      .then((data) => setLoad(data.songs?.some((song) => song.charts?.length) ? { status: "ready", data } : { status: "error" }))
      .catch(() => { if (!controller.signal.aborted) setLoad({ status: "error" }); });
    return () => controller.abort();
  }, [attempt, musicSite]);

  const data = load.status === "ready" ? load.data : null;
  const currentSnapCatalogue = useMemo(() => isCurrentSnapCatalogue(snapCatalogue, data) ? snapCatalogue : null, [snapCatalogue, data]);
  // A new data object for the same verified snapshot keeps its already loaded card choices.
  useEffect(() => { setSnapCatalogue(previous => isCurrentSnapCatalogue(previous, data) ? previous : null); setSnapCatalogueError(false); }, [data]);
  const support = useMemo(() => scenarioSupport(data), [data]);
  const hasStats = support.battle || support.free;
  const queryContext = useMemo<QueryContext>(() => ({ hasStats, support }), [hasStats, support]);

  // The guide is available before the data determines the query defaults.
  useEffect(() => {
    if (!data) return;
    setState(parseChartDataQuery(window.location.search, queryContext));
  }, [data, queryContext]);

  const current = useMemo<ChartDataState | null>(() => (state ? { ...state, view } : null), [state, view]);

  useEffect(() => {
    if (!restored) return;
    if (!current) {
      // before the data only the view is known: keep the rest of the query for the parse above
      const params = new URLSearchParams(window.location.search);
      if ((params.get("v") || "rank") === view) return;
      if (view === "rank") params.delete("v");
      else params.set("v", view);
      const query = params.toString();
      replaceUrl(`${window.location.pathname}${query ? `?${query}` : ""}${view === "guide" ? window.location.hash : ""}`);
      return;
    }
    const query = serializeChartDataQuery(current, queryContext);
    const href = `${window.location.pathname}${query ? `?${query}` : ""}${view === "guide" ? window.location.hash : ""}`;
    // the open chart detail is a modal with its own history entry: its address carries `c`
    if (current.chart !== null && window.history.state?.modal) window.history.replaceState(window.history.state, "", href);
    else replaceUrl(href);
  }, [current, queryContext, view, restored]);

  const update = useCallback((patch: Partial<ChartDataState>) => {
    if (patch.view) setView(patch.view);
    setState((s) => (s ? { ...s, ...patch } : s));
  }, []);

  const mode = state?.mode, ranks = state?.ranks, great = state?.great, just = state?.just;
  const scenario = useMemo(() => (mode && ranks && great !== undefined && just !== undefined ? playScenario({ mode, ranks, great, just }) : null), [mode, ranks, great, just]);
  const rows = useMemo(() => (data && scenario ? chartRows(data, scenario) : []), [data, scenario]);
  const band = state?.band, types = state?.types, diffs = state?.diffs;
  const pool = useMemo(() => band === undefined || !types || !diffs ? [] : rows.filter((row) => inPool(row, { band, types, diffs })), [rows, band, types, diffs]);
  const skills = useMemo(() => state?.skills.map((value) => value / 100) ?? [], [state?.skills]);
  const byScore = useMemo(() => new Map(rows.map((row) => [row.scoreId, row])), [rows]);
  const bands = useMemo(() => new Map((data?.bands ?? []).map((band) => [String(band.id), band])), [data]);
  const snapActive = current?.snapSkills.some(Boolean) ?? false;
  const snapLegality = useMemo(() => currentSnapCatalogue ? createSnapLegalityContext(currentSnapCatalogue.data, currentSnapCatalogue.choices) : undefined, [currentSnapCatalogue]);
  const snapEvaluation = useMemo(() => current ? chartSnapProfile(current, currentSnapCatalogue?.data, snapLegality) : null, [current, currentSnapCatalogue, snapLegality]);
  const snapSource = useMemo<SnapRankingSource | null>(() => {
    const region = data?.provenance?.region, masterVersion = data?.provenance?.master?.version, modelCommit = data?.provenance?.deck?.commit;
    return data?.replay && region && masterVersion && modelCommit && (snapRequested || snapActive)
      ? { site: musicSite, reference: data.replay, expected: { region, masterVersion, modelCommit } } : null;
  }, [data, musicSite, snapRequested, snapActive]);
  const { scoreIds: snapScoreIds, analysis: snapAnalysis } = useMemo(() => snapMeasurementPlan(rows, snapActive ? current : null), [rows, snapActive, current]);
  const lengthSource = state?.len;
  const lengthOf = useCallback<ChartDataContext["lengthOf"]>((row) => lengthSource === "chart" ? row.chartMs ?? row.bgmMs : row.bgmMs ?? row.chartMs, [lengthSource]);
  const ctx = useMemo<ChartDataContext | null>(() => {
    if (!data || !current) return null;
    const bandOf = (r: { bandIds: readonly number[] }) => bands.get(String(r.bandIds[0]));
    return {
      locale,
      tr,
      data,
      musicSite,
      rows,
      byScore,
      bands,
      hasStats,
      support,
      state: current,
      update,
      skills,
      title: (r) => localizeDataSongTitle(r.title, locale, forceJapaneseTitles) || String(r.musicId),
      bandName: (r) => localizeDataText(r.bandName, locale) || localizeDataText(bandOf(r)?.name, locale),
      bandColor: (r) => bandOf(r)?.mainColor ?? "var(--muted)",
      jacketUrl: (r) => {
        if (!r.song.jacket) return null;
        const url = getMusicJacketUrl(r.song.jacket);
        return assetConfig.releaseRoot ? serverAssetUrl(url, server) : url;
      },
      songHref: (r) => localizePath(`${getRoutePathById("music")}/${r.musicId}`, locale),
      previewHref: (r) => (isMusicDifficulty(r.difficulty) ? getChartPreviewHref(locale, { musicId: r.musicId, difficulty: r.difficulty }) : getChartPreviewHref(locale)),
      lengthOf,
      eff: (r) => (r.weights
        ? { rate: scoreRate(r, skills), perMinute: perMinute(r, skills, current.len, current.overhead * 1000) }
        : { rate: null, perMinute: null }),
      openChart: (scoreId) => update({ chart: scoreId }),
      pool,
      snap: snapEvaluation ? { active: snapActive, profile: snapEvaluation.profile, measurement: snapDisplayedMeasurement(snapEvaluation, snapSource, snapMeasurement, snapAnalysis), source: snapSource, analysis: snapAnalysis } : undefined,
    };
  }, [data, musicSite, server, current, rows, byScore, bands, skills, lengthOf, pool, locale, forceJapaneseTitles, tr, hasStats, support, update, snapEvaluation, snapActive, snapMeasurement, snapSource, snapAnalysis]);

  const detail = ctx && current?.chart ? ctx.byScore.get(current.chart) ?? null : null;

  return (
    <div className="mn-cd">
      <CollectionToolbar
        locale={locale}
        leading={ctx && view !== "guide" && (
          <label className="mn-cd-search">
            <Icon name="search" />
            <input type="search" className="text-field" placeholder={tr("search")} value={ctx.state.search} aria-label={tr("search")} onChange={(event) => update({ search: event.target.value })} />
          </label>
        )}
        filter={ctx && view !== "guide" ? { expanded: filtersOpen, controls: filterId, onToggle: () => setFiltersOpen((open) => !open) } : false}
      >
        <div className="toggle-group collection-views mn-cd-views" role="group" aria-label={t(locale, "nav.items.chartData")}>
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              className="toggle-button"
              aria-pressed={view === v}
              aria-label={tr(`views.${v}`)}
              title={tr(`views.${v}`)}
              onClick={() => { update({ view: v }); setFiltersOpen(false); }}
            >
              <ViewIcon name={v === "rank" ? "ranking" : v === "charts" ? "chart" : "info"} className="size-5" />
            </button>
          ))}
        </div>
      </CollectionToolbar>
      {ctx && view !== "guide" && (
        <Collapse id={filterId} in={filtersOpen} inert={!filtersOpen} mountOnEnter unmountOnExit>
          <Filters ctx={ctx} />
        </Collapse>
      )}
      <div className="mn-cd-main">
        {view === "guide" ? <GuideView guide={guide} /> : load.status === "error" ? (
          <div className="mn-cd-boot error" role="alert">
            <span>{tr("loadError")}</span>
            <button type="button" className="button button-flat" onClick={() => setAttempt((n) => n + 1)}>{tr("retry")}</button>
          </div>
        ) : !ctx ? (
          <div className="mn-cd-boot" role="status"><SiriusLoader locale={locale} label={tr("loading")} /></div>
        ) : view === "rank" ? (
          <BackgroundRankView ctx={ctx} formation={(
            <SnapRankingPanel
              ctx={ctx}
              catalogue={currentSnapCatalogue}
              measurement={snapMeasurement}
              loading={!!snapSource && !currentSnapCatalogue}
              invalidMembers={snapEvaluation?.invalidMembers ?? []}
              legality={snapLegality}
              issues={snapEvaluation?.issues ?? []}
              available={!!data?.replay}
              catalogueError={snapCatalogueError}
              onOpen={() => {
                setSnapRequested(true);
                if (snapCatalogueError) {
                  setSnapCatalogueError(false);
                  setSnapAttempt((value) => value + 1);
                }
              }}
            />
          )} />
        ) : <BackgroundChartsView ctx={ctx} />}
      </div>

      {data ? <Footer locale={locale} data={data} /> : null}
      {snapEvaluation ? <SnapRankingController key={snapAttempt} source={snapSource} profile={snapEvaluation.profile} scoreIds={snapScoreIds} analysis={snapAnalysis}
        enabled={snapActive && snapScoreIds.length > 0 && !!currentSnapCatalogue && snapEvaluation.invalidMembers.length === 0 && snapEvaluation.issues.length === 0} locale={locale}
        onState={setSnapMeasurement} onCatalogue={setSnapCatalogue} onCatalogueError={() => setSnapCatalogueError(true)} /> : null}

      {ctx ? (
        <Modal
          isOpen={!!detail}
          onClose={() => update({ chart: null })}
          title={detail ? `${ctx.title(detail)} · ${diffShort(detail.difficulty)} ${detail.displayLevel}` : ""}
          closeLabel={tr("detail.close")}
          size="xl"
        >
          {detail ? <ChartDetail ctx={ctx} row={detail} /> : null}
        </Modal>
      ) : null}
    </div>
  );
}

function Filters({ ctx }: { ctx: ChartDataContext }) {
  const { tr, state, update, locale } = ctx;
  const types = MUSIC_TYPES.filter((type) => ctx.data.songs?.some((song) => song.musicType === type));
  const allDiffs = DIFFICULTIES.every((d) => state.diffs.includes(d));
  const toggleDifficulty = (difficulty: typeof DIFFICULTIES[number]) => {
    const diffs = allDiffs ? [difficulty] : DIFFICULTIES.filter((d) => state.diffs.includes(d) !== (d === difficulty));
    update({ diffs: diffs.length ? diffs : [...DIFFICULTIES] });
  };
  return (
    <div className="mn-cd-filters">
      <FilterSection title={tr("difficulty")}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={tr("difficulty")}>
          <FilterButton active={allDiffs} onClick={() => update({ diffs: [...DIFFICULTIES] })}>{tr("all")}</FilterButton>
          {DIFFICULTIES.map((d) => (
            <FilterButton key={d} active={!allDiffs && state.diffs.includes(d)} onClick={() => toggleDifficulty(d)}>
              <span title={tr(`difficulties.${d}`)} aria-hidden="true">{diffShort(d)}</span>
              <span className="sr-only">{tr(`difficulties.${d}`)}</span>
            </FilterButton>
          ))}
        </div>
      </FilterSection>
      {types.length > 0 && (
        <AttributeFilter
          title={t(locale, "cards.attribute")}
          allLabel={tr("all")}
          attributes={types}
          selectedAttributes={state.types}
          onChange={(selected) => update({ types: MUSIC_TYPES.filter((type) => selected.includes(type)) })}
          getAttributeLabel={(type) => t(locale, `cards.attributes.${type}`)}
        />
      )}
      {ctx.bands.size > 0 && (
        <FilterSection title={tr("band")}>
          <div className="flex flex-wrap gap-2" role="group" aria-label={tr("band")}>
            <FilterButton active={!state.band} onClick={() => update({ band: "" })}>{tr("all")}</FilterButton>
            {[...ctx.bands].map(([id, band]) => (
              <FilterButton key={id} active={state.band === id} onClick={() => update({ band: state.band === id ? "" : id })}>
                <i className="mn-cd-dot" style={{ background: band.mainColor }} />{localizeDataText(band.name, locale)}
              </FilterButton>
            ))}
          </div>
        </FilterSection>
      )}
      {state.view === "rank" && !ctx.snap?.active && (state.rankBy === "efficiency" || state.rankBy === "event") && (
        <label className="mn-cd-check">
          <input type="checkbox" className="checkbox" checked={state.frontier} onChange={(event) => update({ frontier: event.target.checked })} />
          {tr("frontier")}
        </label>
      )}
      <button type="button" className="button button-flat" onClick={() => clearChartFilters(ctx)}>{tr("clear")}</button>
    </div>
  );
}

function Footer({ locale, data }: { locale: AppLocale; data: MusicData }) {
  const p = data.provenance ?? {};
  const m = p.master ?? {};
  const c = p.client ?? {};
  const d = p.deck ?? null;
  const development = p.developmentSample;
  // Region snapshots can differ in score ranks and skills; always name the actual data source.
  const client = c.versionName ? `${c.versionName}${c.versionCode ? ` (${c.versionCode})` : ""}` : "?";
  const master = m.version ?? "?";
  const region = p.region && ["tw", "jp", "en", "kr"].includes(p.region) ? t(locale, `gameServer.names.${p.region}`) : p.region ?? "?";
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `chartData.${key}`, values);
  return (
    <footer className="mn-cd-foot">
      <span>
        <span title={tr("sourceHint", { region: p.region ?? "?", master, client })}>{tr("source", { region, version: /^[0-9a-f]{32}$/i.test(master) ? master.slice(0, 8) : master })}</span>
        {d?.source && d.commit ? (
          <>
            {` · ${tr("deckModel")} `}
            <a href={`${d.source}/tree/${d.commit}`} target="_blank" rel="noopener noreferrer">{`${d.name || "deck"} ${d.commit.slice(0, 7)}`}<Icon name="out" /></a>
          </>
        ) : null}
      </span>
      {development ? <span title={`${development}${p.localModel?.sourceTreeSha256 ? ` · SHA-256 ${p.localModel.sourceTreeSha256}` : ""}`}>{tr("developmentData")}{p.localModel?.workingTreeDirty ? ` · ${tr("uncommittedModel")}` : ""}</span> : null}
    </footer>
  );
}
