"use client";

import { useMemo, useState } from "react";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import LinearProgress from "@mui/material/LinearProgress";
import { assetConfig } from "@/config/assets";
import type { AppLocale } from "@/config/locales";
import { useContentServerScope } from "@/lib/servers/use-content-server";
import { Icon } from "@/components/shared/icons";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import type { BoxCard, CardBox, CardFieldName } from "@/lib/box/model";
import type { PlayerIssueFocus } from "@/lib/box/player-profile-view";
import type {
  DeckAnswer,
  DeckGekisoGuide,
  DeckIssueGroups,
  DeckJustWindow,
  DeckOrderStat,
  DeckOrderTiming,
  DeckSectionPerformance,
  DeckTeam,
  DeckTimingInputKind,
} from "@/lib/deck/answer";
import type { DeckTeamGrowthReport } from "@/lib/deck/growth";
import type { DeckEngineModel } from "@/lib/deck/runtime-source";
import { formatDeckInterval } from "@/lib/deck/interval";
import { groupIssues, hasAlternateFrameOrigin, isOutOfMemory, timingPlanDelta } from "@/lib/deck/answer";
import type { DeckAggregation, DeckGoal } from "@/lib/deck/goals";
import type { DeckJobState } from "./use-deck-solver";
import { BoxArtwork, cardName, type BoxCatalog } from "@/components/box/BoxManager";
import CardStats from "@/components/box/CardStats";
import NativeFormationGroup from "@/components/chart-data/NativeFormationGroup";
import { MemberSquareArtwork, SupportSquareArtwork } from "@/components/shared/CardSquareArtwork";
import { termRate, type RewardTerm } from "@/lib/deck/reward-mix";
import { RewardBreakdown, RewardOrder, RewardTies } from "./DeckRewardMix";
import DeckParkingPanel from "./DeckParkingPanel";
import DeckShareImageButton from "./DeckShareImageButton";
import DeckTeamGrowthPanel from "./DeckTeamGrowthPanel";

/** The challenge live a run rated challenge points by. */
export interface DeckRateBasis { song: string; difficulty: string; cost: number }

export interface DeckResultProps {
  locale: AppLocale;
  model?: DeckEngineModel | null;
  songNames?: Readonly<Record<number, string>>;
  job: Exclude<DeckJobState, { status: "idle" }>;
  goal: DeckGoal;
  /** Set for a run whose challenge points were rated by a challenge live. */
  rateBasis: DeckRateBasis | null;
  /** The current inputs differ from the run's. */
  stale: boolean;
  /** The run's search time limit in seconds, or null without one. */
  timeLimit: number | null;
  box: CardBox | null;
  catalog: BoxCatalog;
  /** A linked save answers for its cards; missing card values are fixed by uploading a newer save. */
  linked: boolean;
  busy: boolean;
  theoreticalMode?: boolean | undefined;
  growthByTeam?: Readonly<Record<string, { loading: boolean; report: DeckTeamGrowthReport | null }>> | undefined;
  onEvaluateGrowth?: ((teamKey: string, team: DeckTeam) => void) | undefined;
  onStop: () => void;
  onRerun: () => void;
  onEditCard: (key: string, fields?: readonly CardFieldName[]) => void;
  onPlayer: (target: PlayerIssueFocus) => void;
  onAnswerAll: (keys: string[], field: CardFieldName, value: number) => void;
}

const SKILL_FIELDS: readonly CardFieldName[] = ["liveSkillLevel", "gekisouSkillLevel"];
/** The formation slot of the leader; the others may sit anywhere. */
const LEADER_SLOT = 2;

