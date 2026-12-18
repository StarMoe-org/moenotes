"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Button from "@mui/material/Button";
import Slider from "@mui/material/Slider";
import { Icon } from "@/components/shared/icons";
import { DeckNumberField, DeckSegmented, DeckSelect, DeckSwitchRow } from "./DeckControls";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath, normalizePathname } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import type { CardViewModel } from "@/lib/cards/data";
import type { SupportCardViewModel } from "@/lib/support-cards/data";
import type { MusicViewModel } from "@/lib/music/data";
import { listForServer, type ServerFaceted } from "@/lib/servers/facets";
import { ContentServerProvider, useContentServer } from "@/lib/servers/use-content-server";
import { EMPTY_CARD_FILTERS, memberCardSubject, supportCardSubject, type CardFilterSubject } from "@/lib/filter/card-filter";
import { mergeBoxBackup, parseBox, type BoxCard, type BoxSaveLink, type CardBox, type CardFieldName, type CardKind } from "@/lib/box/model";
import { answerDeckFields } from "@/lib/box/deck-answers";
import { boxAccountJson, DeckAccountTablesError, gameSaveAccountJson } from "@/lib/deck/account-envelope";
import { CHALLENGE_POINT_COSTS, DECK_FRAME_RATES, DEFAULT_DECK_GOAL, DEFAULT_JUST_WINDOW_COVERAGE_PERCENT, EVENT_GOALS, EVERYDAY_GOALS, MAX_BOOST, MAX_GEKISO_INPUT_COUNT, RESULT_COUNT_CHOICES, challengeEventMusicType, computes, computesGoal, defaultDeckGoalInput, effectiveFrameRate, effectiveJustWindowPolicy, effectiveMinJustWindowMs, effectiveResultCount, eventHasChallengeSongs, eventHasTrySongs, goalGap, heldEvent,
  playsGekisou, readsAccuracy, effectiveAggregation, supportsFrameRate, tryEventMusicType, usesEventData, usesEventItemRewards, rewardLayoutOf, isChallengeInput, isGoalAvailableForEvent, isNetworkInput, isTryInput, isVenueAvailableForEvent, challengeRateRequest, reconcileGoalForEvent, recommendationRequest, solverGoalKind, supportsCrossSongMean, goalVenues, isEventPayoffGoal, type ChallengePointCost, type DeckEvent, type DeckFrameRate, type DeckGoal, type DeckGoalInput, type DeckJustWindowMode, type DeckVenue, type DeckArenaMusic } from "@/lib/deck/goals";