export default function DeckResult(props: DeckResultProps) {
  const { locale, job } = props;
  const memberById = useMemo(
    () => new Map(props.catalog.members.map((card) => [card.id, card])),
    [props.catalog.members],
  );
  const snapById = useMemo(
    () => new Map(props.catalog.snaps.map((card) => [card.id, card])),
    [props.catalog.snaps],
  );
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const staleNotice = props.stale ? <div className="dr-stale" role="status"><strong>{tr("stale")}</strong><Button variant="text" size="small" onClick={props.onRerun}>{tr("rerun")}</Button></div> : null;
  if (job.status === "failed") {
    const memory = job.code === "runtime" && isOutOfMemory(job.message);
    const isTimeout = job.code === "timeout";
    // The challenge live's rating teams are not the goal's teams, so only a goal-stage answer is partial progress.
    const partialResult = job.lastAnswer?.status === "ok" && job.lastStage === "goal" ? job.lastAnswer.result : null;
    const partialTeams = partialResult?.teams ?? [];
    const partialMetric = partialResult?.metric ?? (props.goal === "power" ? "power" : ["eventPoints", "challengePoints", "eventItems"].includes(props.goal) ? props.goal : "score");
    const partialAggregation = partialResult?.aggregation ?? "expected";
    const partialLevels = partialResult?.levels ?? null;
    const partialDeterministic = partialResult?.goalKind === "skip" || partialMetric === "power";
    return (
      <div className="dr-result" data-state="failed">
        <div className="dr-alert" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{tr(memory ? "outOfMemory" : isTimeout ? "watchdogTimeout" : "runFailed")}</strong>
            <Button variant="contained" size="small" onClick={props.onRerun}>{tr("retryCalculation")}</Button>
          </div>
          {memory ? (
            <small>{tr("failureHintOom")}</small>
          ) : isTimeout ? null : (
            <>
              <small>{tr("failureHintRuntime", { code: job.code })}</small>
              {job.message && <small className="opacity-80">{job.message}</small>}
            </>
          )}
        </div>
        {staleNotice}
        {partialTeams.length > 0 && (
          <>
            <p className="dr-note" role="status">{tr("partialProgressNote")}</p>
            <ol className="dr-teams">
              {partialTeams.map((team, index) => (
                <TeamCard
                  key={index}
                  {...props}
                  team={team}
                  teamKey={`${job.key}:partial:${index}:${team.layout.members.join("-")}:${team.layout.snaps.join("-")}`}
                  memberById={memberById}
                  snapById={snapById}
                  best={partialTeams[0]!}
                  metric={partialMetric}
                  aggregation={partialAggregation}
                  levels={partialLevels}
                  deterministic={partialDeterministic}
                  first={index === 0}
                  final={false}
                />
              ))}
            </ol>
          </>
        )}
      </div>
    );
  }
  if (job.status === "stopped") {
    return (
      <div className="dr-result" data-state="stopped">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="dr-muted">{tr("stoppedEmpty")}</p>
          <Button variant="text" size="small" onClick={props.onRerun}>{tr("retryCalculation")}</Button>
        </div>
      </div>
    );
  }
  const answer = job.status === "running" ? job.progress : job.answer;
  const model = props.model;
  const running = job.status === "running";
  if (answer && answer.status !== "ok") return <Issues {...props} answer={answer} />;
  // The request that rates challenge points is answered first; its teams are not the goal's.
  const rating = job.status === "running" && job.stage === "rate";
  const result = answer?.result ?? null;
  const optimality = result?.optimality;
  const metric = result?.metric ?? (props.goal === "power" ? "power" : ["eventPoints", "challengePoints", "eventItems"].includes(props.goal) ? props.goal : "score");
  const aggregation = result?.aggregation ?? "expected";
  const levels = rating ? null : result?.levels ?? null;
  // A reward plan sums integer weights; the page shows it in the goal's own reward.
  const unit = levels?.[0]![0]!.weight ?? 1;
  const deterministic = result?.goalKind === "skip" || metric === "power";
  const rate = props.rateBasis && job.rate?.result?.teams[0] ? { ...props.rateBasis, answer: job.rate.result } : null;
  const rateProven = !rate || rate.answer.optimality.proven;
  const usesItems = metric === "eventItems" || !!levels?.some(level => level.some(term => term.kind === "eventItems"));
  const elapsed = running ? Math.max(result?.elapsedMs ?? 0, job.elapsedMs ?? 0) : (result?.elapsedMs ?? null);
  const stalled = running && Boolean(job.stalled);
  const teams = result?.teams ?? [];
  return <div className="dr-result" data-state={running ? "running" : "done"} aria-busy={running}>
    {model?.name && <small className="dr-muted" title={model.commit}>{tr("engineAttribution", { name: model.name, commit: model.version ?? model.commit.slice(0, 8) })}</small>}
    {props.theoreticalMode && (
      <div className="dr-stale" role="status">
        <strong>{t(locale, "deckWorkspace.theoretical.resultNotice")}</strong>
      </div>
    )}
    {staleNotice}
    <div className="dr-status" data-proof={running ? "running" : optimality?.proven && rateProven ? "proven" : "unproven"}>
      {running ? <>
        <div className="dr-phase"><CircularProgress size={18} thickness={5} /><strong>{rating ? t(locale, "deckWorkspace.rewardMix.rating") : tr(`phase.${result?.phase ?? "preprocess"}`)}</strong>
          <small>{tr("elapsed", { n: ((elapsed ?? 0) / 1000).toFixed(1) })}</small>
          {props.timeLimit !== null && <small className="dr-remaining">{tr("remaining", { n: Math.max(0, props.timeLimit - (elapsed ?? 0) / 1000).toFixed(0) })}</small>}
          <Button className="dr-stop" variant="text" size="small" onClick={props.onStop}>{tr("stop")}</Button></div>
        <LinearProgress
          className="dr-progress"
          variant={optimality?.fraction != null ? "determinate" : "indeterminate"}
          value={optimality?.fraction != null ? Math.min(100, Math.max(0, optimality.fraction * 100)) : undefined}
          aria-label={tr("progressLabel")}
        />
        {stalled && (
          <div className="dr-stale" role="status">
            <div className="min-w-0 flex-1">
              <strong className="block">{tr("stalledTitle")}</strong>
              <small className="block">{tr("stalledNote")}</small>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button variant="text" size="small" onClick={props.onStop}>{tr("stop")}</Button>
              <Button variant="text" size="small" onClick={props.onRerun}>{tr("retryCalculation")}</Button>
            </div>
          </div>
        )}
      </> : optimality?.proven && rateProven ? <div className="dr-proven"><Icon name="check" className="h-[18px] w-[18px] shrink-0" />
        <ProofLink locale={locale} anchor="proven" label={tr("proven")} />{elapsed !== null && <small>{tr("elapsed", { n: (elapsed / 1000).toFixed(1) })}</small>}</div>
        : <div className="dr-unproven"><Icon name="info" className="h-[18px] w-[18px] shrink-0" />
          <ProofLink locale={locale} anchor="unproven" label={tr(job.status === "done" && job.stopped ? "stoppedUnproven" : result?.exitReason === "timeLimit" ? "timedOutUnproven" : result?.exitReason === "sampled" ? "sampledUnproven" : "unproven")} />
          {elapsed !== null && <small>{tr("elapsed", { n: (elapsed / 1000).toFixed(1) })}</small>}</div>}
      {!rating && optimality && !optimality.proven && optimality.upperBound !== null && optimality.lowerBound !== null && <p className="dr-bounds">
        {tr("bounds", { best: formatValue(optimality.lowerBound / unit, metric, locale), limit: formatValue(optimality.upperBound / unit, metric, locale) })}
        {optimality.lowerBound > 0 && <span> · {tr("gapPercent", { n: percent(Math.max(0, optimality.upperBound - optimality.lowerBound) / optimality.lowerBound) })}</span>}</p>}
      {result?.coverage && <small>{tr("songCoverage", { n: result.coverage.covered, total: result.coverage.total })}</small>}
      {result && !result.coversAllOwnedCards && <p className="dr-note">{tr("partialBox")}</p>}
    </div>
    {rating ? <p className="dr-muted">{t(locale, "deckWorkspace.rewardMix.ratingNote")}</p> : <>
      {result && levels ? <div className="dr-objective">
        <strong>{t(locale, "deckWorkspace.rewardMix.formula")}</strong>
        <RewardOrder locale={locale} levels={levels} />
      </div> : result && !deterministic && <p className="dr-objective"><strong>{t(locale, `deckWorkspace.objective.${aggregation}`)}</strong>
        <span>{t(locale, `deckWorkspace.objective.${aggregation}Note`)}</span></p>}
      {levels && rate && <RateBasis {...props} rate={rate} levels={levels} proven={rateProven} />}
      {result && usesItems && <p className="dr-note">{t(locale, "deckWorkspace.conditions.eventItemsNote")}</p>}
      {result?.play && <p className="dr-note">{tr("playSummary", { notes: result.play.judged, misses: result.play.misses })}</p>}
      {teams.length > 0 ? <ol className="dr-teams">{teams.map((team, index) => <TeamCard key={index} {...props} model={model ?? null} team={team} teamKey={`${job.key}:${index}:${team.layout.members.join("-")}:${team.layout.snaps.join("-")}`} memberById={memberById} snapById={snapById} best={teams[0]!} metric={metric} aggregation={aggregation} levels={levels} deterministic={deterministic} first={index === 0} final={!running} />)}</ol>
        : <p className="dr-muted">{tr(running ? "searching" : "noTeam")}</p>}
    </>}
  </div>;
}

/** The formation slots of a team, with the levels and ranks of the Box's cards. */
function formationSlots(team: DeckTeam, box: CardBox | null, catalog: BoxCatalog) {
  const cardOf = (kind: "member" | "snap", id: number | null) => id === null ? null : box?.cards.find(card => card.kind === kind && card.identity.value === String(id)) ?? null;
  return team.layout.members.map((id, slot) => {
    const snapId = team.layout.snaps[slot] ?? null, member = cardOf("member", id), snap = cardOf("snap", snapId);
    return { member: catalog.members.find(card => card.id === id), support: snapId === null ? undefined : catalog.snaps.find(card => card.id === snapId),
      memberLevel: member?.fields.level.value ?? undefined, memberRank: member?.fields.rank.value ?? undefined,
      supportLevel: snap?.fields.level.value ?? undefined, supportRank: snap?.fields.rank.value ?? undefined };
  });
}

/** What a challenge point counted as in this run, and the challenge-live team that says so. */
function RateBasis(props: DeckResultProps & { rate: DeckRateBasis & { answer: NonNullable<DeckAnswer["result"]> }; levels: readonly RewardTerm[][]; proven: boolean }) {
  const { locale, rate } = props, first = props.levels[0]!;
  const { server } = useContentServerScope();
  const nativeUi = Boolean(assetConfig.gameUiLibraries[server].trim());
  const [isOpen, setIsOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.rewardMix.${key}`, values);
  const index = first.findIndex(term => term.kind === "challengePoints");
  if (index < 1) return null;
  const worth = termRate(first, index), unit = tr(`rewards.${first[0]!.kind}`);
  const number = (value: number, digits: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value);
  const team = rate.answer.teams[0]!;
  return <section className="rm-basis" data-reward="challengePoints" aria-label={tr("basisLabel")}>
    <p className="rm-basis-rate"><strong>{tr("basis", { rate: number(worth, 4), unit })}</strong>
      <span>{tr("basisSource", { song: rate.song, difficulty: rate.difficulty.toUpperCase(), cost: rate.cost, value: number(worth * rate.cost, 2), unit })}</span></p>
    {!props.proven && <p className="dr-note" role="status">{tr("basisUnproven")}</p>}
    <details open={isOpen} onToggle={event => {
      const next = event.currentTarget.open;
      setIsOpen(next);
      if (next) setHasOpened(true);
    }}><summary>{tr("basisTeam")}</summary>
      {nativeUi
        ? hasOpened && <div className="dr-formation"><div className="dc-stage"><NativeFormationGroup locale={locale} slots={formationSlots(team, props.box, props.catalog)} label={tr("basisTeam")} /></div></div>
        : <Slots locale={locale} team={team} box={props.box} catalog={props.catalog} />}
    </details>
  </section>;
}

/** The optimality label; its asterisk leads to the guide's definition, in a new tab so the result stays. */
function ProofLink({ locale, anchor, label }: { locale: AppLocale; anchor: "proven" | "unproven"; label: string }) {
  return <a className="dr-proof-link" href={`${localizePath(getRoutePathById("deck-guide"), locale)}#${anchor}`} target="_blank" rel="noopener"
    title={t(locale, "deckWorkspace.deckGuide.proofLink")}><strong>{label}</strong><sup aria-hidden="true">*</sup></a>;
}

/** How far the optimum may still lie above the best so far, in percent of the shown values. */
const percent = (gap: number) => (gap * 100).toFixed(gap < 0.01 ? 2 : 1);

function decimalsOf(goal: string): number {
  return goal === "challengePoints" || goal === "eventPoints" || goal === "eventItems" || goal === "combined" ? 2 : 0;
}
function formatValue(value: number, goal: string, locale: AppLocale): string {
  const decimals = decimalsOf(goal);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: decimals }).format(decimals ? value : Math.floor(value));
}

/** The value a team is ranked by, as one number, with the label and interval the page shows for it. */
function teamValue(team: DeckTeam, metric: string, aggregation: DeckAggregation, levels: readonly RewardTerm[][] | null, deterministic: boolean) {
  const terms = levels?.[0] ?? null;
  // A level of several rewards is a total in the goal's reward; a level of one reward is that reward itself.
  const mixed = !!terms && terms.length > 1, shown = terms && !mixed ? terms[0]!.kind : metric;
  const payoff = metric !== "score" && metric !== "power";
  const total = team.value?.payoff?.score ?? null;
  const main = metric === "power" ? team.power : terms ? total === null ? null : total / terms[0]!.weight : payoff ? total : team.value?.score ?? null;
  const interval = payoff ? team.value?.payoff?.interval ?? null : metric === "power" ? null : team.value?.interval ?? null;
  const label = metric === "power" ? "valueLabel.power" : deterministic ? `deterministicLabel.${shown}`
    : aggregation === "maximum" ? `maximumLabel.${shown}` : shown === "score" ? "metricLabel.score" : `valueLabel.${shown}`;
  return { main, interval, payoff, shown, mixed, terms, label };
}