import { reconcileCardSelections, toggleLeaderSelection, toggleRequiredSelection } from "@/lib/deck/card-selection";
import { checkGekisoConstraintFeasibility } from "@/lib/deck/feasibility";
import { DEFAULT_ARENA_MAX_BASE_LOSS_PERCENT, DEFAULT_SONG_RULES, arenaPeriod, arenaSongMatchesBand, resolveArenaRule, type DeckArenaCatalog, type DeckArenaMode, type DeckArenaObjective, type DeckArenaRuleSource } from "@/lib/deck/arena";
import { mergeArenaPool } from "@/lib/deck/arena-pool";
import DeckArenaControls, { type DeckArenaSongEntry } from "./DeckArenaControls";
import DeckManualEventDialog, { DeckEventSourceControls, type DeckEventSourceMode, type NamedEntityOption } from "./DeckManualEventDialog";
import { buildManualEventEffects, extractManualEventTemplate, type ManualEventDraft } from "@/lib/deck/manual-event";
import { buildTheoreticalMaxBox } from "@/lib/deck/theoretical-box";
import { isVideoImportFile } from "@/lib/recognition/video";
import { displayUtcLabel, formatMasterDate, parseMasterDate } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { safeGetLocalStorage, safeRemoveLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";
import { EVENT_REWARDS, defaultRewardPlan } from "@/lib/deck/reward-mix";
import { challengeWorth } from "@/lib/deck/answer";
import { useDeckSolver } from "./use-deck-solver";
import { deckDataGap } from "@/lib/deck/data-coverage";
import { countActiveAdvancedSettings } from "@/lib/deck/config-mode";
import DeckResult, { type DeckRateBasis } from "./DeckResult";
import { useCardBoxView } from "@/components/box/use-card-box";
import BoxManager, { BoxArtwork, BoxCardEditor, cardTitle, cardSubtitle } from "@/components/box/BoxManager";
import PlayerStateManager from "@/components/box/PlayerStateManager";
import MusicSelectDialog from "@/components/music/MusicSelectDialog";
import { type MusicDifficulty, MUSIC_DIFFICULTIES } from "@/lib/music/difficulty";
import DeckComposer from "./DeckComposer";
import DeckEngineNotice, { deckSourceTree, OPEN_DECK_LIBRARY_URL } from "./DeckEngineNotice";
import DeckGoalConditions from "./DeckGoalConditions";
import DeckRewardMix from "./DeckRewardMix";
import DeckObjective from "./DeckObjective";
import Modal from "@/components/shared/Modal";
import CardFilters, { useCardFilters } from "@/components/shared/CardFilters";
import type { PlayerFieldCatalogue } from "@/lib/box/player-catalog";
import type { PlayerIssueFocus } from "@/lib/box/player-profile-view";
import { getCardBoxSession } from "@/lib/box/session";
import { mergeRecognizedBox, type RecognitionSourceStamp } from "@/lib/recognition/protocol";
import ScreenshotImport from "@/components/box/ScreenshotImport";
import { createRecognitionContext } from "@/lib/recognition/catalogue";
import CardBoxGuide from "@/components/box/CardBoxGuide";
import CollectionIcon from "@/components/box/CollectionIcon";
import CollectionActionMenu from "@/components/box/CollectionActionMenu";
import { MemberSquareArtwork } from "@/components/shared/CardSquareArtwork";
import { gameSaveServer } from "@/config/account";
import { GAME_SERVERS } from "@/config/servers";
import type { GameSaveMeta } from "@/lib/account/game-saves";
import type { GameSaveTables } from "@/lib/box/game-save";
import { defaultGameSave, fetchGameSave, forgetLoadedGameSave, keepGameSave, type LoadedGameSave } from "@/lib/box/game-save-source";
import { loadGameAccounts } from "@/lib/account/game-accounts";
import { pruneCachedGameSaves } from "@/lib/box/save-cache";
import { readLocalBox } from "@/lib/box/store";
import { GameSaveBanner, GameSaveHint, GameSavePicker, StarMoeBoxSaveNotice } from "@/components/box/GameSave";
import { useGameSaveList } from "@/components/box/use-game-save";
import CloudBoxPanel from "@/components/box/CloudBoxPanel";

export interface DeckWorkspaceProps {
  locale: AppLocale; page: "deck" | "box"; servers: GameServer[];
  members: ServerFaceted<CardViewModel>[]; snaps: ServerFaceted<SupportCardViewModel>[]; songs: ServerFaceted<MusicViewModel>[];
  playerCatalogues?: readonly PlayerFieldCatalogue[];
  recognitionSources?: readonly RecognitionSourceStamp[];
  /** Per server, the Master subset a linked game save is read with. */
  saveTables?: readonly GameSaveTables[];
  /** Per server, the events that offer event goals. */
  deckEvents?: readonly { server: GameServer; events: readonly DeckEvent[] }[];
  deckArenas?: readonly { server: GameServer; songs: readonly DeckArenaMusic[]; catalog?: DeckArenaCatalog }[];
}
const GOAL_STORAGE_KEY = "moenotes.deck.goal";
const CONFIG_MODE_STORAGE_KEY = "moenotes.deck.configMode";
type DeckConfigMode = "basic" | "advanced";
function readStoredConfigMode(): DeckConfigMode {
  return safeGetLocalStorage(CONFIG_MODE_STORAGE_KEY) === "advanced" ? "advanced" : "basic";
}
/** Set per server after the user unlinks the uploaded save: the Box then keeps its own facts until a save is linked again. */
const OWN_FACTS_KEY = "moenotes.box.own-facts";
/** One automatic save action, keyed by the listed version it acts on. */
interface AutoAttempt { key: string; tries: number; running: boolean }
function startAttempt(slot: { current: AutoAttempt | null }, key: string): AutoAttempt | null {
  const attempt = slot.current?.key === key ? slot.current : { key, tries: 0, running: false };
  if (attempt.running || attempt.tries >= 2) return null;
  attempt.running = true; attempt.tries++;
  slot.current = attempt;
  return attempt;
}
function finishAttempt(attempt: AutoAttempt, done: boolean): void {
  attempt.running = false;
  if (done) attempt.tries = 2;
}
const GOAL_ICONS: Readonly<Record<DeckGoal, string>> = {
  challenge: "M5 21V4m0 0h11l-2 4 2 4H5", challengePoints: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v10m-3-5h6", eventPoints: "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z", eventItems: "M4 8h16v12H4zM2 4h20v4H2zM12 4v16",
  mission: "M4 4h16v16H4zM8 12l3 3 5-6", arena: "M4 20V8l8-5 8 5v12M8 20v-8h8v8", skip: "m4 4 12 8-12 8V4Zm16 0v16", challengeSkip: "m4 4 12 8-12 8V4Zm16 0v16",
  try: "M12 3l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4Z", trySkip: "m4 4 12 8-12 8V4Zm16 0v16",
  battle: "M4 19 19 4M9 4h10v10", free: "m8 4 12 8-12 8V4Z", power: "m12 3 9 9-9 9-9-9 9-9Z",
};
/** The goal card of the three event rewards; the reward plan chooses which of them is the goal. */
const REWARDS_CARD = "eventRewards";
/** A box card of the restriction list with the catalogue facts the shared card filters read. */
type ConstraintEntry = { card: BoxCard; subject: CardFilterSubject };
const describeConstraint = (entry: ConstraintEntry) => entry.subject;
function readStoredGoal(): DeckGoal {
  const value = safeGetLocalStorage(GOAL_STORAGE_KEY);
  return value && ([...EVENT_GOALS, ...EVERYDAY_GOALS] as string[]).includes(value) ? value as DeckGoal : DEFAULT_DECK_GOAL;
}
function DeckWorkspace(props: DeckWorkspaceProps) {
  const { locale, servers } = props;
  const timeZone = useDisplayTimeZone();
  const [page, setPage] = useState(props.page);
  const href = (id: string) => localizePath(getRoutePathById(id), locale);
  const tr = (key: string, values?: Record<string, string | number>) => t(locale, `deckWorkspace.${key}`, values);
  const server = useContentServer(locale, servers);
  const playerCatalogue = props.playerCatalogues?.find(value => value.server === server) ?? null;
  const saveTables = props.saveTables?.find(value => value.server === server) ?? null;
  /** What the page shows (`box`): the stored Box, or while a save is linked, the Box the save describes. */
  const { storage, linkedSave, derivation, box } = useCardBoxView(server, saveTables, playerCatalogue);
  const { busy, mode } = storage;
  /** The stored Box: every write starts from it. */
  const stored = storage.box;
  const members = useMemo(() => listForServer(props.members, server), [props.members, server]);
  const snaps = useMemo(() => listForServer(props.snaps, server), [props.snaps, server]);
  const songs = useMemo(() => listForServer(props.songs, server), [props.songs, server]);
  const catalog = useMemo(() => ({ members, snaps }), [members, snaps]);
  const saveList = useGameSaveList(server);
  const linked = !!stored?.save;
  const [savePicker, setSavePicker] = useState(false);
  const ownFactsKey = `${OWN_FACTS_KEY}.${server}`;
  /** Null until read. While false, a signed-in Box reads the account's uploaded save. */
  const [ownFacts, setOwnFacts] = useState<boolean | null>(null);
  useEffect(() => { setOwnFacts(safeGetLocalStorage(ownFactsKey) === "1"); }, [ownFactsKey]);
  const rawRecognitionSource = props.recognitionSources?.find(value => value.server === server);
  const recognition = useMemo(() => {
    if (!rawRecognitionSource) return { context: undefined, issue: "Master source stamp is unavailable" };
    try { return { context: createRecognitionContext(rawRecognitionSource, catalog), issue: "" }; }
    catch (error) { return { context: undefined, issue: error instanceof Error ? error.message : "Invalid card catalogue" }; }
  }, [rawRecognitionSource, catalog]);
  const [goalInput, setGoalInput] = useState<DeckGoalInput>(() => defaultDeckGoalInput());
  const [configMode, setConfigMode] = useState<DeckConfigMode>("basic");
  const isAdvancedMode = configMode === "advanced";
  const updateGoal = (patch: Partial<DeckGoalInput>) => setGoalInput(previous => ({ ...previous, ...patch }));
  const selectConfigMode = (nextMode: DeckConfigMode) => {
    setConfigMode(nextMode);
    safeSetLocalStorage(CONFIG_MODE_STORAGE_KEY, nextMode);
  };
  useEffect(() => {
    setConfigMode(readStoredConfigMode());
    const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    if (params?.get("goal") === "arena") {
      updateGoal({ goal: "arena", venue: "arenaLive" });
      const league = Number(params.get("league"));
      if (Number.isInteger(league) && league > 0) setArenaLeagueId(league);
      if (params.get("source") === "custom") {
        setUserArenaSource("custom");
        const band = Number(params.get("band"));
        const attr = Number(params.get("attr"));
        const m1 = Number(params.get("m1"));
        const m2 = Number(params.get("m2"));
        const m3 = Number(params.get("m3"));
        if (Number.isInteger(band) && band >= 1 && band <= 5) setArenaCustomBandId(band);
        if (Number.isInteger(attr) && ((attr >= 0 && attr <= 5) || attr === 99)) setArenaCustomMusicType(attr);
        if ([m1, m2, m3].every((m) => Number.isInteger(m) && m >= 0 && m <= 3)) {
          setArenaCustomMissions([m1, m2, m3]);
        }
      } else {
        setUserArenaSource("auto");
      }
      return;
    }
    updateGoal({ goal: readStoredGoal() });
  }, []);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const serverEvents = useMemo(
    () => props.deckEvents?.find(value => value.server === server)?.events ?? [],
    [props.deckEvents, server],
  );
  const liveHeldEvent = useMemo(
    () => heldEvent(serverEvents, now, parseMasterDate),
    [serverEvents, now],
  );
  const customEventTemplates = useMemo(
    () =>
      [...serverEvents]
        .sort((a, b) => b.id - a.id)
        .flatMap((item) => {
          const template = extractManualEventTemplate(item);
          return template ? [{ event: item, template }] : [];
        }),
    [serverEvents],
  );
  const [eventSourceMode, setEventSourceMode] = useState<DeckEventSourceMode>("auto");
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [customEventDraft, setCustomEventDraft] = useState<ManualEventDraft | null>(null);
  const [customEventModalOpen, setCustomEventModalOpen] = useState(false);
  const [theoreticalMode, setTheoreticalMode] = useState(false);

  const activeCustomTemplate = useMemo(
    () =>
      customEventTemplates.find(
        (entry) => entry.event.id === (customEventDraft?.templateEventId ?? selectedEventId ?? liveHeldEvent?.id),
      ) ??
      customEventTemplates[0] ??
      null,
    [customEventTemplates, customEventDraft?.templateEventId, selectedEventId, liveHeldEvent?.id],
  );

  const effectiveCustomDraft = useMemo<ManualEventDraft | null>(() => {
    if (!activeCustomTemplate) return null;
    if (customEventDraft && customEventDraft.templateEventId === activeCustomTemplate.event.id) {
      return customEventDraft;
    }
    return activeCustomTemplate.template.defaultDraft;
  }, [activeCustomTemplate, customEventDraft]);

  const rawEvent = useMemo(() => {
    if (eventSourceMode === "auto") return liveHeldEvent;
    if (eventSourceMode === "custom") return activeCustomTemplate?.event ?? null;
    const sorted = [...serverEvents].sort((a, b) => b.id - a.id);
    return sorted.find((item) => item.id === selectedEventId) ?? liveHeldEvent ?? sorted[0] ?? null;
  }, [eventSourceMode, liveHeldEvent, activeCustomTemplate, serverEvents, selectedEventId]);

  const solver = useDeckSolver(server, page === "deck");
  const engine = solver.engine;
  const engineModel = engine.status === "ready" ? engine.runtime.engine.model : null;
  const ournotes = engineModel?.name === "ournotes-deck";
  const capabilities = engine.status === "ready" ? engine.capabilities : null;
  const canCustomEvent = !capabilities || capabilities.manualEventBonuses === true;

  const customEventEffects = useMemo(
    () =>
      eventSourceMode === "custom" && canCustomEvent && activeCustomTemplate && effectiveCustomDraft
        ? buildManualEventEffects(activeCustomTemplate.template, effectiveCustomDraft)
        : undefined,
    [eventSourceMode, canCustomEvent, activeCustomTemplate, effectiveCustomDraft],
  );
  const event = useMemo(
    () => (rawEvent && customEventEffects !== undefined ? { ...rawEvent, challengeMusics: [], tryMusics: [] } : rawEvent),
    [rawEvent, customEventEffects],
  );
  const hasChallengeSongs = eventHasChallengeSongs(event);
  const hasTrySongs = eventHasTrySongs(event);
  useEffect(() => {
    const patch = reconcileGoalForEvent(goalInput, event);
    if (patch) updateGoal(patch);
  }, [event, goalInput.goal, goalInput.venue]);
  const isManualEventActive = eventSourceMode !== "auto" && event !== null;

  const theoreticalBox = useMemo(() => {
    if (!theoreticalMode) return null;
    return buildTheoreticalMaxBox(box, server, catalog, saveTables);
  }, [theoreticalMode, box, server, catalog, saveTables]);

  const activeBox = theoreticalBox ?? box;
  const [excluded, setExcluded] = useState<string[]>([]);
  const [required, setRequired] = useState<string[]>([]);
  const [leaderKey, setLeaderKey] = useState<string | null>(null);
  const [noSnaps, setNoSnaps] = useState(false);
  const [minMissionMembers, setMinMissionMembers] = useState<[number, number, number]>([0, 0, 0]);
  const prevActiveBoxCardsRef = useRef<readonly BoxCard[]>([]);
  useEffect(() => {
    const prevCards = prevActiveBoxCardsRef.current;
    const nextCards = activeBox?.cards ?? [];
    prevActiveBoxCardsRef.current = nextCards;
    if (!prevCards.length) return;
    if (!required.length && !excluded.length && !leaderKey) return;
    const reconciled = reconcileCardSelections(prevCards, activeBox, {
      required: new Set(required),
      excluded: new Set(excluded),
      leaderKey,
    });
    const nextReq = [...reconciled.required];
    const nextExc = [...reconciled.excluded];
    if (nextReq.length !== required.length || nextReq.some((k, i) => k !== required[i])) {
      setRequired(nextReq);
    }
    if (nextExc.length !== excluded.length || nextExc.some((k, i) => k !== excluded[i])) {
      setExcluded(nextExc);
    }
    if (reconciled.leaderKey !== leaderKey) {
      setLeaderKey(reconciled.leaderKey);
    }
  }, [activeBox, required, excluded, leaderKey]);
  const [userArenaSource, setUserArenaSource] = useState<DeckArenaRuleSource | null>(null);
  const [arenaLeagueId, setArenaLeagueId] = useState<number>(1);
  const [arenaCustomBandId, setArenaCustomBandId] = useState<number>(1);
  const [arenaCustomMusicType, setArenaCustomMusicType] = useState<number>(0);
  const [arenaCustomMissions, setArenaCustomMissions] = useState<[number, number, number]>([0, 0, 0]);
  const [arenaMode, setArenaMode] = useState<DeckArenaMode>("shared");
  const [arenaObjective, setArenaObjective] = useState<DeckArenaObjective>("score");
  const [arenaMaxBaseLossPercent, setArenaMaxBaseLossPercent] = useState<number>(DEFAULT_ARENA_MAX_BASE_LOSS_PERCENT);
  const [arenaPool, setArenaPool] = useState<DeckArenaSongEntry[]>([]);
  const [touchedChallengeAttrEventId, setTouchedChallengeAttrEventId] = useState<number | null>(null);
  const [arenaPickerOpen, setArenaPickerOpen] = useState(false);
  const [setup, setSetup] = useState(false);
  const [management, setManagement] = useState(false);
  const [addCardsOnOpen, setAddCardsOnOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [constraintsOpen, setConstraintsOpen] = useState(false);
  const [constraintFilter, setConstraintFilter] = useState<"all" | "required" | "excluded">("all");
  const [constraintKind, setConstraintKind] = useState<CardKind>("member");
  const [songPicker, setSongPicker] = useState(false);
  const [playerSettings, setPlayerSettings] = useState(false);
  const [playerFocus, setPlayerFocus] = useState<PlayerIssueFocus | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [pendingScreenshots, setPendingScreenshots] = useState<readonly File[]>([]);
  const [draggingScreenshots, setDraggingScreenshots] = useState(false);
  const [backupError, setBackupError] = useState(false);
  const emptyBackup = useRef<HTMLInputElement>(null);
  const [editingCard, setEditingCard] = useState<{ key: string; fields: readonly CardFieldName[] } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [choice, setChoice] = useState<"local" | "temporary">("local");
  const [runError, setRunError] = useState("");
  /** The challenge live that rated challenge points for the shown run. */
  const [rateBasis, setRateBasis] = useState<DeckRateBasis | null>(null);
  const teamPanel = useRef<HTMLDivElement>(null);
  const ownedMembers = activeBox?.cards.filter(card => card.kind === "member") ?? [];
  const ownedSnaps = activeBox?.cards.filter(card => card.kind === "snap") ?? [];
  // Keep the stored objective preference while using the selected scene's effective objective.
  const goal = goalInput.goal;
  const serverArenaData = props.deckArenas?.find(row => row.server === server);
  const arenas = serverArenaData?.songs ?? [];
  const arenaCatalog = serverArenaData?.catalog ?? null;
  const isArena = solverGoalKind(goalInput) === "arenaLive";
  const useModernArena = isArena && !!arenaCatalog?.leagues.length && (!capabilities || capabilities.arenaRules === true);
  const missingArenaRules = isArena && ournotes && !useModernArena;
  const validLeagueId = arenaCatalog?.leagues.some(l => l.id === arenaLeagueId) ? arenaLeagueId : (arenaCatalog?.leagues[0]?.id ?? 1);
  const autoArenaPeriod = useMemo(() => arenaPeriod(arenaCatalog, validLeagueId, now), [arenaCatalog, validLeagueId, now]);
  const arenaRuleSource: DeckArenaRuleSource = userArenaSource ?? (autoArenaPeriod.season && autoArenaPeriod.regulation ? "auto" : "custom");
  const effectiveArenaMode: DeckArenaMode = isEventPayoffGoal(goal) ? "individual" : arenaMode;
  const canArenaSections = !isEventPayoffGoal(goal) && (!capabilities || capabilities.arenaSections === true);
  const effectiveArenaObjective: DeckArenaObjective = canArenaSections ? arenaObjective : "score";
  const resolvedArena = useMemo(() => useModernArena ? resolveArenaRule({
    catalog: arenaCatalog,
    ruleSource: arenaRuleSource,
    leagueId: validLeagueId,
    customBandId: arenaCustomBandId,
    customMusicType: arenaCustomMusicType,
    customMissions: arenaCustomMissions,
    mode: effectiveArenaMode,
    objective: effectiveArenaObjective,
    maxBaseLossPercent: arenaMaxBaseLossPercent,
    now,
  }) : null, [useModernArena, arenaCatalog, arenaRuleSource, validLeagueId, arenaCustomBandId, arenaCustomMusicType, arenaCustomMissions, effectiveArenaMode, effectiveArenaObjective, arenaMaxBaseLossPercent, now]);
  useEffect(() => {
    const nextAt = resolvedArena?.period.nextAt;
    if (!nextAt || nextAt <= now) return;
    const delay = Math.min(2_147_483_647, Math.max(250, nextAt - Date.now() + 50));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [resolvedArena?.period.nextAt, now]);
  const activeArenaBandId = resolvedArena?.rule?.bandId ?? null;
  const bandNames = useMemo(() => {
    const map = new Map<number, string>();
    for (const card of members) if (card.bandId && card.bandName && !map.has(card.bandId)) map.set(card.bandId, card.bandName);
    for (const song of songs) if (song.bandId && song.bandName && !map.has(song.bandId)) map.set(song.bandId, song.bandName);
    return map;
  }, [members, songs]);
  const eventBandOptions = useMemo<NamedEntityOption[]>(
    () => [...bandNames.entries()].sort((a, b) => a[0] - b[0]).map(([id, name]) => ({ id, name })),
    [bandNames],
  );
  const eventCharacterOptions = useMemo<NamedEntityOption[]>(() => {
    const map = new Map<number, string>();
    for (const card of members) {
      if (card.characterId && card.characterName && !map.has(card.characterId)) {
        map.set(card.characterId, card.characterName);
      }
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([id, name]) => ({ id, name }));
  }, [members]);
  const arenaEligibleSongs = useMemo(
    () => (activeArenaBandId === null ? [] : songs.filter(song => arenaSongMatchesBand(song, activeArenaBandId, now))),
    [songs, activeArenaBandId, now],
  );
  const filteredArenaPool = useMemo(() => {
    if (!useModernArena) return [];
    const allowed = new Set(arenaEligibleSongs.map(song => song.id));
    const list = arenaPool.filter(entry => allowed.has(entry.musicId));
    if (isEventPayoffGoal(goal)) return list.slice(0, 1);
    return effectiveArenaMode === "shared" ? list.slice(0, 5) : list;
  }, [useModernArena, arenaEligibleSongs, arenaPool, goal, effectiveArenaMode]);
  /** Edits only see `filteredArenaPool`; the entries another band, rule, mode or goal hides stay in the pool. */
  const changeArenaPool = (next: DeckArenaSongEntry[]) => setArenaPool(previous => mergeArenaPool(next, previous, filteredArenaPool));
  const canAllSongs = !!capabilities?.crossSong && goal !== "power" && !missingArenaRules && !(useModernArena && effectiveArenaMode === "shared");
  const challengeAutoMusicType = useMemo(() => {
    if (!capabilities?.songRules || !event) return 0;
    if (touchedChallengeAttrEventId === event.id) return 0;
    if ((goalInput.songRules?.musicType ?? 0) !== 0) return 0;
    if (isChallengeInput(goalInput)) {
      const chosen = goalInput.challengeMusicId !== null
        ? event.challengeMusics.find(row => row.id === goalInput.challengeMusicId)
        : undefined;
      const direct = chosen?.musicType;
      if (typeof direct === "number" && ((direct >= 1 && direct <= 5) || direct === 99)) return direct;
      return challengeEventMusicType(event);
    }
    if (isTryInput(goalInput)) {
      const chosen = goalInput.tryMusicId != null
        ? event.tryMusics?.find(row => row.id === goalInput.tryMusicId)
        : undefined;
      const direct = chosen?.musicType;
      if (typeof direct === "number" && ((direct >= 1 && direct <= 5) || direct === 99)) return direct;
      return tryEventMusicType(event);
    }
    return 0;
  }, [capabilities?.songRules, event, goalInput, touchedChallengeAttrEventId]);
  const effectiveSongRules = challengeAutoMusicType !== 0
    ? { musicType: challengeAutoMusicType, missions: (goalInput.songRules ?? DEFAULT_SONG_RULES).missions }
    : goalInput.songRules;
  const effectiveInput: DeckGoalInput = {
    ...goalInput,
    ...(effectiveSongRules !== undefined ? { songRules: effectiveSongRules } : {}),
    allSongs: !!goalInput.allSongs && solver.engine.status === "ready" && canAllSongs,
    aggregation: useModernArena && (effectiveArenaMode === "shared" || effectiveArenaObjective === "sections") ? "expected" : effectiveAggregation(goalInput),
    ...(useModernArena ? {
      arenaRule: resolvedArena?.rule ?? null,
      arenaSongEntries: filteredArenaPool,
      ...(filteredArenaPool.length === 1 ? { musicId: filteredArenaPool[0]!.musicId, difficulty: filteredArenaPool[0]!.difficulty } : {}),
    } : missingArenaRules ? { arenaRule: null } : {}),
  };
  const scopeCatalog = solver.engine.status === "ready" ? solver.engine.catalog : null;
  const scopeKind = solverGoalKind(effectiveInput);
  const allOverriddenNonLuck = effectiveInput.songRules?.missions.every(m => m === 1 || m === 3) ?? false;
  const eligibleSongs = scopeCatalog?.musics.filter(song =>
    song.difficulties.includes(effectiveInput.difficulty)
    && (!playsGekisou(effectiveInput) || scopeKind === "arenaLive" || allOverriddenNonLuck || song.hasLuck !== null),
  ) ?? [];
  const eligibleIds = new Set(eligibleSongs.map(song => song.id));
  const arenaEligibleIdSet = new Set(arenaEligibleSongs.map(song => song.id));
  const songScope = effectiveInput.allSongs ? scopeKind === "arenaLive"
    ? (useModernArena
      ? { field: "musicIds" as const, ids: eligibleSongs.filter(song => arenaEligibleIdSet.has(song.id)).map(song => song.id) }
      : { field: "arenaMusicIds" as const, ids: scopeCatalog?.arenaMusics.filter(song => eligibleIds.has(song.musicId)).map(song => song.id) ?? [] })
    : isChallengeInput(effectiveInput) ? { field: "challengeMusicIds" as const, ids: scopeCatalog?.challengeMusics.filter(song => song.eventId === event?.id && eligibleIds.has(song.musicId)).map(song => song.id) ?? [] }
    : isTryInput(effectiveInput) ? { field: "tryMusicIds" as const, ids: (scopeCatalog?.tryMusics ?? []).filter(song => song.eventId === event?.id && eligibleIds.has(song.musicId)).map(song => song.id) }
    : { field: "musicIds" as const, ids: eligibleSongs.map(song => song.id) } : undefined;
  const gap = songScope && !songScope.ids.length ? "song" : goalGap(effectiveInput, event);
  const dataGap = solver.engine.status === "ready" ? deckDataGap(effectiveInput, event, solver.engine.catalog,
    arenas, capabilities) : null;
  const supported = capabilities ? computes(capabilities, effectiveInput) : !usesEventItemRewards(effectiveInput) && !rewardLayoutOf(effectiveInput) && effectiveInput.aggregation === "expected";
  const memberBandById = useMemo(() => new Map(members.map(card => [String(card.id), card.bandId])), [members]);
  const idsOf = (keys: readonly string[], kind: CardKind, filterArenaBand = false) => keys.flatMap(key => {
    const card = activeBox?.cards.find(item => item.key === key && item.kind === kind);
    if (!card?.identity.value) return [];
    if (filterArenaBand && activeArenaBandId !== null && memberBandById.get(card.identity.value) !== activeArenaBandId) return [];
    return [card.identity.value];
  });
  const resolvedLeaderId = leaderKey ? idsOf([leaderKey], "member", useModernArena)[0] ?? null : null;
  const isGekisouInput = playsGekisou(effectiveInput);
  const constraints = {
    leader: resolvedLeaderId,
    includeMembers: idsOf(required, "member", useModernArena),
    includeSnaps: noSnaps ? [] : idsOf(required, "snap"),
    excludeMembers: idsOf(excluded, "member"),
    excludeSnaps: idsOf(excluded, "snap"),
    noSnaps,
    ...(isGekisouInput && minMissionMembers.some(v => v > 0) ? { minMissionMembers } : {}),
  };
  const feasibilityMemberCatalog = useMemo(
    () => new Map(members.map(card => [
      card.id,
      {
        id: card.id,
        characterId: card.characterId,
        ...(typeof card.gekisouMissionType === "number" ? { gekisouMissionType: card.gekisouMissionType } : {}),
      },
    ])),
    [members],
  );
  const feasibilityIssue = useMemo(() => {
    if (!isGekisouInput) return null;
    const minCombo = effectiveInput.minComboBonus;
    const minJust = effectiveMinJustWindowMs(effectiveInput);
    const justPolicy = effectiveJustWindowPolicy(effectiveInput);
    const manualLuck = effectiveInput.luckSamplingMode === "manual" ? effectiveInput.luckSamples : undefined;
    return checkGekisoConstraintFeasibility({
      box: activeBox,
      memberCatalog: feasibilityMemberCatalog,
      constraints: {
        includeMembers: constraints.includeMembers,
        excludeMembers: constraints.excludeMembers,
        leader: constraints.leader,
        minMissionMembers,
      },
      ...(minCombo !== undefined ? { minComboBonus: minCombo } : {}),
      ...(manualLuck !== undefined ? { luckSamples: manualLuck } : {}),
      ...(minJust > 0 ? { minJustWindowMs: minJust } : {}),
      ...(justPolicy ? { justWindowPolicy: justPolicy } : {}),
    });
  }, [isGekisouInput, effectiveInput, activeBox, feasibilityMemberCatalog, constraints.includeMembers, constraints.excludeMembers, constraints.leader, minMissionMembers]);
  /** The kind the restriction list shows: one at a time, since members and Snaps rate on different rarity scales. */
  const shownConstraintKind: CardKind = ownedMembers.length && ownedSnaps.length ? constraintKind : ownedMembers.length ? "member" : "snap";
  const constraintEntries = useMemo<ConstraintEntry[]>(() => {
    const memberById = new Map(members.map(card => [String(card.id), card]));
    const snapById = new Map(snaps.map(card => [String(card.id), card]));
    return (activeBox?.cards ?? []).filter(card => card.kind === shownConstraintKind).map(card => {
      const id = card.identity.value ?? "";
      const member = card.kind === "member" ? memberById.get(id) : undefined;
      const snap = card.kind === "snap" ? snapById.get(id) : undefined;
      const known = member ? memberCardSubject(member) : snap ? supportCardSubject(snap) : null;
      // Unidentified cards keep rarity 0, so they show only while no rarity, attribute or band is chosen.
      const subject = known ?? { id: 0, title: cardTitle(card, catalog), rarity: 0, cardType: 0, bandId: 0, bandName: "", characters: [], searchText: "" };
      return { card, subject: { ...subject, searchText: `${subject.searchText} ${cardTitle(card, catalog)} ${cardSubtitle(card, catalog)} ${id}` } };
    });
  }, [activeBox, members, snaps, catalog, shownConstraintKind]);
  // The all / required / excluded tab narrows the list without changing the filter options it offers.
  const matchConstraintScope = useCallback((entry: ConstraintEntry) => constraintFilter === "all"
    || (constraintFilter === "required" ? required.includes(entry.card.key) || leaderKey === entry.card.key : excluded.includes(entry.card.key)), [constraintFilter, required, leaderKey, excluded]);
  const constraintCards = useCardFilters(constraintEntries, locale, "deck-constraints", describeConstraint, { match: matchConstraintScope });
  const { setFilters: setConstraintCardFilters } = constraintCards;
  // Rarity scales and bands differ between members and Snaps: whenever the shown kind changes (picked, or the box lost
  // the other kind), start from no filters but keep the search, so no filter stays on without its chip.
  useEffect(() => { setConstraintCardFilters(current => ({ ...EMPTY_CARD_FILTERS, query: current.query })); }, [shownConstraintKind, setConstraintCardFilters]);
  const runKey = JSON.stringify([
    server,
    activeBox?.id,
    activeBox?.revision,
    theoreticalMode,
    stored?.save?.sha256 ?? null,
    solver.engine.status === "ready" ? solver.engine.datasetId : null,
    effectiveInput,
    constraints,
    event?.id ?? null,
    isManualEventActive,
    customEventEffects ?? null,
  ]);
  const job = solver.job;
  const stale = job.status !== "idle" && job.status !== "running" && job.key !== runKey;
  function switchToEventGoal(forCustom = false) {
    if (goal === "power") {
      updateGoal({ eventParameter: true });
      return;
    }
    const allowChallenge = !forCustom && hasChallengeSongs;
    const allowTry = !forCustom && hasTrySongs;
    const nextVenue = goal === "battle"
      ? "battleLive"
      : goal === "mission"
        ? "missionLive"
        : goal === "arena"
          ? "arenaLive"
          : goal === "skip"
            ? "skip"
            : allowChallenge && goal === "challenge"
              ? "challengeLive"
              : allowChallenge && goal === "challengeSkip"
                ? "challengeSkip"
                : allowTry && goal === "try"
                  ? "tryLive"
                  : allowTry && goal === "trySkip"
                    ? "trySkip"
                    : "freeLive";
    updateGoal({ goal: "eventPoints", venue: nextVenue });
    safeSetLocalStorage(GOAL_STORAGE_KEY, "eventPoints");
  }
  function runSolver() {
    setRunError("");
    if (solver.engine.status !== "ready" || !activeBox || gap || dataGap || !supported) return;
    try {
      const target = { datasetId: solver.engine.datasetId, server: gameSaveServer(server) };
      let accountJson: string;
      if (!theoreticalMode && stored?.save) {
        if (linkedSave.state.status !== "ready") throw new Error(tr("solver.saveNotReady"));
        accountJson = gameSaveAccountJson(target, stored, linkedSave.state.save);
      } else {
        if (!saveTables) throw new Error(tr("solver.tablesUnavailable"));
        accountJson = boxAccountJson(target, activeBox, saveTables, { fallbackBandItems: true });
      }
      const context = {
        event,
        now: Date.now(),
        constraints,
        manualEvent: isManualEventActive,
        ...(customEventEffects !== undefined ? { eventEffects: customEventEffects } : {}),
      };
      const cost = effectiveInput.challengePoints;
      const rate = challengeRateRequest(effectiveInput, context);
      setRateBasis(rate === null ? null : { song: songs.find(item => item.id === event?.challengeMusics.find(row => row.id === effectiveInput.challengeMusicId)?.musicId)?.title ?? String(effectiveInput.challengeMusicId),
        difficulty: effectiveInput.rateDifficulty, cost });
      solver.run(runKey, accountJson, { rate, request: answer => {
        if (!answer) return recommendationRequest(effectiveInput, context, { ...(songScope ? { songScope } : {}) });
        const worth = challengeWorth(answer, cost);
        return worth ? recommendationRequest(effectiveInput, context, { worth, ...(songScope ? { songScope } : {}) }) : null;
      } }, undefined, undefined, effectiveInput.timeLimit);
      requestAnimationFrame(() => teamPanel.current?.closest<HTMLElement>(".dc-team")?.scrollIntoView({ block: "start", behavior: "smooth" }));
    } catch (error) {
      // A known level the page's save tables cannot encode is a data-version problem, not a Box answer to fill.
      if (error instanceof DeckAccountTablesError) {
        setRunError(tr(error.problem === "stale" ? "solver.tablesStale" : "solver.tablesLevelMissing"));
        return;
      }
      setRunError(error instanceof Error ? error.message : String(error));
    }
  }
  async function answerAll(keys: string[], name: CardFieldName, value: number) {
    if (!stored || linked) return;
    await storage.commit(answerDeckFields(stored, keys, name, value, {}));
  }
  function changePage(event: MouseEvent<HTMLAnchorElement>, next: "deck" | "box") {
    if (mode !== "temporary" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); setPage(next); window.history.pushState(null, "", href(next === "box" ? "card-box" : "deck"));
  }
  function openConstraints() { setConstraintsOpen(true); }
  useEffect(() => {
    const back = () => setPage(normalizePathname(window.location.pathname) === href("card-box") ? "box" : "deck");
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [locale]);
  useEffect(() => { setExcluded([]); setRequired([]); setLeaderKey(null); setNoSnaps(false); setMinMissionMembers([0, 0, 0]); setUserArenaSource(null); setArenaLeagueId(1); setArenaCustomBandId(1); setArenaCustomMusicType(0); setArenaCustomMissions([0, 0, 0]); setArenaPool([]); setArenaPickerOpen(false);
    setEventSourceMode("auto"); setSelectedEventId(null); setCustomEventDraft(null); setCustomEventModalOpen(false);
    updateGoal({ musicId: null, challengeMusicId: null, tryMusicId: null, arenaMusicId: null }); setRunError(""); setManagement(false); setAddCardsOnOpen(false); setSetup(false); setDeleting(false); setImporting(false);
    setConstraintsOpen(false); setEditingCard(null); setPlayerSettings(false); setPlayerFocus(null); setGuideOpen(false); setBackupError(false); setSongPicker(false); setConstraintFilter("all");
    setConstraintKind("member"); setConstraintCardFilters(EMPTY_CARD_FILTERS); setPendingScreenshots([]); setDraggingScreenshots(false); setSavePicker(false); }, [server]);
  function openScreenshotImport() { if (linked) return; setManagement(false); setGuideOpen(false); setImporting(true); }
  function openGuide() { setManagement(false); setGuideOpen(true); }
  function openStorage() { setAddCardsOnOpen(false); setChoice(mode); setSetup(true); }
  function openAddCards() {
    if (linked) return;
    setBackupError(false); setAddCardsOnOpen(true);
    if (box) setManagement(true);
    else { setManagement(false); setChoice("local"); setSetup(true); }
  }
  function openManagement() { setAddCardsOnOpen(false); setManagement(true); }
  function openPlayer(focus: PlayerIssueFocus | null = null) { setPlayerFocus(focus); setPlayerSettings(true); }
  function closePlayer() { setPlayerSettings(false); setPlayerFocus(null); }
  function openCardEditor(key: string, fields: readonly CardFieldName[] = []) { setEditingCard({ key, fields }); }
  function importImages(files: readonly File[]) {
    if (!files.length || busy || linked) return;
    setPendingScreenshots(files); openScreenshotImport();
  }
  useEffect(() => {
    if (page !== "box" || importing) return;
    const paste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input,textarea,[contenteditable]:not([contenteditable="false"])')) return;
      const data = event.clipboardData;
      if (!data) return;
      const files = [...data.files].filter(file => file.type.startsWith("image/") || isVideoImportFile(file));
      if (!files.length) for (const item of [...data.items]) {
        if (item.kind !== "file" || (!item.type.startsWith("image/") && !item.type.startsWith("video/"))) continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
      if (!files.length) return;
      event.preventDefault(); importImages(files);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [page, importing, busy]);
  async function restoreBackup(input: File | undefined) {
    if (!input || busy || linked) return;
    setBackupError(false);
    try {
      if (input.size > 20_000_000) throw new Error("size");
      const incoming = parseBox(await input.text());
      if (incoming.server !== server) throw new Error("server");
      const session = getCardBoxSession(server);
      if (!session.getSnapshot().box && !await session.start(mode)) throw new Error("storage");
      if (!await session.commit(mergeBoxBackup(session.getSnapshot().box!, incoming))) throw new Error("save");
    } catch { setBackupError(true); }
    if (emptyBackup.current) emptyBackup.current.value = "";
  }
  async function saveScreenshot(observation: CardBox, destination: "local" | "temporary"): Promise<boolean> {
    const session = getCardBoxSession(server);
    if (!session.getSnapshot().box && !await session.start(destination)) return false;
    const latest = session.getSnapshot().box;
    if (!latest) return false;
    const saved = await session.commit(mergeRecognizedBox(latest, observation));
    return saved;
  }
  const returnTo = href(page === "box" ? "card-box" : "deck");
  function openSavePicker() { setManagement(false); setGuideOpen(false); setSavePicker(true); }
  /** Checks the source around cache storage; a Box is created in the current storage mode when there is none. */
  async function linkGameSave(meta: GameSaveMeta, save: LoadedGameSave, expectedSave?: BoxSaveLink | null): Promise<boolean> {
    if (save.server !== meta.server || save.accountId !== meta.accountId || save.sha256 !== meta.sha256) return false;
    const session = getCardBoxSession(server);
    if (!session.getSnapshot().box && expectedSave) return false;
    if (!session.getSnapshot().box && !await session.start(mode)) return false;
    const previous = session.getSnapshot().box?.save;
    const link = { server: meta.server, accountId: meta.accountId, sha256: save.sha256, uploadedAt: meta.uploadedAt };
    const linked = await session.linkSave(link, expectedSave, () => keepGameSave(save, meta.uploadedAt));
    if (linked) {
      await pruneSaveCache(link).catch(() => undefined);
      if (previous && (previous.server !== link.server || previous.accountId !== link.accountId)) await pruneSaveCache(previous).catch(() => undefined);
    }
    return linked;
  }
  async function updateGameSave(meta: GameSaveMeta): Promise<boolean> {
    const expectedSave = stored?.save;
    if (!expectedSave || meta.server !== expectedSave.server || meta.accountId !== expectedSave.accountId) return false;
    const save = await fetchGameSave(meta.server, meta.accountId);
    if (save.sha256 !== meta.sha256) { await saveList.refresh(); return false; }
    return linkGameSave(meta, save, expectedSave);
  }
  /** Persistent and current-visit Boxes can retain different versions of the same account. */
  async function pruneSaveCache(link: BoxSaveLink): Promise<void> {
    const referenced = new Set<string>();
    for (const other of GAME_SERVERS.filter(value => gameSaveServer(value) === link.server)) {
      const local = await readLocalBox(other);
      for (const box of [local, getCardBoxSession(other).getSnapshot().box]) {
        if (box?.save?.server === link.server && box.save.accountId === link.accountId) referenced.add(box.save.sha256);
      }
    }
    await pruneCachedGameSaves(link.server, link.accountId, referenced);
  }
  /** The user's own choice in the picker; it also ends an earlier opt-out. */
  async function pickGameSave(meta: GameSaveMeta, save: LoadedGameSave): Promise<boolean> {
    const linked = await linkGameSave(meta, save);
    if (linked) { safeRemoveLocalStorage(ownFactsKey); setOwnFacts(false); }
    return linked;
  }
  async function unlinkGameSave(): Promise<boolean> {
    if (!stored?.save) return false;
    const link = stored.save;
    // Opt out first: the render that sees the unlinked Box must not link the upload again.
    safeSetLocalStorage(ownFactsKey, "1"); setOwnFacts(true);
    if (!await storage.commit({ ...stored, save: null })) { safeRemoveLocalStorage(ownFactsKey); setOwnFacts(false); return false; }
    forgetLoadedGameSave(link.server, link.accountId, link.sha256);
    await pruneSaveCache(link).catch(() => undefined);
    return true;
  }
  // Signed in, the uploaded save comes first: link the default upload when the Box has no save, and follow newer
  // uploads of the linked player. Each listed version gets at most two attempts (a write can meet a busy session);
  // the picker and the banner's update remain for anything later.
  const autoLink = useRef<AutoAttempt | null>(null);
  useEffect(() => {
    const saves = saveList.saves;
    if (busy || stored?.save || ownFacts !== false || saveList.access !== "signed-in" || !saves?.length) return;
    const attempt = startAttempt(autoLink, `${server}:${saves.map(save => save.sha256).join(",")}`);
    if (!attempt) return;
    void (async () => {
      const players = new Set(saves.map(save => save.accountId));
      const verified = players.size > 1 ? (await loadGameAccounts()).accounts.filter(account => account.server === server && account.verified).map(account => account.profileId) : [];
      const meta = defaultGameSave(saves, verified);
      if (!meta) return true;
      const save = await fetchGameSave(meta.server, meta.accountId);
      if (save.sha256 !== meta.sha256) { await saveList.refresh(); return true; }
      return safeGetLocalStorage(ownFactsKey) === "1" || await linkGameSave(meta, save, null);
    })().catch(() => false).then(done => finishAttempt(attempt, done));
  }, [busy, stored?.save, ownFacts, saveList.access, saveList.saves, server]);
  const follow = useRef<AutoAttempt | null>(null);
  useEffect(() => {
    const link = stored?.save;
    if (busy || !link || saveList.access !== "signed-in" || !saveList.saves) return;
    const meta = saveList.saves.find(save => save.accountId === link.accountId);
    if (!meta || meta.sha256 === link.sha256 || meta.uploadedAt < link.uploadedAt) return;
    const attempt = startAttempt(follow, `${server}:${meta.sha256}`);
    if (!attempt) return;
    void updateGameSave(meta).catch(() => false).then(done => finishAttempt(attempt, done));
  }, [busy, stored?.save, saveList.access, saveList.saves, server]);
  // The linked version left the account: list again so the newer upload is followed.
  useEffect(() => { if (linkedSave.state.status === "changed") void saveList.refresh(); }, [linkedSave.state.status]);
  // Uploads happen in the App, usually while this page is in the background.
  useEffect(() => {
    if (saveList.access !== "signed-in") return;
    let listedAt = Date.now();
    const relist = () => {
      if (document.visibilityState !== "visible" || Date.now() - listedAt < 30_000) return;
      listedAt = Date.now();
      void saveList.refresh();
    };
    document.addEventListener("visibilitychange", relist);
    return () => document.removeEventListener("visibilitychange", relist);
  }, [saveList.access]);
  const saveBanner = stored?.save ? <GameSaveBanner locale={locale} link={stored.save} state={linkedSave.state} derivation={derivation} list={saveList} busy={busy}
    returnTo={returnTo} onRetry={linkedSave.retry} onUpdate={updateGameSave} onUnlink={unlinkGameSave} /> : null;
  /** Uploads exist but the Box reads none on its own: the user unlinked, or several players uploaded. */
  const pickPrompt = !stored?.save && !!saveList.saves?.length && (ownFacts === true || new Set(saveList.saves.map(save => save.accountId)).size > 1);
  const saveNotice = saveBanner ?? <GameSaveHint locale={locale} server={server} list={saveList} returnTo={returnTo} onPick={pickPrompt ? openSavePicker : undefined} />;
  const selectedSong = songs.find(item => item.id === (isChallengeInput(effectiveInput)
    ? event?.challengeMusics.find(row => row.id === goalInput.challengeMusicId)?.musicId
    : isTryInput(effectiveInput)
      ? event?.tryMusics?.find(row => row.id === goalInput.tryMusicId)?.musicId
      : solverGoalKind(effectiveInput) === "arenaLive"
        ? (useModernArena ? filteredArenaPool[0]?.musicId : arenas.find(row => row.id === goalInput.arenaMusicId)?.musicId)
        : goalInput.musicId));
  const challengeSongs = (event?.challengeMusics ?? []).map(row => {
    const music = songs.find(item => item.id === row.musicId);
    return { id: row.id, title: music?.title ?? String(row.musicId), jacketUrl: music?.jacketUrl ?? null, difficulties: music?.difficulties.map(entry => entry.difficulty) ?? [] };
  });
  const composer = (key: string, values?: Record<string, string | number>) => tr(`composer.${key}`, values);
  const collection = (key: string, values?: Record<string, string | number>) => tr(`collection.${key}`, values);
  function goalCard(value: DeckGoal) {
    const coming = capabilities ? !computesGoal(capabilities, value) : value === "eventItems" && solver.engine.status === "ready";
    return { id: value, title: tr(`goals.${value}`), description: tr(coming && value === "eventItems" ? "solver.eventItemsUnsupported" : `goalNotes.${value}`), disabled: coming, badge: coming ? tr(value === "eventItems" ? "objective.unsupported" : "comingSoon") : undefined,
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={GOAL_ICONS[value]} /></svg> };
  }
  function rewardsCard() {
    const coming = !!capabilities && !EVENT_REWARDS.some(value => computesGoal(capabilities, value));
    return { id: REWARDS_CARD, title: tr("goals.eventRewards"), description: tr("goalNotes.eventRewards"), disabled: coming, badge: coming ? tr("comingSoon") : undefined,
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={GOAL_ICONS.eventPoints} /></svg> };
  }
  function selectGoal(id: string) {
    if (id === REWARDS_CARD && isEventPayoffGoal(goal)) return;
    const next = id === REWARDS_CARD ? EVENT_REWARDS.find(value => !capabilities || computesGoal(capabilities, value)) ?? "eventPoints" : id as DeckGoal;
    updateGoal({ goal: next, ...(next !== goal ? { rewards: defaultRewardPlan() } : {}), ...(next === "challengePoints" && ["challengeLive", "challengeSkip"].includes(goalInput.venue) ? { venue: "freeLive" } : {}) });
    safeSetLocalStorage(GOAL_STORAGE_KEY, next);
  }
  const formatEnd = (endAt: string) => {
    const time = formatMasterDate(endAt, locale, true, timeZone);
    return time ? `${time} ${displayUtcLabel(endAt, timeZone)}` : endAt;
  };
  const sourceBase = deckSourceTree(engineModel) ?? `${OPEN_DECK_LIBRARY_URL}/tree/main`;
  const sources = [
    { key: "model", url: `${sourceBase}/crates/ournotes-sim` },
    { key: "search", url: `${sourceBase}/crates/ournotes-search` },
  ];
  const saveReady = theoreticalMode || !linked || linkedSave.state.status === "ready";
  const feasibilityMessage = feasibilityIssue
    ? feasibilityIssue.code === "mission_members_unreachable"
      ? tr("feasibilityMissionShortage", { required: feasibilityIssue.required, available: feasibilityIssue.available })
      : feasibilityIssue.code === "invalid_mission_member_sum"
        ? tr("feasibilityMissionSum")
        : feasibilityIssue.code === "invalid_gekiso_count"
          ? tr("feasibilityInvalidCount")
          : feasibilityIssue.code === "invalid_just_window_coverage"
            ? tr("feasibilityInvalidJustCoverage")
            : ""
    : "";
  const canRun = engine.status === "ready" && supported && !gap && !dataGap && saveReady && !feasibilityMessage;
  const blocker = engine.status === "loading" ? tr("solver.loading") : engine.status === "unavailable" ? tr(`solver.unavailable.${engine.reason}`)
    : engine.status === "failed" ? "" : feasibilityMessage ? feasibilityMessage : !supported ? tr(rewardLayoutOf(effectiveInput) ? effectiveInput.aggregation === "expected" ? "rewardMix.unavailable" : "rewardMix.expectedOnly" : goal === "eventItems" ? "solver.eventItemsUnsupported" : "comingSoon") : gap ? tr(`solver.gap.${gap}`) : !saveReady ? tr("solver.saveNotReady") : "";
  const missionConstraintCount = isGekisouInput ? minMissionMembers.filter(v => v > 0).length : 0;
  const requiredConstraintCount = new Set([...required, ...(leaderKey ? [leaderKey] : [])]).size;
  const activeConstraintCount = requiredConstraintCount + excluded.length + (noSnaps ? 1 : 0) + missionConstraintCount;
  /** Advanced-only settings that keep shaping the search while the basic view hides their controls. */
  const advancedActiveCount = countActiveAdvancedSettings({ goal: goalInput, arenaRuleSource, arenaCustomMissions });
  function engineNotice() {
    if (engine.status === "failed") {
      return (
        <div className="dc-engine-note" role="alert">
          <Icon name="info" className="h-[18px] w-[18px] shrink-0" />
          <span className="dc-engine-note-text">{tr(`solver.failure.${engine.code}`)}</span>
          <Button variant="text" size="small" onClick={solver.retry}>{tr("retry")}</Button>
        </div>
      );
    }
    if (dataGap === "eventItemRewards") return <p className="dc-engine-note" role="status">{tr("solver.eventItemRewardsUnsupported")}</p>;
    if (dataGap === "luck") return <p className="dc-engine-note" role="status">{tr("solver.luckUnsupported")}</p>;
    if (dataGap === "luckGreat") return <p className="dc-engine-note" role="status">{tr("solver.luckGreatUnsupported")}</p>;
    if (dataGap) {
      return (
        <div className="dc-engine-note" role="status">
          <Icon name="info" className="h-[18px] w-[18px] shrink-0" />
          <span className="dc-engine-note-text">{tr(dataGap === "missions" ? "solver.missionsUnavailable" : "solver.dataUpdating")}</span>
          <Button variant="text" size="small" onClick={solver.retry}>{tr("retry")}</Button>
        </div>
      );
    }
    if (runError) return <p className="dc-engine-note" role="alert">{runError}</p>;
    return null;
  }
  function toggle(values: string[], key: string, update: (value: string[]) => void) { update(values.includes(key) ? values.filter(value => value !== key) : [...values, key]); }
  return <ContentServerProvider server={server} servers={servers}><div className={`dw-workspace ${page === "box" ? "dw-collection" : "dw-deck"}`} data-testid="deck-workspace">
    <header className="dw-header">
      <div className="dw-header-copy">
        <h1>{tr(page === "box" ? "boxTitle" : "title")}{page === "deck" && <span className="dw-beta">{tr("beta")}</span>}</h1>
        {page === "deck" && (
          <p className="dw-sources">
            <a href={href("deck-guide")}>{tr("deckGuide.link")}</a> · {tr("sources.label")}:{" "}
            {sources.map((source, index) => (
              <Fragment key={source.key}>
                {index > 0 && " · "}
                <a href={source.url} target="_blank" rel="noopener noreferrer">{tr(`sources.${source.key}`)}</a>
              </Fragment>
            ))}
          </p>
        )}
      </div>
      {page === "box" && (
        <Button variant="text" href={href("deck")} onClick={(event: MouseEvent<HTMLAnchorElement>) => changePage(event, "deck")}>
          {tr("goDeck")}
        </Button>
      )}
    </header>
    <StarMoeBoxSaveNotice locale={locale} />
    {page === "deck" && <DeckEngineNotice locale={locale} model={engineModel} />}
    {storage.error && (
      <div role="alert" className="dw-alert">
        <Icon name="info" className="h-5 w-5 shrink-0" />
        <span>{tr(`storageErrors.${storage.error}`)}</span>
        <Button variant="text" size="small" disabled={busy || mode === "temporary"} onClick={() => void storage.reload()}>
          {tr("retry")}
        </Button>
      </div>
    )}
    {page === "box" && <CloudBoxPanel locale={locale} server={server} box={stored} busy={busy} returnTo={returnTo} />}
    {page === "box" ? <section className={`cb-workspace dw-box-main ${draggingScreenshots ? " is-dragging-screenshots" : ""}`} onDragOver={event => {
      if (busy || ![...event.dataTransfer.types].includes("Files")) return;
      event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDraggingScreenshots(true);
    }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDraggingScreenshots(false); }} onDrop={event => {
      const files = [...event.dataTransfer.files].filter(file => file.type.startsWith("image/") || isVideoImportFile(file));
      setDraggingScreenshots(false); if (!files.length) return;
      event.preventDefault(); importImages(files);
    }}>
      {stored && box ? <BoxManager key={`${server}:${stored.id}`} locale={locale} box={stored} view={linked ? box : undefined} notice={saveNotice} mode={mode} busy={busy} commit={storage.commit} playerCatalogue={playerCatalogue} autoAddCards={addCardsOnOpen} onRecognize={openScreenshotImport} onImportSave={openSavePicker} onGuide={openGuide} onStorage={openStorage} onDelete={() => setDeleting(true)} {...catalog} /> : <>
        <div className="cb-collection-tools"><span className="cb-save-status" role="status">{collection(busy ? "loading" : "noBox")}</span><div className="cb-collection-actions"><button type="button" className="dw-primary cb-import-action" disabled={busy} onClick={openSavePicker}><CollectionIcon name="game" />{tr("gameSave.importAction")}</button><button type="button" className="cb-secondary-action" disabled={busy} onClick={openAddCards}><CollectionIcon name="add" />{tr("addCardsAction")}</button><button type="button" className="cb-secondary-action" disabled={busy} onClick={openScreenshotImport}><CollectionIcon name="image" />{tr("screenshotImport")}</button><button type="button" className="cb-secondary-action" disabled={busy} onClick={() => emptyBackup.current?.click()}><CollectionIcon name="import" />{tr("importCardBoxAction")}</button><button type="button" className="cb-secondary-action" onClick={openGuide}><CollectionIcon name="guide" />{collection("guide")}</button><CollectionActionMenu locale={locale} busy={busy} onImport={() => emptyBackup.current?.click()} onStorage={openStorage} /></div></div>
        {saveNotice}
        <input className="dw-hidden" ref={emptyBackup} type="file" accept="application/json,.json" aria-label={collection("import")} onChange={event => void restoreBackup(event.target.files?.[0])} />
        <div className="cb-empty-collection"><div className="cb-empty-copy"><h2>{collection("emptyTitle")}</h2><p>{collection("emptyDescription")}</p></div><div className="cb-empty-art" aria-hidden="true">{members.filter(card => card.rarity === 4).slice(0, 3).map(card => <div key={card.id}><MemberSquareArtwork card={card} locale={locale} /></div>)}</div></div>
      </>}
      {backupError && (
        <div className="dw-alert" role="alert">
          <Icon name="info" className="h-5 w-5 shrink-0" />
          <span>{tr("importError")}</span>
        </div>
      )}
      <p className="cb-input-note">{linked ? <span>{tr("gameSave.vipNote")}</span> : <>{collection("pasteDropHint")}<span>{collection("saveGrowth")}</span></>}</p>
    </section> : <DeckComposer
        labels={{ setup: composer("setupTitle"), collection: composer("collectionTitle"), goal: composer("goalTitle"), conditions: composer("conditionsTitle"), results: composer("resultsTitle") }}
        goalGroups={[
          { id: "event", title: event ? tr("goalGroups.event", { name: event.name, end: formatEnd(event.endAt) }) : tr("goalGroups.eventNone"),
            goals: event ? [...EVENT_GOALS.filter(value => !isEventPayoffGoal(value) && isGoalAvailableForEvent(value, event)).map(value => goalCard(value)), rewardsCard()] : [] },
          { id: "everyday", title: tr("goalGroups.everyday"), goals: EVERYDAY_GOALS.map(value => goalCard(value)) },
        ]}
        selectedGoal={isEventPayoffGoal(goal) ? REWARDS_CARD : goal} onGoalChange={selectGoal}
        collection={<>
          {!linked && <input className="dw-hidden" ref={emptyBackup} type="file" accept="application/json,.json" aria-label={collection("import")} disabled={busy} onChange={event => void restoreBackup(event.target.files?.[0])} />}
          {backupError && <div className="dw-alert" role="alert"><Icon name="info" className="h-5 w-5 shrink-0" /><span>{tr("importError")}</span></div>}
          {ownedMembers.length > 0 || ownedSnaps.length > 0 ? <div className="dc-pool">
            <div className="dc-pool-counts">
              <span className="dc-pool-stat"><strong>{ownedMembers.length}</strong><span>{tr("member")}</span></span>
              <span className="dc-pool-stat"><strong>{ownedSnaps.length}</strong><span>{tr("snap")}</span></span>
            </div>
            {ownedMembers.length === 0 && <p className="dc-pool-empty">{tr("solver.membersRequired")}</p>}
            <p className="dc-pool-source" data-source={theoreticalMode ? "box" : linked ? "game-save" : "box"}>
              <CollectionIcon name={linked && !theoreticalMode ? "game" : "image"} />
              <span>{theoreticalMode
                ? tr("theoretical.shortBadge")
                : [tr(linked ? "gameSave.sourceSave" : "gameSave.sourceBox"),
                    ...(stored?.save ? [linkedSave.state.status === "ready" ? tr("gameSave.uploadedAt", { date: new Date(stored.save.uploadedAt).toLocaleDateString(locale) })
                      : tr(linkedSave.state.status === "loading" ? "gameSave.loadingShort" : "gameSave.unavailableShort")] : []), tr(mode)].join(" · ")}</span>
            </p>
            {!theoreticalMode && <>
              <Button className="dc-pool-manage" variant="text" size="small" disabled={busy} onClick={openManagement}>{tr("manage")}</Button>
              {!linked && <Button className="dc-pool-add" variant="text" size="small" disabled={busy} onClick={openAddCards} startIcon={<CollectionIcon name="add" />}>{tr("addCardsAction")}</Button>}
            </>}
          </div> : <div className="dc-pool" data-empty="true">
            <p className="dc-pool-empty">{linked ? tr(linkedSave.state.status === "loading" ? "gameSave.loading" : "solver.saveNotReady") : tr("solver.emptyBox")}</p>
            <div className="dc-pool-actions">{linked ? <Button variant="text" size="small" disabled={busy} onClick={openManagement}>{tr("manage")}</Button> : <>
              <Button variant="contained" size="small" disabled={busy} onClick={openSavePicker} startIcon={<CollectionIcon name="game" />}>{tr("gameSave.importAction")}</Button>
              <Button variant="outlined" size="small" disabled={busy} onClick={openAddCards} startIcon={<CollectionIcon name="add" />}>{tr("addCardsAction")}</Button>
              <Button variant="text" size="small" disabled={busy} onClick={openScreenshotImport} startIcon={<CollectionIcon name="image" />}>{tr("screenshotImport")}</Button>
              <Button variant="text" size="small" disabled={busy} onClick={() => emptyBackup.current?.click()} startIcon={<CollectionIcon name="import" />}>{tr("importCardBoxAction")}</Button>
            </>}</div>
          </div>}
          <DeckSwitchRow
            label={tr("theoretical.toggle")}
            description={tr("theoretical.hint")}
            checked={theoreticalMode}
            onChange={(checked) => {
              const currentCards = activeBox?.cards ?? [];
              const nextTargetBox = checked ? buildTheoreticalMaxBox(box, server, catalog, saveTables) : box;
              const reconciled = reconcileCardSelections(currentCards, nextTargetBox, {
                required: new Set(required),
                excluded: new Set(excluded),
                leaderKey,
              });
              prevActiveBoxCardsRef.current = nextTargetBox?.cards ?? [];
              setTheoreticalMode(checked);
              setLeaderKey(reconciled.leaderKey);
              setRequired([...reconciled.required]);
              setExcluded([...reconciled.excluded]);
            }}
          />
        </>}
        conditions={<>
          <div className="dc-config-mode">
            <DeckSegmented
              label={tr("configModeLabel")}
              size="small"
              value={configMode}
              hint={tr(isAdvancedMode ? "configModeAdvancedNote" : "configModeBasicNote")}
              onChange={(nextMode: DeckConfigMode) => {
                selectConfigMode(nextMode);
              }}
              options={[
                { value: "basic" as const, label: tr("configModeBasic") },
                { value: "advanced" as const, label: tr("configModeAdvanced") },
              ]}
            />
            {!isAdvancedMode && advancedActiveCount > 0 && (
              <div className="dc-advanced-active" role="status">
                <span className="dc-advanced-active-badge">{tr("configModeAdvancedCount", { n: advancedActiveCount })}</span>
                <Button variant="text" size="small" onClick={() => selectConfigMode("advanced")}>{tr("configModeReview")}</Button>
              </div>
            )}
          </div>
          {serverEvents.length > 0 && (isAdvancedMode || eventSourceMode !== "auto") && (
            <DeckEventSourceControls
              locale={locale}
              mode={eventSourceMode}
              heldEvent={liveHeldEvent}
              events={serverEvents}
              selectedEventId={event?.id ?? selectedEventId}
              customTemplates={customEventTemplates}
              customDraft={effectiveCustomDraft}
              canCustom={canCustomEvent}
              usesEventBonus={usesEventData(effectiveInput)}
              onModeChange={(nextMode) => {
                setEventSourceMode(nextMode);
                updateGoal({ tryMusicId: null });
                if (nextMode === "custom") {
                  const firstTpl = customEventTemplates.find(t => t.event.id === (selectedEventId ?? liveHeldEvent?.id)) ?? customEventTemplates[0];
                  if (firstTpl) {
                    setSelectedEventId(firstTpl.event.id);
                    if (!customEventDraft || customEventDraft.templateEventId !== firstTpl.event.id) {
                      setCustomEventDraft(firstTpl.template.defaultDraft);
                    }
                  }
                  if (!usesEventData(goalInput)) {
                    switchToEventGoal(true);
                  }
                } else if (nextMode === "template") {
                  if (selectedEventId === null) {
                    const firstEv = liveHeldEvent ?? [...serverEvents].sort((a, b) => b.id - a.id)[0] ?? null;
                    if (firstEv) setSelectedEventId(firstEv.id);
                  }
                  if (!usesEventData(goalInput)) {
                    switchToEventGoal(false);
                  }
                }
              }}
              onSelectedEventChange={(nextEventId) => {
                setSelectedEventId(nextEventId);
                if (eventSourceMode === "custom") {
                  const tpl = customEventTemplates.find((entry) => entry.event.id === nextEventId);
                  if (tpl) setCustomEventDraft(tpl.template.defaultDraft);
                }
                updateGoal({ challengeMusicId: null, tryMusicId: null });
              }}
              onOpenCustomModal={() => setCustomEventModalOpen(true)}
              onSwitchToEventGoal={() => switchToEventGoal(eventSourceMode === "custom")}
            />
          )}
          {canAllSongs && (
            <DeckSegmented
              label={tr("songScopeLabel")}
              size="small"
              value={effectiveInput.allSongs ? "all" : "single"}
              hint={effectiveInput.allSongs ? tr("solver.allSongsHint") : undefined}
              onChange={(scope: "single" | "all") => updateGoal({ allSongs: scope === "all" })}
              options={[
                { value: "single" as const, label: tr(useModernArena ? "songScopePool" : "songScopeSingle") },
                { value: "all" as const, label: tr("songScopeAll") },
              ]}
            />
          )}
          {canAllSongs && effectiveInput.allSongs && supportsCrossSongMean(effectiveInput) && capabilities?.crossSongMean && (isAdvancedMode || effectiveInput.multiSongMode === "mean") && (
            <DeckSegmented
              label={tr("solver.multiSongModeLabel")}
              value={effectiveInput.multiSongMode ?? "individual"}
              onChange={(multiSongMode) => updateGoal({ multiSongMode })}
              hint={tr((effectiveInput.multiSongMode ?? "individual") === "mean" ? "solver.multiSongMeanNote" : "solver.multiSongIndividualNote")}
              options={[
                { value: "individual" as const, label: tr("solver.multiSongIndividual") },
                { value: "mean" as const, label: tr("solver.multiSongMean") },
              ]}
            />
          )}
          {isEventPayoffGoal(goal) ? (
            <DeckSelect
              label={tr("venue")}
              value={goalInput.venue}
              onChange={(venue) => updateGoal({ venue })}
              options={goalVenues(goal).map((value) => ({
                value: value as DeckVenue,
                label: tr(`venues.${value}`),
                disabled:
                  !isVenueAvailableForEvent(value, event) ||
                  (!!capabilities && !computes(capabilities, { goal, venue: value })),
              }))}
            />
          ) : null}
          {solverGoalKind(effectiveInput) === "arenaLive" ? (
            useModernArena && arenaCatalog && resolvedArena ? <DeckArenaControls
              locale={locale}
              advanced={isAdvancedMode}
              catalog={arenaCatalog}
              period={resolvedArena.period}
              rule={resolvedArena.rule}
              ruleSource={arenaRuleSource}
              leagueId={validLeagueId}
              customBandId={arenaCustomBandId}
              customMusicType={arenaCustomMusicType}
              customMissions={arenaCustomMissions}
              mode={effectiveArenaMode}
              canChooseMode={!isEventPayoffGoal(goal)}
              objective={effectiveArenaObjective}
              maxBaseLossPercent={arenaMaxBaseLossPercent}
              canChooseObjective={canArenaSections}
              allSongs={!!effectiveInput.allSongs}
              entries={filteredArenaPool}
              eligibleSongs={arenaEligibleSongs}
              bandNames={bandNames}
              formatEnd={formatEnd}
              onRuleSourceChange={setUserArenaSource}
              onLeagueChange={setArenaLeagueId}
              onCustomBandChange={setArenaCustomBandId}
              onCustomMusicTypeChange={setArenaCustomMusicType}
              onCustomMissionChange={(index, mission) => setArenaCustomMissions(prev => {
                const next: [number, number, number] = [prev[0], prev[1], prev[2]];
                next[index] = mission;
                return next;
              })}
              onModeChange={nextMode => {
                setArenaMode(nextMode);
                if (nextMode === "shared") updateGoal({ allSongs: false, aggregation: "expected" });
              }}
              onObjectiveChange={nextObjective => {
                setArenaObjective(nextObjective);
                if (nextObjective === "sections") updateGoal({ aggregation: "expected" });
              }}
              onMaxBaseLossPercentChange={setArenaMaxBaseLossPercent}
              onEntriesChange={changeArenaPool}
              onOpenSongPicker={() => setArenaPickerOpen(true)}
            />
            : (
              <DeckSelect
                label={tr("arenaSong")}
                disabled={missingArenaRules || !!effectiveInput.allSongs}
                value={goalInput.arenaMusicId === null ? "" : String(goalInput.arenaMusicId)}
                onChange={(raw) => updateGoal({ arenaMusicId: raw ? Number(raw) : null })}
                options={[
                  { value: "", label: tr(arenas.length ? "chooseArena" : "noArena") },
                  ...arenas.map((row) => ({
                    value: String(row.id),
                    label: songs.find((song) => song.id === row.musicId)?.title ?? String(row.musicId),
                  })),
                ]}
              />
            )
          ) : isChallengeInput(effectiveInput) ? (
            hasChallengeSongs ? (
              <div className="dc-challenge-songs" role="group" aria-label={tr("challengeSong")}>
                {(event?.challengeMusics ?? []).map(row => {
                  const music = songs.find(item => item.id === row.musicId);
                  return <button type="button" key={row.id} className="dc-song-button interactive" disabled={!!effectiveInput.allSongs} aria-pressed={goalInput.challengeMusicId === row.id} onClick={() => updateGoal({ challengeMusicId: row.id })}>
                    {music ? <img className="dc-song-cover" src={music.jacketUrl} alt="" /> : <span className="dc-song-cover dc-song-cover--empty" aria-hidden="true" />}
                    <span className="dc-song-summary"><strong>{music?.title ?? row.musicId}</strong>{goalInput.challengeMusicId === row.id && <small className="dc-song-selected-badge">{tr("selectedBadge")}</small>}</span></button>;
                })}
              </div>
            ) : (
              <p className="dc-field-hint" role="status">{tr("noChallengeSongs")}</p>
            )
          ) : isTryInput(effectiveInput) ? (
            hasTrySongs ? (
              <div className="dc-challenge-songs" role="group" aria-label={tr("trySong")}>
                {(event?.tryMusics ?? []).map(row => {
                  const music = songs.find(item => item.id === row.musicId);
                  return <button type="button" key={row.id} className="dc-song-button interactive" disabled={!!effectiveInput.allSongs} aria-pressed={goalInput.tryMusicId === row.id} onClick={() => updateGoal({ tryMusicId: row.id })}>
                    {music ? <img className="dc-song-cover" src={music.jacketUrl} alt="" /> : <span className="dc-song-cover dc-song-cover--empty" aria-hidden="true" />}
                    <span className="dc-song-summary"><strong>{music?.title ?? row.musicId}</strong>{goalInput.tryMusicId === row.id && <small className="dc-song-selected-badge">{tr("selectedBadge")}</small>}</span></button>;
                })}
              </div>
            ) : (
              <p className="dc-field-hint" role="status">{tr("noTrySongs")}</p>
            )
          )
            : (goal !== "power" || goalInput.powerSong) && !effectiveInput.allSongs && (
              <div className="dc-song-picker-row">
                <button type="button" className="dc-song-button interactive" onClick={() => setSongPicker(true)} aria-haspopup="dialog">
                  {selectedSong ? <img className="dc-song-cover" src={selectedSong.jacketUrl} alt="" /> : <span className="dc-song-cover dc-song-cover--empty" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.7" width="22" height="22"><path d="M12 23V9l15-3v14M12 9l15-3M12 23c0 2-2 4-4 4s-4-1-4-3 2-4 4-4 4 1 4 3Zm15-3c0 2-2 4-4 4s-4-1-4-3 2-4 4-4 4 1 4 3Z" /></svg></span>}
                  <span className="dc-song-summary">
                    <small>{tr("song")}{selectedSong ? ` · ${tr("selectedBadge")}` : ""}</small>
                    <strong>{selectedSong ? tr("selectedSongLabel", { title: selectedSong.title, difficulty: goalInput.difficulty.toUpperCase() }) : composer("emptySong")}</strong>
                  </span>
                  <span className="dc-song-action">{tr(selectedSong ? "changeSong" : "pickSongAction")}</span>
                  <Icon name="chevronRight" className="dc-song-chevron h-[18px] w-[18px]" />
                </button>
                {selectedSong && (
                  <Button
                    size="small"
                    variant="text"
                    className="dc-song-clear"
                    onClick={() => updateGoal({ musicId: null })}
                  >
                    {tr("clearSong")}
                  </Button>
                )}
              </div>
            )}
          {goal !== "power" && <div className="dc-field-pair">
            {!(useModernArena && !effectiveInput.allSongs) && (
              <DeckSelect
                label={tr("difficulty")}
                value={goalInput.difficulty}
                onChange={(difficulty) => updateGoal({ difficulty: difficulty as MusicDifficulty })}
                options={MUSIC_DIFFICULTIES.filter(
                  (value) => !selectedSong || selectedSong.difficulties.some((entry) => entry.difficulty === value),
                ).map((value) => ({ value, label: value.toUpperCase() }))}
              />
            )}
            {isEventPayoffGoal(goal) && (isChallengeInput(effectiveInput) ? (
              <DeckSelect
                label={tr("consumption")}
                value={goalInput.challengePoints}
                onChange={(challengePoints) => updateGoal({ challengePoints: challengePoints as ChallengePointCost })}
                options={CHALLENGE_POINT_COSTS.map((value) => ({
                  value,
                  label: tr("challengePoints", { n: value }),
                }))}
              />
            ) : (
              <DeckSelect
                label={tr("consumption")}
                value={goalInput.boosts}
                onChange={(boosts) => updateGoal({ boosts })}
                options={Array.from({ length: MAX_BOOST + 1 }, (_, value) => ({
                  value,
                  label: tr("boosts", { n: value }),
                }))}
              />
            ))}
            <DeckSelect
              label={tr("resultCountLabel")}
              value={effectiveResultCount(effectiveInput)}
              onChange={(resultCount) => updateGoal({ resultCount })}
              options={RESULT_COUNT_CHOICES.map((count) => ({
                value: count,
                label: tr("resultCountOption", { n: count }),
              }))}
            />
          </div>}
          <DeckRewardMix locale={locale} input={effectiveInput} capabilities={capabilities} challengeSongs={customEventEffects !== undefined ? [] : challengeSongs}
            showAdvanced={isAdvancedMode}
            onChange={patch => { updateGoal(patch); if (patch.goal) safeSetLocalStorage(GOAL_STORAGE_KEY, patch.goal); }} />
          {!(useModernArena && (effectiveArenaMode === "shared" || effectiveArenaObjective === "sections")) && (isAdvancedMode || effectiveInput.aggregation !== "expected" || (effectiveInput.cumulativeTiming && effectiveInput.cumulativeTiming !== "nominal")) && (
            <DeckObjective locale={locale} input={effectiveInput} capabilities={capabilities} onChange={aggregation => updateGoal({ aggregation })} onTimingChange={cumulativeTiming => updateGoal({ cumulativeTiming })} />
          )}
          <DeckGoalConditions
            locale={locale}
            input={effectiveInput}
            capabilities={capabilities}
            advanced={isAdvancedMode}
            onChange={(patch) => {
              if (patch.songRules && event && (isChallengeInput(effectiveInput) || isTryInput(effectiveInput)) && patch.songRules.musicType !== effectiveInput.songRules?.musicType) {
                setTouchedChallengeAttrEventId(event.id);
              }
              updateGoal(patch);
            }}
          />
          {goal === "power" && (
            <div className="dc-switch-group">
              <DeckSwitchRow
                label={tr("powerSong")}
                checked={goalInput.powerSong}
                onChange={(powerSong) => updateGoal({ powerSong })}
              />
              {event && (
                <DeckSwitchRow
                  label={tr("powerEvent")}
                  checked={goalInput.eventParameter}
                  onChange={(eventParameter) => updateGoal({ eventParameter })}
                />
              )}
            </div>
          )}
          {useModernArena && effectiveArenaObjective === "sections" ? null : (isAdvancedMode || goalInput.gekisouRanks !== undefined || (goalInput.gekisouRank ?? 1) !== 1) && isNetworkInput(effectiveInput) && (!capabilities || capabilities.gekisouRank ? (
            <div className="dc-sub-stack">
              {goalInput.gekisouRanks === undefined ? (
                <DeckSelect
                  label={tr("gekisouRankLabel")}
                  value={goalInput.gekisouRank ?? 1}
                  onChange={(gekisouRank) => updateGoal({ gekisouRank })}
                  options={[1, 2, 3, 4, 5].map((place) => ({
                    value: place,
                    label: tr("gekisouRankOption", { n: place }),
                  }))}
                />
              ) : (
                <div className="dc-arena-missions">
                  {([0, 1, 2] as const).map((idx) => (
                    <DeckSelect
                      key={idx}
                      label={tr("gekisouRangeRankLabel", { range: idx + 1 })}
                      value={goalInput.gekisouRanks![idx]}
                      onChange={(place) => {
                        const base = goalInput.gekisouRanks ?? [1, 1, 1];
                        const next: [number, number, number] = [base[0], base[1], base[2]];
                        next[idx] = place;
                        updateGoal({ gekisouRanks: next });
                      }}
                      options={[1, 2, 3, 4, 5].map((place) => ({
                        value: place,
                        label: tr("gekisouRankOption", { n: place }),
                      }))}
                    />
                  ))}
                </div>
              )}
              {(!capabilities || capabilities.gekisouRangeRanks) && (
                <DeckSwitchRow
                  label={tr("gekisouPerRangeToggle")}
                  checked={goalInput.gekisouRanks !== undefined}
                  onChange={(perRange) => {
                    if (perRange) {
                      const fallback = goalInput.gekisouRank ?? 1;
                      updateGoal({ gekisouRanks: [fallback, fallback, fallback] });
                    } else {
                      const first = goalInput.gekisouRanks?.[0] ?? goalInput.gekisouRank ?? 1;
                      const { gekisouRanks: _unused, ...rest } = goalInput;
                      setGoalInput({ ...rest, gekisouRank: first });
                    }
                  }}
                />
              )}
            </div>
          ) : <p className="dc-field-hint">{tr("rankFixed")}</p>)}
          {isAdvancedMode && readsAccuracy(effectiveInput) && (
            <details className="dc-play-style">
              <summary className="dc-play-style-summary interactive">
                <span className="dc-play-style-title">
                  <Icon name="tune" className="h-[18px] w-[18px] text-muted" />
                  <span>{composer("advanced")}</span>
                </span>
                <Icon name="chevronDown" className="dc-play-style-chevron h-[18px] w-[18px]" />
              </summary>
              <div className="dc-play-style-body">
                {supportsFrameRate(effectiveInput) && (!capabilities || (capabilities.frameRates?.length ?? 0) > 0) && (
                  <DeckSegmented
                    label={tr("frameRateLabel")}
                    size="small"
                    value={String(effectiveFrameRate(effectiveInput))}
                    onChange={(raw: string) => updateGoal({ frameRate: Number(raw) as DeckFrameRate })}
                    options={DECK_FRAME_RATES.map((hz) => ({
                      value: String(hz),
                      label: tr("frameRateOption", { hz }),
                    }))}
                  />
                )}
                <div className="dc-slider-field">
                  <div className="dc-slider-head">
                    <span>{tr("greatRate", { n: effectiveInput.greatPercent })}</span>
                    <strong>{effectiveInput.greatPercent}%</strong>
                  </div>
                  <Slider
                    size="small"
                    min={0}
                    max={playsGekisou(effectiveInput) ? 100 - effectiveInput.justPercent : Math.max(0, 100 - (effectiveInput.goodPercent ?? 0) - (effectiveInput.badPercent ?? 0) - (effectiveInput.missPercent ?? 0))}
                    value={effectiveInput.greatPercent}
                    aria-label={tr("greatRate", { n: effectiveInput.greatPercent })}
                    onChange={(_, next) => updateGoal({ greatPercent: Array.isArray(next) ? next[0] ?? 0 : next })}
                  />
                </div>
                {!playsGekisou(effectiveInput) && effectiveInput.playMode !== "pattern" && (!capabilities || capabilities.accuracy.good) && (
                  <div className="dc-field-pair">
                    <DeckNumberField
                      label={`${tr("goodRate")} (%)`}
                      min={0}
                      max={Math.max(0, 100 - effectiveInput.greatPercent - (effectiveInput.badPercent ?? 0) - (effectiveInput.missPercent ?? 0))}
                      step={1}
                      inputMode="numeric"
                      value={effectiveInput.goodPercent ?? 0}
                      onChange={(val) => updateGoal({ goodPercent: val === null ? 0 : Math.min(100, Math.max(0, Math.trunc(val))) })}
                    />
                    <DeckNumberField
                      label={`${tr("badRate")} (%)`}
                      min={0}
                      max={Math.max(0, 100 - effectiveInput.greatPercent - (effectiveInput.goodPercent ?? 0) - (effectiveInput.missPercent ?? 0))}
                      step={1}
                      inputMode="numeric"
                      value={effectiveInput.badPercent ?? 0}
                      onChange={(val) => updateGoal({ badPercent: val === null ? 0 : Math.min(100, Math.max(0, Math.trunc(val))) })}
                    />
                    <DeckNumberField
                      label={`${tr("missRate")} (%)`}
                      min={0}
                      max={Math.max(0, 100 - effectiveInput.greatPercent - (effectiveInput.goodPercent ?? 0) - (effectiveInput.badPercent ?? 0))}
                      step={1}
                      inputMode="numeric"
                      value={effectiveInput.missPercent ?? 0}
                      onChange={(val) => updateGoal({ missPercent: val === null ? 0 : Math.min(100, Math.max(0, Math.trunc(val))) })}
                    />
                  </div>
                )}
                {playsGekisou(effectiveInput) && (
                  <div className="dc-slider-field">
                    <div className="dc-slider-head">
                      <span>{tr("justRate", { n: effectiveInput.justPercent })}</span>
                      <strong>{effectiveInput.justPercent}%</strong>
                    </div>
                    <Slider
                      size="small"
                      min={0}
                      max={100 - effectiveInput.greatPercent}
                      value={effectiveInput.justPercent}
                      aria-label={tr("justRate", { n: effectiveInput.justPercent })}
                      onChange={(_, next) => updateGoal({ justPercent: Array.isArray(next) ? next[0] ?? 0 : next })}
                    />
                  </div>
                )}
                {capabilities && (!capabilities.accuracy.great || playsGekisou(effectiveInput) && !capabilities.accuracy.just)
                  ? <p className="dc-field-hint">{tr("accuracyComing")}</p>
                  : <p className="dc-field-hint">{tr(playsGekisou(effectiveInput) ? "accuracyNoteGekisou" : "accuracyNote")}</p>}
                {playsGekisou(effectiveInput) && (
                  <div className="dc-sub-stack">
                    {(!capabilities || capabilities.minComboBonus) && (
                      <DeckNumberField
                        label={tr("minComboBonusLabel")}
                        min={1}
                        max={MAX_GEKISO_INPUT_COUNT}
                        step={1}
                        inputMode="numeric"
                        value={goalInput.minComboBonus ?? 1}
                        onChange={(val) => updateGoal({ minComboBonus: val === null ? 1 : Math.trunc(val) })}
                      />
                    )}
                    {(!capabilities || capabilities.minJustWindow) && (() => {
                      const canPartial = !capabilities || capabilities.justWindowCoverage === true;
                      const activeMode: DeckJustWindowMode = goalInput.justWindowMode
                        ?? (((goalInput.justWindowPercent ?? 0) > 0 || (goalInput.justWindowMs ?? 0) > 0) ? "steady" : "off");
                      return (
                        <div className="dc-sub-stack">
                          <DeckSegmented
                            label={tr("justWindowLabel")}
                            size="small"
                            value={activeMode === "partial" && !canPartial ? "steady" : activeMode}
                            onChange={(justWindowMode: DeckJustWindowMode) =>
                              updateGoal({
                                justWindowMode,
                                ...(justWindowMode === "partial" && goalInput.justWindowCoveragePercent === undefined
                                  ? { justWindowCoveragePercent: DEFAULT_JUST_WINDOW_COVERAGE_PERCENT }
                                  : {}),
                              })
                            }
                            options={[
                              { value: "off" as const, label: tr("justWindowModeOff") },
                              { value: "steady" as const, label: tr("justWindowModeSteady") },
                              ...(canPartial ? [{ value: "partial" as const, label: tr("justWindowModePartial") }] : []),
                            ]}
                          />
                          {activeMode !== "off" && (
                            <div className="dc-field-pair">
                              <DeckSegmented
                                label={tr("justWindowUnitLabel")}
                                size="small"
                                value={goalInput.justWindowUnit ?? "percent"}
                                onChange={(justWindowUnit: "percent" | "ms") => updateGoal({ justWindowUnit })}
                                options={[
                                  { value: "percent" as const, label: tr("justWindowUnitPercent") },
                                  { value: "ms" as const, label: tr("justWindowUnitMs") },
                                ]}
                              />
                              {(goalInput.justWindowUnit ?? "percent") === "percent" ? (
                                <DeckNumberField
                                  label={tr("justWindowUnitPercent")}
                                  min={0}
                                  max={1000}
                                  step={1}
                                  inputMode="decimal"
                                  value={goalInput.justWindowPercent ?? 0}
                                  onChange={(val) => updateGoal({ justWindowPercent: val === null ? 0 : Math.max(0, val) })}
                                />
                              ) : (
                                <DeckNumberField
                                  label={tr("justWindowUnitMs")}
                                  min={0}
                                  max={1000}
                                  step={1}
                                  inputMode="decimal"
                                  value={goalInput.justWindowMs ?? 0}
                                  onChange={(val) => updateGoal({ justWindowMs: val === null ? 0 : Math.max(0, val) })}
                                />
                              )}
                            </div>
                          )}
                          {activeMode === "partial" && canPartial && (
                            <>
                              <DeckNumberField
                                label={tr("justWindowCoverageLabel")}
                                min={0}
                                max={100}
                                step={1}
                                inputMode="decimal"
                                value={goalInput.justWindowCoveragePercent ?? DEFAULT_JUST_WINDOW_COVERAGE_PERCENT}
                                onChange={(val) =>
                                  updateGoal({
                                    justWindowCoveragePercent: val === null ? 0 : Math.max(0, Math.min(100, val)),
                                  })
                                }
                              />
                              <div className="dc-field-pair">
                                <DeckNumberField
                                  label={tr("justWindowDurationLabel")}
                                  min={0}
                                  max={600}
                                  step={0.5}
                                  inputMode="decimal"
                                  value={goalInput.justWindowDurationSec ?? 0}
                                  onChange={(val) => updateGoal({ justWindowDurationSec: val === null ? 0 : Math.max(0, val) })}
                                />
                                <DeckNumberField
                                  label={tr("justWindowContinuousLabel")}
                                  min={0}
                                  max={600}
                                  step={0.5}
                                  inputMode="decimal"
                                  value={goalInput.justWindowContinuousSec ?? 0}
                                  onChange={(val) => updateGoal({ justWindowContinuousSec: val === null ? 0 : Math.max(0, val) })}
                                />
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })()}
                    {(!capabilities || capabilities.luckSampling) && (
                      <div className="dc-sub-stack">
                        <DeckSegmented
                          label={tr("luckSamplingLabel")}
                          size="small"
                          value={goalInput.luckSamplingMode ?? "auto"}
                          onChange={(luckSamplingMode: "auto" | "manual") => updateGoal({ luckSamplingMode })}
                          options={[
                            { value: "auto" as const, label: tr("luckSamplingAuto") },
                            { value: "manual" as const, label: tr("luckSamplingManual") },
                          ]}
                        />
                        {(goalInput.luckSamplingMode ?? "auto") === "manual" && (
                          <DeckNumberField
                            label={tr("luckSamplesCountLabel")}
                            min={0}
                            max={256}
                            step={1}
                            inputMode="numeric"
                            value={goalInput.luckSamples ?? 0}
                            onChange={(val) => updateGoal({ luckSamples: val === null ? 0 : Math.trunc(val) })}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}
                {isEventPayoffGoal(goal) && (isNetworkInput(effectiveInput) || solverGoalKind(effectiveInput) === "freeLive") && (
                  <div className="dc-sub-stack">
                    {(!capabilities || (capabilities.rewardRoomModes?.length ?? 0) > 0) && (
                      <DeckSegmented
                        label={tr("rewardRoomModeLabel")}
                        size="small"
                        value={goalInput.rewardRoomMode ?? (isNetworkInput(effectiveInput) ? "battle" : "solo")}
                        onChange={(rewardRoomMode: "battle" | "solo") => updateGoal({ rewardRoomMode })}
                        options={[
                          { value: "battle" as const, label: tr("rewardRoomBattle") },
                          { value: "solo" as const, label: tr("rewardRoomSolo") },
                        ]}
                      />
                    )}
                    {(goalInput.rewardRoomMode ?? (isNetworkInput(effectiveInput) ? "battle" : "solo")) === "battle" && (
                      <div className="dc-field-pair">
                        <DeckSelect
                          label={tr("rewardPlayersLabel")}
                          value={goalInput.rewardPlayers ?? 5}
                          onChange={(rewardPlayers) => updateGoal({ rewardPlayers })}
                          options={[1, 2, 3, 4, 5].map((count) => ({
                            value: count,
                            label: tr("rewardPlayersOption", { n: count }),
                          }))}
                        />
                        <DeckNumberField
                          label={tr("othersAverage")}
                          min={0}
                          inputMode="numeric"
                          placeholder={tr("othersAverageSame")}
                          value={goalInput.othersAverageScore}
                          onChange={(othersAverageScore) => updateGoal({ othersAverageScore })}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </details>
          )}
          <div className="dc-condition-actions">
            {(isAdvancedMode || activeConstraintCount > 0) && (
              <Button
                variant={activeConstraintCount > 0 ? "contained" : "outlined"}
                size="small"
                disabled={!activeBox || busy}
                onClick={openConstraints}
                startIcon={<Icon name="filter" className="h-[18px] w-[18px]" />}
              >
                {composer("searchConstraints")}
                {activeConstraintCount > 0 && <span className="dc-count">{activeConstraintCount}</span>}
              </Button>
            )}
            <Button
              variant="outlined"
              size="small"
              disabled={!box || busy}
              onClick={() => openPlayer()}
              startIcon={<Icon name="tune" className="h-[18px] w-[18px]" />}
            >
              {composer("playerBonuses")}
            </Button>
          </div>
        </>}
        run={<>
          {engineNotice()}
          {job.status === "running" ? (
            <Button
              className="dc-run-button"
              variant="text"
              size="large"
              fullWidth
              startIcon={<Icon name="pause" className="h-[18px] w-[18px]" />}
              onClick={solver.stop}
            >
              {tr("solver.stop")}
            </Button>
          ) : (
            <Button
              className="dc-run-button"
              variant="contained"
              size="large"
              fullWidth
              startIcon={<Icon name="play" className="h-[18px] w-[18px]" />}
              disabled={busy || !ownedMembers.length || !canRun}
              onClick={runSolver}
            >
              {tr(job.status === "idle" ? "solver.start" : "solver.rerun")}
            </Button>
          )}
          {capabilities?.resume && job.status === "done" && job.answer.status === "ok" && job.answer.result && !job.answer.result.optimality.proven && !stale && (
            <Button variant="text" fullWidth disabled={busy || !canRun} onClick={solver.resume}>{tr("solver.resumeSearch")}</Button>
          )}
          {job.status !== "running" && (blocker ? <small className="dc-blocker">{blocker}</small> : !ownedMembers.length && <small className="dc-blocker">{tr("solver.membersRequired")}</small>)}
        </>}
        results={<div ref={teamPanel} className="dc-team-body">
          {job.status !== "idle" ? <DeckResult locale={locale} model={engineModel} job={job} goal={goal} rateBasis={rateBasis} stale={stale} timeLimit={goalInput.timeLimit} box={activeBox} catalog={catalog} linked={linked && !theoreticalMode} busy={busy}
            theoreticalMode={theoreticalMode} growthByTeam={solver.growthByTeam} onEvaluateGrowth={capabilities?.teamGrowth ? solver.evaluateGrowth : undefined}
            onStop={solver.stop} onRerun={runSolver} songNames={Object.fromEntries([...songs.map(song => [song.id, song.title] as const), ...arenas.map(arena => [-arena.id, songs.find(song => song.id === arena.musicId)?.title ?? String(arena.musicId)] as const)])} onEditCard={openCardEditor} onPlayer={openPlayer} onAnswerAll={(keys, name, value) => void answerAll(keys, name, value)} />
          : <div className="dc-empty-team">
              <h3>{composer(ownedMembers.length ? "readyTitle" : ownedSnaps.length ? "emptyTitleMembers" : "emptyTitle")}</h3>
              <p>{ownedMembers.length ? composer("readyDescription")
                : linked ? (linkedSave.state.status === "ready" ? composer("emptyDescriptionLinked") : tr(linkedSave.state.status === "loading" ? "gameSave.loading" : "solver.saveNotReady"))
                : ownedSnaps.length ? composer("emptyDescriptionSnapsOnly") : composer("emptyDescription")}</p>
              {!ownedMembers.length && !linked && <div className="dc-empty-actions">
                <Button size="small" variant="contained" disabled={busy} onClick={openSavePicker} startIcon={<CollectionIcon name="game" />}>{tr("gameSave.importAction")}</Button>
                <Button size="small" variant="outlined" disabled={busy} onClick={openAddCards} startIcon={<CollectionIcon name="add" />}>{tr("addCardsAction")}</Button>
                <Button size="small" variant="text" disabled={busy} onClick={openScreenshotImport} startIcon={<CollectionIcon name="image" />}>{tr("screenshotImport")}</Button>
              </div>}
            </div>}
        </div>}
      />}
    <Modal historyNavigation={false} isOpen={setup} onClose={() => { setSetup(false); setAddCardsOnOpen(false); }} title={tr(box ? "storageChoice" : addCardsOnOpen ? "createBoxForCards" : "createBox")} closeLabel={tr("close")}>
      <div className="dw-dialog">
        <p className="dw-dialog-lead">{tr(box ? "storagePrompt" : "storagePromptCreate")}</p>
        {addCardsOnOpen && <p className="dc-field-hint">{tr("addCardsAfterSetup")}</p>}
        <div className="dw-storage-options">
          {(["local", "temporary"] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={choice === value}
              className={`dw-storage-card interactive ${choice === value ? "is-selected" : ""}`.trim()}
              onClick={() => setChoice(value)}
            >
              <strong>{tr(value)}</strong>
              <span>{tr(value === "local" ? "localNote" : "temporaryNote")}</span>
            </button>
          ))}
        </div>
        <p className="dc-field-hint">{tr("cloud.storageNote")}</p>
        {storage.error && (
          <div className="dw-alert" role="alert">
            <Icon name="info" className="h-5 w-5 shrink-0" />
            <span>{tr(`storageErrors.${storage.error}`)}</span>
          </div>
        )}
        <div className="dw-dialog-actions">
          <Button variant="text" onClick={() => { setSetup(false); setAddCardsOnOpen(false); }}>{tr("close")}</Button>
          <Button
            variant="contained"
            disabled={busy}
            onClick={async () => {
              if (await storage.start(choice)) {
                setSetup(false);
                if (page === "deck") setManagement(true);
              }
            }}
          >
            {tr(box ? "save" : addCardsOnOpen ? "continueAddCards" : "continue")}
          </Button>
        </div>
      </div>
    </Modal>
    <Modal historyNavigation={false} isOpen={management && box !== null} onClose={() => { setManagement(false); setAddCardsOnOpen(false); }} title={tr("boxTitle")} closeLabel={tr("close")} size="xl">{stored && box && <CloudBoxPanel locale={locale} server={server} box={stored} busy={busy} returnTo={returnTo} />}{stored && box && <BoxManager key={`${server}:${stored.id}`} locale={locale} box={stored} view={linked ? box : undefined} notice={saveNotice} mode={mode} busy={busy} commit={storage.commit} playerCatalogue={playerCatalogue} autoAddCards={addCardsOnOpen} onRecognize={openScreenshotImport} onImportSave={openSavePicker} onGuide={openGuide} onStorage={() => { setManagement(false); openStorage(); }} onDelete={() => { setManagement(false); setAddCardsOnOpen(false); setDeleting(true); }} {...catalog} />}</Modal>
    {box && <BoxCardEditor locale={locale} box={box} cardKey={editingCard?.key ?? null} focusFields={editingCard?.fields} busy={busy} commit={storage.commit} onClose={() => setEditingCard(null)} readOnly={linked} {...catalog} />}
    <MusicSelectDialog key={`songs:${server}`} locale={locale} songs={songs} open={songPicker} onClose={() => setSongPicker(false)}
      confirmSelection
      current={selectedSong ? { musicId: selectedSong.id, difficulty: goalInput.difficulty } : null} sortPage="deck-song"
      onSelect={selection => updateGoal({ musicId: selection.song.id, difficulty: selection.difficulty })} />
    <MusicSelectDialog key={`arena-songs:${server}:${activeArenaBandId ?? 0}`} locale={locale} songs={arenaEligibleSongs} open={arenaPickerOpen} onClose={() => setArenaPickerOpen(false)}
      current={filteredArenaPool[0] ?? null} sortPage="deck-arena-song"
      multiple={{
        entries: filteredArenaPool,
        max: isEventPayoffGoal(goal) ? 1 : (effectiveArenaMode === "shared" ? 5 : 20),
        onConfirm: (entries) => changeArenaPool([...entries]),
      }}
      onSelect={selection => {
        setArenaPool(prev => {
          const entry: DeckArenaSongEntry = { musicId: selection.song.id, difficulty: selection.difficulty };
          if (isEventPayoffGoal(goal)) return [entry];
          if (prev.some(item => item.musicId === entry.musicId && item.difficulty === entry.difficulty)) return prev;
          const max = effectiveArenaMode === "shared" ? 5 : 20;
          return [...prev, entry].slice(0, max);
        });
      }} />
    <Modal historyNavigation={false} isOpen={playerSettings && box !== null} onClose={closePlayer} title={tr("playerTitle")} closeLabel={tr("close")} size="xl">
      {stored && <PlayerStateManager key={`${server}:${stored.id}`} locale={locale} box={stored} view={linked ? box ?? undefined : undefined} catalogue={playerCatalogue} busy={busy} commit={storage.commit} focus={playerSettings ? playerFocus : null} embedded />}
    </Modal>
    <ScreenshotImport locale={locale} server={server} source={recognition.context?.source} sourceIssue={recognition.issue} box={box} mode={mode} catalog={catalog} isOpen={importing} onClose={() => { setImporting(false); setPendingScreenshots([]); }} onSave={saveScreenshot} pendingFiles={pendingScreenshots} onPendingFilesConsumed={() => setPendingScreenshots([])} />
    <CardBoxGuide key={`guide:${server}`} locale={locale} members={members} snaps={snaps} isOpen={guideOpen} onClose={() => setGuideOpen(false)} onStartImport={openScreenshotImport} />
    <GameSavePicker locale={locale} server={server} isOpen={savePicker} onClose={() => setSavePicker(false)} list={saveList} busy={busy} onLink={pickGameSave} returnTo={returnTo} onScreenshot={openScreenshotImport} />
    <Modal historyNavigation={false} isOpen={constraintsOpen} onClose={() => setConstraintsOpen(false)} title={composer("constraintsTitle")} closeLabel={tr("close")} size="lg">
      <div className="dw-dialog dc-options">
        <p className="dc-field-hint">{composer("constraintDescription")}</p>
        <DeckSwitchRow
          label={composer("noSnaps")}
          checked={noSnaps}
          onChange={setNoSnaps}
        />
        {isGekisouInput && (!capabilities || capabilities.minMissionMembers) && (
          <div className="dc-sub-stack">
            <span className="text-xs font-medium text-muted">{tr("minMissionMembersTitle")}</span>
            <div className="dc-arena-missions">
              {(["minMissionCombo", "minMissionLuck", "minMissionJust"] as const).map((labelKey, idx) => {
                const otherSum = minMissionMembers[0] + minMissionMembers[1] + minMissionMembers[2] - minMissionMembers[idx]!;
                return (
                  <DeckSelect
                    key={labelKey}
                    label={tr(labelKey)}
                    value={minMissionMembers[idx]!}
                    onChange={(count) => setMinMissionMembers((prev) => {
                      const next: [number, number, number] = [prev[0], prev[1], prev[2]];
                      next[idx] = count;
                      return next;
                    })}
                    options={[0, 1, 2, 3, 4, 5].map((count) => ({
                      value: count,
                      label: String(count),
                      disabled: count + otherSum > 5,
                    }))}
                  />
                );
              })}
            </div>
          </div>
        )}
        <div className="dc-constraint-toolbar">
          {ownedMembers.length > 0 && ownedSnaps.length > 0 && (
            <DeckSegmented
              size="small"
              fullWidth={false}
              ariaLabel={composer("constraintKind")}
              value={shownConstraintKind}
              onChange={setConstraintKind}
              options={(["member", "snap"] as const).map((kind) => ({
                value: kind,
                label: tr(kind),
              }))}
            />
          )}
          <DeckSegmented
            size="small"
            fullWidth={false}
            ariaLabel={composer("constraintsTitle")}
            value={constraintFilter}
            onChange={setConstraintFilter}
            options={(["all", "required", "excluded"] as const).map((value) => ({
              value,
              label:
                value === "all"
                  ? composer("constraintAll")
                  : value === "required"
                    ? `${composer("constraintRequired")}${requiredConstraintCount ? ` (${requiredConstraintCount})` : ""}`
                    : `${composer("constraintExcluded")}${excluded.length ? ` (${excluded.length})` : ""}`,
            }))}
          />
        </div>
        <CardFilters locale={locale} kind={shownConstraintKind === "member" ? "member" : "support"} controller={constraintCards} variant="card" searchPlaceholder={tr("searchCards")} />
        <div className="dc-constraint-list">
          {constraintCards.sorted.map(({ card }) => {
            const isLeader = leaderKey === card.key;
            const isRequired = required.includes(card.key);
            const isExcluded = excluded.includes(card.key);
            const memberRequiredCount = required.filter((key) => activeBox?.cards.find((other) => other.key === key)?.kind === card.kind).length;
            return (
              <div key={card.key} className="dc-constraint-card">
                <BoxArtwork card={card} catalog={catalog} locale={locale} square />
                <div className="dc-constraint-info">
                  <strong>{cardTitle(card, catalog)}</strong>
                  <small>{cardSubtitle(card, catalog)}</small>
                </div>
                <div className="dc-constraint-actions">
                  {card.kind === "member" && (
                    <button
                      type="button"
                      className="filter-option dc-constraint-chip"
                      aria-pressed={isLeader}
                      disabled={memberRequiredCount >= 5 && !isRequired && !isLeader}
                      onClick={() => {
                        const next = toggleLeaderSelection({ leaderKey, required, excluded }, card.key);
                        setLeaderKey(next.leaderKey);
                        setRequired(next.required);
                        setExcluded(next.excluded);
                      }}
                    >
                      {isLeader && <Icon name="check" className="h-4 w-4" />}
                      <span>{composer("leaderShort")}</span>
                    </button>
                  )}
                  {(card.kind === "member" || !noSnaps) && (
                    <button
                      type="button"
                      className="filter-option dc-constraint-chip"
                      aria-pressed={isRequired}
                      disabled={isExcluded || (memberRequiredCount >= 5 && !isRequired)}
                      onClick={() => {
                        const next = toggleRequiredSelection({ leaderKey, required }, card.key);
                        setLeaderKey(next.leaderKey);
                        setRequired(next.required);
                      }}
                    >
                      {isRequired && <Icon name="check" className="h-4 w-4" />}
                      <span>{tr("required")}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="filter-option dc-constraint-chip dc-constraint-chip--exclude"
                    aria-pressed={isExcluded}
                    disabled={isRequired || isLeader}
                    onClick={() => toggle(excluded, card.key, setExcluded)}
                  >
                    {isExcluded && <Icon name="close" className="h-4 w-4" />}
                    <span>{tr("excluded")}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {!constraintCards.sorted.length && <p className="dc-field-hint">{tr("emptyCards")}</p>}
        <div className="dw-dialog-actions">
          {(activeConstraintCount > 0) && (
            <Button
              variant="text"
              onClick={() => {
                setLeaderKey(null);
                setRequired([]);
                setExcluded([]);
                setNoSnaps(false);
                setMinMissionMembers([0, 0, 0]);
              }}
            >
              {t(locale, "filter.reset")}
            </Button>
          )}
          <Button variant="contained" onClick={() => setConstraintsOpen(false)}>{tr("done")}</Button>
        </div>
      </div>
    </Modal>
    <Modal historyNavigation={false} isOpen={deleting} onClose={() => setDeleting(false)} title={tr("deleteBox")} closeLabel={tr("close")}>
      <div className="dw-dialog">
        <p className="dw-dialog-lead">{tr("deleteNote")}</p>
        <div className="dw-dialog-actions">
          <Button variant="text" onClick={() => setDeleting(false)}>{tr("close")}</Button>
          <Button
            variant="contained"
            color="error"
            disabled={busy}
            onClick={async () => {
              if (await storage.remove()) setDeleting(false);
            }}
          >
            {tr("confirmDelete")}
          </Button>
        </div>
      </div>
    </Modal>
    {activeCustomTemplate && effectiveCustomDraft && (
      <DeckManualEventDialog
        locale={locale}
        isOpen={customEventModalOpen}
        onClose={() => setCustomEventModalOpen(false)}
        template={activeCustomTemplate.template}
        draft={effectiveCustomDraft}
        onChange={setCustomEventDraft}
        onReset={() => setCustomEventDraft(activeCustomTemplate.template.defaultDraft)}
        bands={eventBandOptions}
        characters={eventCharacterOptions}
        catalog={catalog}
      />
    )}
  </div></ContentServerProvider>;
}
export default DeckWorkspace;