function TeamCard(props: DeckResultProps & { team: DeckTeam; teamKey: string; memberById: ReadonlyMap<number, BoxCatalog["members"][number]>; snapById: ReadonlyMap<number, BoxCatalog["snaps"][number]>; best: DeckTeam; metric: string; aggregation: DeckAggregation; levels: readonly RewardTerm[][] | null; deterministic: boolean; first: boolean; final: boolean }) {
  const { locale, team, metric, aggregation, box, catalog } = props;
  const { server } = useContentServerScope();
  const nativeUi = Boolean(assetConfig.gameUiLibraries[server].trim());
  const [isOpen, setIsOpen] = useState(props.first);
  const [hasOpened, setHasOpened] = useState(props.first);
  const showNativeFormation = nativeUi && (props.first || hasOpened);
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const value = teamValue(team, metric, aggregation, props.levels, props.deterministic);
  const bestValue = props.first ? null : teamValue(props.best, metric, aggregation, props.levels, props.deterministic).main;
  const behind = bestValue !== null && value.main !== null ? bestValue - value.main : null;
  // Slots whose member card and Snap do not appear together in the first team.
  const pairs = (layout: DeckTeam["layout"]) => layout.members.map((id, slot) => `${id}:${layout.snaps[slot] ?? ""}`);
  const bestPairs = pairs(props.best.layout);
  const changed = props.first ? 0 : pairs(team.layout).filter(pair => !bestPairs.includes(pair)).length;
  const valueText = value.main === null ? "—" : value.interval ? formatDeckInterval(value.interval, locale, value.payoff ? 2 : 0) : formatValue(value.main, value.shown, locale);
  return <li className="dr-team" data-first={props.first}>
    <details open={isOpen} onToggle={event => {
      const next = event.currentTarget.open;
      setIsOpen(next);
      if (next) setHasOpened(true);
    }}>
      <summary className="dr-team-head">
        <span className="dr-rank">{team.rankCertified ? `#${team.rank}` : tr("candidateRank", { n: team.rank })}</span>
        <span className="dr-value">{team.song && (props.job.status === "running" ? props.job.progress : props.job.status === "done" ? props.job.answer : null)?.result?.coverage && <small>{props.songNames?.[team.song.musicId] ?? team.song.musicId} · {team.song.difficulty.toUpperCase()}</small>}<small>{value.terms && value.mixed ? t(locale, `deckWorkspace.rewardMix.${props.deterministic ? "totalDeterministic" : "total"}`, { unit: t(locale, `deckWorkspace.rewardMix.rewards.${value.terms[0]!.kind}`) }) : tr(value.label)}</small>
          <strong>{valueText}</strong></span>
        {behind !== null && behind > 0 && <span className="dr-behind" title={tr("behindFirst", { n: formatValue(behind, value.shown, locale) })}>−{formatValue(behind, value.shown, locale)}</span>}
        {metric !== "power" && <span className="dr-power"><small>{tr("power")}</small><span>{formatValue(team.power, "power", locale)}</span></span>}
        <TeamFaces team={team} best={props.first ? null : props.best} catalog={catalog} locale={locale} />
        {changed > 0 && <span className="dr-changed">{tr("changedCards", { n: changed })}</span>}
        <Icon name="chevronDown" className="dr-chevron h-5 w-5" />
      </summary>
      <div className="dr-team-body">
        <div className="flex justify-end">
          <DeckShareImageButton
            locale={locale}
            model={props.model ?? null}
            team={team}
            box={box}
            catalog={catalog}
            goalLabel={t(locale, `deckWorkspace.goals.${props.goal}`)}
            songSummary={
              team.song
                ? `${props.songNames?.[team.song.musicId] ?? `#${team.song.musicId}`} · ${team.song.difficulty.toUpperCase()}`
                : ""
            }
            proofBadge={
              props.final
                ? tr(
                    (props.job.status === "done" ? props.job.answer.result?.optimality.proven : false)
                      ? "proven"
                      : "unproven",
                  )
                : ""
            }
            metricLabel={
              value.terms && value.mixed
                ? t(locale, `deckWorkspace.rewardMix.${props.deterministic ? "totalDeterministic" : "total"}`, {
                    unit: t(locale, `deckWorkspace.rewardMix.rewards.${value.terms[0]!.kind}`),
                  })
                : tr(value.label)
            }
            metricValue={valueText}
            powerValue={metric !== "power" ? formatValue(team.power, "power", locale) : ""}
            {...(props.songNames ? { songNames: props.songNames } : {})}
          />
        </div>
        {value.terms && value.mixed && team.levels && <RewardBreakdown locale={locale} terms={value.terms} values={team.levels[0]!.terms} />}
        {props.levels && props.levels.length > 1 && team.levels && <RewardTies locale={locale} levels={props.levels.slice(1)} values={team.levels.slice(1).map(level => level.value)} />}
        {showNativeFormation && <div className="dr-formation"><div className="dc-stage"><NativeFormationGroup locale={locale} slots={formationSlots(team, box, catalog)} label={tr("formation")} /></div></div>}
        <Slots locale={locale} team={team} box={box} catalog={catalog} />
        {team.sectionPerformance && <SectionPerformanceSummary locale={locale} performance={team.sectionPerformance} />}
        {team.justWindow && (team.justWindow.afterMs > team.justWindow.beforeMs || !team.justWindow.meetsTarget || Boolean(team.justWindow.coverage)) && (
          <JustWindowSummary locale={locale} window={team.justWindow} />
        )}
        {props.final && !props.theoreticalMode && props.onEvaluateGrowth && (
          <DeckTeamGrowthPanel
            locale={locale}
            report={props.growthByTeam?.[props.teamKey]?.report ?? null}
            loading={Boolean(props.growthByTeam?.[props.teamKey]?.loading)}
            onEvaluate={() => props.onEvaluateGrowth?.(props.teamKey, team)}
            memberById={props.memberById}
            snapById={props.snapById}
          />
        )}
        {props.final && team.parking && <DeckParkingPanel locale={locale} parking={team.parking} />}
        {team.aggregate && <AggregateSongs {...props} team={team} />}
        <SkillOrders {...props} />
      </div>
    </details>
  </li>;
}

/** The five member cards in formation order as small icons: a team at a glance while its card is closed. */
function TeamFaces({ team, best, catalog, locale }: { team: DeckTeam; best: DeckTeam | null; catalog: BoxCatalog; locale: AppLocale }) {
  return <span className="dr-faces" aria-hidden="true">{team.layout.members.map((id, slot) => <CardFace key={slot} id={id} catalog={catalog} locale={locale}
    leader={slot === LEADER_SLOT} changed={!!best && !best.layout.members.includes(id)} />)}</span>;
}

/** A member card as its small square icon, titled with the card's name. */
function CardFace({ id, catalog, locale, leader = false, changed = false }: { id: number; catalog: BoxCatalog; locale: AppLocale; leader?: boolean; changed?: boolean }) {
  const view = catalog.members.find(card => card.id === id);
  return <span className="dr-face" aria-hidden="true" data-leader={leader || undefined} data-changed={changed || undefined} title={view?.title ?? String(id)}>
    {view ? <MemberSquareArtwork card={view} locale={locale} className="dr-face-art" native={false} /> : <span>{t(locale, "deckWorkspace.solver.unknownCard", { id })}</span>}
  </span>;
}

function Slots({ locale, team, box, catalog }: { locale: AppLocale; team: DeckTeam; box: CardBox | null; catalog: BoxCatalog }) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const cardOf = (kind: "member" | "snap", id: number | null) => id === null ? null : box?.cards.find(card => card.kind === kind && card.identity.value === String(id)) ?? null;
  return <section className="dr-slots-section" aria-label={tr("formation")}>
    <ol className="dr-slots">{team.layout.members.map((id, slot) => {
      const member = cardOf("member", id), view = catalog.members.find(card => card.id === id);
      const snapId = team.layout.snaps[slot] ?? null, snap = cardOf("snap", snapId);
      const snapView = snapId === null ? undefined : catalog.snaps.find(card => card.id === snapId);
      return <li key={slot} data-leader={slot === LEADER_SLOT}>
        <div className="dr-slot-card">
          {view ? <MemberSquareArtwork card={view} locale={locale} className="dw-card-art" native={false} /> : <span className="dw-card-art dw-card-unknown">?</span>}
          <strong className="dr-slot-name" title={view?.title}><span className="dr-slot-tag">{slot === LEADER_SLOT ? tr("leaderShort") : slot + 1}</span>{view?.title ?? id}</strong>
          {member && <CardStats locale={locale} card={member} />}
        </div>
        {snapId === null ? <p className="dr-slot-card dr-slot-snap dr-slot-empty">{tr("meta.noSnap")}</p> : <div className="dr-slot-card dr-slot-snap">
          <div className="dr-slot-snap-head">
            {snapView ? <SupportSquareArtwork card={snapView} locale={locale} className="dw-card-art" native={false} /> : <span className="dw-card-art dw-card-unknown">?</span>}
            <small>{tr("meta.snap")}</small></div>
          <strong className="dr-slot-name" title={snapView?.title}>{snapView?.title ?? snapId}</strong>
          {snap && <CardStats locale={locale} card={snap} />}
        </div>}
      </li>;
    })}</ol>
    <p className="dr-note">{tr("freeSeating")}</p>
  </section>;
}

/** Per-song score breakdown of a shared Gekiso Arena formation across the selected song pool. */
function AggregateSongs(props: DeckResultProps & { team: DeckTeam }) {
  const { locale, team, songNames } = props;
  if (!team.aggregate || !team.aggregate.songs.length) return null;
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  return <section className="dr-orders dr-aggregate" aria-label={tr("arenaPoolTitle")}>
    <div className="dr-orders-head"><h4>{tr("arenaPoolTitle")}</h4><span>{tr("arenaPoolCount", { n: team.aggregate.songs.length })}</span></div>
    <ul className="dr-aggregate-list">
      {team.aggregate.songs.map((entry, idx) => (
        <li key={`${entry.song.musicId}:${entry.song.difficulty}:${idx}`} className="dr-aggregate-row">
          <span className="dr-aggregate-song">
            <strong>{songNames?.[entry.song.musicId] ?? entry.song.musicId}</strong>
            <small>{entry.song.difficulty.toUpperCase()} · {tr("power")} {formatValue(entry.power, "power", locale)}</small>
          </span>
          <span className="dr-aggregate-score">
            <strong>{formatValue(entry.mean, "score", locale)}</strong>
            <small>{formatValue(entry.min, "score", locale)} – {formatValue(entry.max, "score", locale)}</small>
          </span>
        </li>
      ))}
    </ul>
  </section>;
}

function SectionPerformanceSummary({ locale, performance }: { locale: AppLocale; performance: DeckSectionPerformance }) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  const baseDeltaPct = performance.referenceBaseMean > 0
    ? ((performance.baseMean - performance.referenceBaseMean) / performance.referenceBaseMean) * 100
    : 0;
  const deltaSign = baseDeltaPct > 0 ? "+" : "";
  return (
    <section className="border-t border-divider pt-2" data-testid="deck-section-performance">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="m-0 text-sm font-medium text-ink">{tr("sectionSummaryTitle")}</h4>
        <span className="text-[11px] tabular-nums text-muted">
          {tr("sectionLossCap", { delta: `${deltaSign}${baseDeltaPct.toFixed(2)}`, cap: (performance.maxBaseLoss * 100).toFixed(1) })}
        </span>
      </div>
      <dl className="dr-timing-grid">
        {([0, 1, 2] as const).map((i) => (
          <div key={i}>
            <dt>{tr("sectionRangeWin", { n: i + 1 })}</dt>
            <dd className="tabular-nums">{pct(performance.ranges[i])}</dd>
          </div>
        ))}
        {typeof performance.allWin === "number" && (
          <div>
            <dt>{tr("sectionAllWin")}</dt>
            <dd className="tabular-nums">{pct(performance.allWin)}</dd>
          </div>
        )}
        <div>
          <dt>{tr("sectionBaseScore")}</dt>
          <dd className="tabular-nums">{formatValue(performance.baseMean, "score", locale)}</dd>
        </div>
        <div>
          <dt>{tr("sectionBonusScore")}</dt>
          <dd className="tabular-nums">+{formatValue(performance.bonusMean, "score", locale)}</dd>
        </div>
        <div>
          <dt>{tr("sectionTotalScore")}</dt>
          <dd className="tabular-nums">{formatValue(performance.totalMean, "score", locale)}</dd>
        </div>
      </dl>
    </section>
  );
}

function JustWindowSummary({ locale, window: jw }: { locale: AppLocale; window: DeckJustWindow }) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  return (
    <section className="border-t border-divider pt-2" data-testid="deck-just-window">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-ink">{tr("justWindowResultTitle")}</span>
        <span className="flex items-center gap-2 text-xs tabular-nums text-ink">
          <strong>{tr("justWindowSteadyValue", { before: jw.beforeMs, after: jw.afterMs })}</strong>
          <span
            className={`rounded-[2px] px-2 py-0.5 text-xs font-medium ${
              jw.meetsTarget
                ? "bg-primary-light text-primary-text"
                : "bg-error-light text-error-text"
            }`}
          >
            {tr(jw.meetsTarget ? "justWindowTargetMet" : "justWindowTargetMissed")}
          </span>
        </span>
      </div>
      {jw.coverage && jw.coverage.ranges.length > 0 && (
        <ul className="mt-2 mb-0 flex list-none flex-col gap-1 p-0 text-xs tabular-nums text-muted">
          {jw.coverage.ranges.map((range, i) => (
            <li key={i}>
              {tr("justWindowCoverageRange", {
                n: i + 1,
                pct: (range.minimumCoverage * 100).toFixed(1),
                coveredSec: (range.minimumCoveredMs / 1000).toFixed(1),
                longestSec: (range.minimumLongestMs / 1000).toFixed(1),
                peakMs: range.minimumPeakMs,
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SkillOrders(props: DeckResultProps & { team: DeckTeam; aggregation: DeckAggregation; final: boolean }) {
  const { locale, team, catalog } = props;
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const hasTimingExtrema = team.timing !== undefined && (
    timingPlanDelta(team.timing) > 0
    || team.timing.best > team.timing.score
    || hasAlternateFrameOrigin(team.timing)
    || team.timing.guideAvailable === false
    || (team.timing.optimal !== undefined && team.timing.worst !== undefined && team.timing.optimal > team.timing.worst)
  );
  const activeTiming = props.final && hasTimingExtrema ? team.timing! : null;
  const activeGekisoGuide = props.final && team.gekisoGuide && team.gekisoGuide.actions.some(a => a.included) ? team.gekisoGuide : null;
  if (props.aggregation === "maximum") return team.bestOrder ? <section className="dr-orders" aria-label={tr("bestOrder")}>
    <h4>{tr("bestOrder")}</h4>
    <OrderSequence locale={locale} order={team.bestOrder.order} catalog={catalog} />
    <p className="dr-muted">{tr("bestOrderNote")}</p>
    {activeTiming && <OrderTimingPanel locale={locale} timing={activeTiming} catalog={catalog} />}
    {activeGekisoGuide && <GekisoGuidePanel locale={locale} guide={activeGekisoGuide} catalog={catalog} />}
  </section> : null;
  const orders = team.orders;
  if (!props.final || !orders) return null;
  const mean = team.value?.score ?? null;
  const rows: { key: "max" | "median" | "min"; stat: DeckOrderStat }[] = [{ key: "max", stat: orders.max }, { key: "median", stat: orders.median }, { key: "min", stat: orders.min }];
  return <section className="dr-orders" aria-label={tr("orderTitle")}>
    <div className="dr-orders-head"><h4>{tr("orderTitle")}</h4><span>{tr("orders", { n: orders.count })}</span></div>
    <OrderRange locale={locale} min={orders.min.score} median={orders.median.score} max={orders.max.score} mean={mean} />
    <dl className="dr-order-list">{rows.map(({ key, stat }) => <div key={key} data-order={key}>
      <dt>{tr(`orderRow.${key}`)}</dt>
      <dd>{stat.order.length ? <OrderSequence locale={locale} order={stat.order} catalog={catalog} /> : <span>—</span>}<strong>{formatValue(stat.score, "score", locale)}</strong></dd>
    </div>)}</dl>
    <p className="dr-muted">{tr("ordersNote")}</p>
    {activeTiming && <OrderTimingPanel locale={locale} timing={activeTiming} catalog={catalog} />}
    {activeGekisoGuide && <GekisoGuidePanel locale={locale} guide={activeGekisoGuide} catalog={catalog} />}
  </section>;
}

function chartClock(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;
}

function inputKindKey(kind: DeckTimingInputKind): string {
  switch (kind) {
    case "hit": return "timingInputKindHit";
    case "hold": return "timingInputKindHold";
    case "release": return "timingInputKindRelease";
    case "flick": return "timingInputKindFlick";
    case "miss": return "timingInputKindMiss";
  }
}

/** Cumulative-Snap legal timing extrema, frame-origin offset, and optimal input schedule for the team's best skill order. */
function OrderTimingPanel({ locale, timing, catalog }: { locale: AppLocale; timing: DeckOrderTiming; catalog: BoxCatalog }) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const windows = timing.windows.filter(win => win.steps.length > 0);
  const hasFullExtrema = timing.worst !== undefined && timing.optimal !== undefined;
  const planDelta = timingPlanDelta(timing);
  const altFrameOrigin = hasAlternateFrameOrigin(timing);
  const guideBlocked = timing.guideAvailable === false;
  const canGuide = !guideBlocked && (planDelta > 0 || timing.best > timing.score || altFrameOrigin) && windows.length > 0;
  const memberName = (id: number) => catalog.members.find(card => card.id === id)?.title ?? String(id);
  const formattedOrigin = altFrameOrigin
    ? `${timing.frameOriginMs! > 0 ? "+" : ""}${timing.frameOriginMs!.toFixed(1)}`
    : null;
  return <div className="dr-timing">
    {hasFullExtrema ? (
      <dl className="dr-timing-grid">
        <div>
          <dt>{tr("worstTimingScore")}</dt>
          <dd>{formatValue(timing.worst!, "score", locale)}</dd>
        </div>
        <div>
          <dt>{tr("nominalTimingScore")}</dt>
          <dd>{formatValue(timing.score, "score", locale)}</dd>
        </div>
        <div>
          <dt>{tr("bestTimingScore")}</dt>
          <dd>{formatValue(timing.optimal!, "score", locale)}</dd>
        </div>
        <div>
          <dt>{tr("timingFramePlanScore", { ms: timing.advanceMs })}</dt>
          <dd>
            <span>{formatValue(timing.best, "score", locale)}</span>
            {planDelta !== 0 && (
              <em className="dr-timing-delta">{planDelta > 0 ? "+" : ""}{formatValue(planDelta, "score", locale)}</em>
            )}
          </dd>
        </div>
      </dl>
    ) : (
      <div className="dr-timing-summary">
        <div className="dr-timing-ceiling">
          <span>{tr("timingBest")}</span>
          <strong>{formatValue(timing.best, "score", locale)}</strong>
          {planDelta !== 0 && (
            <em className="dr-timing-delta">{planDelta > 0 ? "+" : ""}{formatValue(planDelta, "score", locale)}</em>
          )}
        </div>
        <span className="dr-timing-advance">
          <Icon name="fastRewind" className="h-4 w-4" />
          {tr("timingAdvance", { ms: timing.advanceMs })}
        </span>
      </div>
    )}
    {(timing.planIsOptimal !== undefined || formattedOrigin !== null) && (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {timing.planIsOptimal !== undefined && (
          <span
            className={`rounded-[2px] px-2 py-0.5 text-xs font-medium ${
              timing.planIsOptimal
                ? "bg-primary-light text-primary-text"
                : "bg-hover text-muted"
            }`}
          >
            {tr(timing.planIsOptimal ? "timingPlanOptimal" : "timingPlanSuboptimal")}
          </span>
        )}
        {formattedOrigin !== null && (
          <span className="tabular-nums text-muted">{tr("timingFrameOrigin", { ms: formattedOrigin })}</span>
        )}
      </div>
    )}
    {guideBlocked && (
      <p className="dr-muted mt-2 mb-0 text-xs">{tr("timingGuideUnavailable")}</p>
    )}
    {canGuide && (
      <details className="dr-timing-guide">
        <summary className="dr-timing-guide-summary interactive">
          <span>{tr("timingGuide")}</span>
          <span className="dr-timing-guide-right">
            <span className="dr-timing-advance">
              <Icon name="fastRewind" className="h-4 w-4" />
              {tr("timingAdvance", { ms: timing.advanceMs })}
            </span>
            <Icon name="chevronDown" className="dr-timing-guide-chevron h-4 w-4" />
          </span>
        </summary>
        <div className="dr-timing-guide-body">
          <div className="dr-timing-subhead">{tr("timingNotes")}</div>
          <ol className="dr-timing-windows">
            {windows.map((win, idx) => {
              const span = Math.max(1, win.endMs - win.startMs);
              const at = (ms: number) => `${Math.min(100, Math.max(0, ((ms - win.startMs) / span) * 100)).toFixed(2)}%`;
              const marked = new Set(win.steps.map(step => step.timeMs));
              const uniqueNotes = [...new Set(win.notes)];
              return (
                <li key={`${win.event}:${idx}`} className="dr-timing-window">
                  <div className="dr-timing-head">
                    <span className="dr-timing-member">
                      <CardFace id={win.member} catalog={catalog} locale={locale} />
                      <strong>{memberName(win.member)}</strong>
                    </span>
                    <span className="dr-timing-clock">{chartClock(win.startMs)} – {chartClock(win.endMs)}</span>
                  </div>
                  <div
                    className="dr-timing-strip"
                    role="img"
                    aria-label={win.steps.map(step => `${tr("timingStep", { step: step.step })} ${chartClock(step.timeMs)}`).join(", ")}
                  >
                    {uniqueNotes.map(ms => marked.has(ms) ? null : (
                      <span key={`n:${ms}`} className="dr-timing-note" style={{ insetInlineStart: at(ms) }} />
                    ))}
                    {win.steps.map(step => (
                      <span key={`s:${step.step}:${step.timeMs}`} className="dr-timing-step" data-row={step.step % 2} style={{ insetInlineStart: at(step.timeMs) }}>
                        <b>{step.step}</b>
                      </span>
                    ))}
                  </div>
                  <div className="dr-timing-table"><table className="dr-timing-steps">
                    <tbody>
                      {win.steps.map(step => {
                        const firstInput = step.inputTimesMs?.[0];
                        const firstNote = step.noteTimesMs?.[0] ?? step.timeMs;
                        const distinctInput = typeof firstInput === "number" && Math.abs(firstInput - firstNote) >= 0.5;
                        const primaryKind = step.inputKinds?.[0];
                        return (
                          <tr key={`${step.step}:${step.timeMs}`}>
                            <th scope="row">
                              <span className="dr-timing-badge">{step.step}</span>
                              {tr("timingStep", { step: step.step })}
                            </th>
                            <td className="dr-timing-time">
                              <span>{chartClock(firstNote)}</span>
                              {distinctInput && (
                                <small className="block text-[11px] text-muted">
                                  {tr("timingInputAt", { time: chartClock(firstInput) })}
                                </small>
                              )}
                            </td>
                            <td>
                              {primaryKind && primaryKind !== "hit" && (
                                <span className="dr-timing-chord me-1">{tr(inputKindKey(primaryKind))}</span>
                              )}
                              {step.notes > 1 ? <span className="dr-timing-chord">{tr("timingChord", { count: step.notes })}</span> : null}
                            </td>
                            <td className="dr-timing-gain">+{formatValue(step.gain, "score", locale)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></div>
                </li>
              );
            })}
          </ol>
          <p className="dr-muted">{tr("timingFirstNotes")}</p>
        </div>
      </details>
    )}
  </div>;
}

/** Collapsible Gekisou timing guide (`timeline.guide`) for the team's optimal order. */
function GekisoGuidePanel({ locale, guide, catalog }: { locale: AppLocale; guide: DeckGekisoGuide; catalog: BoxCatalog }) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const included = guide.actions.filter(act => act.included);
  if (!included.length) return null;
  const gain = typeof guide.best === "number" && typeof guide.score === "number" ? guide.best - guide.score : 0;
  const memberName = (id: number) => catalog.members.find(card => card.id === id)?.title ?? String(id);
  return (
    <details className="dr-timing-guide mt-2" data-testid="deck-gekiso-guide">
      <summary className="dr-timing-guide-summary interactive">
        <span>{tr("gekisoGuideTitle")}</span>
        <span className="dr-timing-guide-right">
          {gain > 0 && <em className="dr-timing-delta">+{formatValue(gain, "score", locale)}</em>}
          <span className="dr-timing-advance">{tr("gekisoGuideFrameRate", { hz: guide.frameRate })}</span>
          <Icon name="chevronDown" className="dr-timing-guide-chevron h-4 w-4" />
        </span>
      </summary>
      <div className="dr-timing-guide-body">
        <div className="dr-timing-table"><table className="dr-timing-steps">
          <tbody>
            {included.map((act, idx) => {
              const firstInput = act.inputTimesMs?.[0];
              const distinctInput = typeof firstInput === "number" && Math.abs(firstInput - act.timeMs) >= 0.5;
              const noteCount = act.noteIndices?.length ?? act.noteTimesMs?.length ?? 1;
              return (
                <tr key={`${act.kind}:${act.timeMs}:${idx}`}>
                  <th scope="row">
                    {typeof act.range === "number" && (
                      <span className="dr-timing-badge">{tr("gekisoGuideRange", { n: act.range + 1 })}</span>
                    )}
                    {typeof act.member === "number" ? memberName(act.member) : act.kind}
                  </th>
                  <td className="dr-timing-time">
                    <span>{chartClock(act.timeMs)}</span>
                    {distinctInput && (
                      <small className="block text-[11px] text-muted">
                        {tr("timingInputAt", { time: chartClock(firstInput) })}
                      </small>
                    )}
                  </td>
                  <td>
                    {noteCount > 1 ? <span className="dr-timing-chord">{tr("timingChord", { count: noteCount })}</span> : null}
                  </td>
                  <td className="dr-timing-gain">
                    {typeof act.gain === "number" && act.gain > 0 ? `+${formatValue(act.gain, "score", locale)}` : null}
                    {typeof act.comboGain === "number" && act.comboGain > 0 ? (
                      <small className="block text-[11px]">{tr("gekisoGuideComboGain", { n: act.comboGain })}</small>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
    </details>
  );
}

/** Where the lowest, median and highest order scores and their average lie on one scale. */
function OrderRange({ locale, min, median, max, mean }: { locale: AppLocale; min: number; median: number; max: number; mean: number | null }) {
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const span = max - min;
  const at = (value: number) => `${span > 0 ? Math.min(100, Math.max(0, (value - min) / span * 100)) : 50}%`;
  return <div className="dr-range">
    <div className="dr-range-track" aria-hidden="true">
      <span className="dr-range-median" style={{ left: at(median) }} />
      {mean !== null && <span className="dr-range-mean" style={{ left: at(mean) }} />}
    </div>
    <dl className="dr-range-labels">
      <div><dt>{tr("order.min")}</dt><dd>{formatValue(min, "score", locale)}</dd></div>
      {mean !== null && <div data-mean="true"><dt>{tr("orderAverage")}</dt><dd>{formatValue(mean, "score", locale)}</dd></div>}
      <div><dt>{tr("order.max")}</dt><dd>{formatValue(max, "score", locale)}</dd></div>
    </dl>
  </div>;
}

/** An order of skill activations as numbered card icons with the cards' names; the text form is its accessible name. */
function OrderSequence({ locale, order, catalog }: { locale: AppLocale; order: readonly number[]; catalog: BoxCatalog }) {
  const name = (id: number) => catalog.members.find(card => card.id === id)?.title ?? String(id);
  return <ol className="dr-sequence" aria-label={order.map(name).join(" → ")}>{order.map((id, index) => <li key={index}>
    <span className="dr-step" aria-hidden="true">{index + 1}</span><CardFace id={id} catalog={catalog} locale={locale} /><span className="dr-step-name" aria-hidden="true">{name(id)}</span>
  </li>)}</ol>;
}

function Issues(props: DeckResultProps & { answer: DeckAnswer }) {
  const { locale, answer, box, catalog, linked, busy } = props;
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.solver.${key}`, values);
  const field = (name: CardFieldName) => t(locale, `deckWorkspace.${name}`);
  const groups: DeckIssueGroups = groupIssues(answer, box);
  const editable = groups.cards.filter((entry): entry is typeof entry & { card: BoxCard } => entry.card !== null);
  const skillFields = SKILL_FIELDS.filter(name => editable.some(entry => entry.fields.includes(name)));
  const details = [...answer.missing, ...answer.errors];
  const linkedIssue = linked && (groups.cards.length > 0 || groups.player.length > 0);
  const statusNote = linkedIssue && answer.status === "invalid" && answer.errors.some(issue => issue.code === "unknown_id" && issue.path.startsWith("_player."))
    ? "invalidDataLinked" : `${answer.status}${linkedIssue ? "Linked" : ""}`;
  const playerIssues: { key: string; label: string; target: PlayerIssueFocus }[] = [
    ...(groups.vip.length ? [{ key: "vip", label: tr("vipMissing"), target: { area: "vip" as const } }] : []),
    ...groups.player.map(entry => ({
      key: entry.area,
      label: tr(`playerArea.${entry.area}`),
      target: { area: entry.area, ...(entry.fieldKey ? { fieldKey: entry.fieldKey } : {}) },
    })),
  ];
  return <div className="dr-result" data-state={answer.status}>
    <div className="dr-issues-head" role="status"><strong>{tr(`status.${answer.status}`)}</strong><p>{tr(`statusNote.${statusNote}`)}</p></div>
    {!linked && skillFields.map(name => <div className="dc-bulk-skills" key={name}><strong>{field(name)}</strong><div>
      {[1, 5].map(value => <Button variant="outlined" size="small" key={value} disabled={busy} onClick={() => props.onAnswerAll(editable.filter(entry => entry.fields.includes(name)).map(entry => entry.card.key), name, value)}>
        {t(locale, value === 1 ? "deckWorkspace.allLv1" : "deckWorkspace.allLv5")}</Button>)}</div></div>)}
    {groups.cards.length > 0 && <ul className="dr-issue-cards">{groups.cards.map(entry => <li key={`${entry.cardKind}:${entry.masterId}`}>
      {entry.card ? <BoxArtwork card={entry.card} catalog={catalog} locale={locale} square /> : <span className="dw-card-art dw-card-unknown">?</span>}
      <div><strong>{entry.card ? cardName(entry.card, catalog) : tr("unknownCard", { id: entry.masterId })}</strong>
        <small>{entry.fields.length ? entry.fields.map(field).join(" · ") : entry.issues[0]?.code}</small></div>
      {entry.card && !linked && <Button variant="text" size="small" disabled={busy} onClick={() => props.onEditCard(entry.card!.key, entry.fields)}>{tr("fill")}</Button>}
    </li>)}</ul>}
    {playerIssues.length > 0 && <ul className="dr-issue-players">{playerIssues.map(entry => <li key={entry.key}>
      <p>{entry.label}</p>
      <Button variant="text" size="small" disabled={busy} data-issue-area={entry.target.area} data-issue-field={entry.target.fieldKey ?? ""} onClick={() => props.onPlayer(entry.target)}>{tr("openPlayer")}</Button>
    </li>)}</ul>}
    {details.length > 0 && <details className="dr-issue-details"><summary>{tr("details")}</summary>
      <ul>{details.map((issue, index) => <li key={index}><code>{issue.path}</code> <code>{issue.code}</code> {issue.message}</li>)}</ul></details>}
  </div>;
}
