"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ModelPlayer } from "ournotes-player/live2d";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import ServerScope from "@/components/shared/ServerScope";
import { useContentServer } from "@/lib/servers/use-content-server";
import BaseFilters, { CharacterFilter, FilterButton, FilterSection, FilterToggle, toggleArrayItem } from "@/components/shared/BaseFilters";
import { closeFilterDrawer, openFilterDrawer, useQuickFilter } from "@/lib/filter/use-quick-filter";
import { fetchLive2DModels } from "@/lib/live2d/client";
import { findRequestedLive2DModel, getLive2DViewerHref, type Live2DModel } from "@/lib/live2d/models";
import Live2DStage from "@/components/tools/Live2DStage";

export interface Live2DCharacter {
  id: number;
  name: string;
  bandId: number;
  servers: GameServer[];
}

interface Props {
  locale: AppLocale;
  servers: GameServer[];
  characters: Live2DCharacter[];
  bands: Array<{ id: number; name: string; servers: GameServer[] }>;
  /** Per-server unreleased equippable costume base ids from local MasterData; applied purely in the browser. */
  blockedModelIds?: Partial<Record<GameServer, readonly string[]>>;
}

type ListState = { kind: "loading" } | { kind: "error"; detail: string } | { kind: "ready"; server: GameServer; models: Live2DModel[] };
type Kind = Live2DModel["kind"];
const KINDS: readonly Kind[] = ["story", "live", "side"];

type Subject = { character: number } | { side: string };

interface ModelEntry {
  model: Live2DModel;
  name: string;
  costume: string;
  searchText: string;
}

export default function Live2DViewer({ locale, servers, characters, bands, blockedModelIds }: Props) {
  const server = useContentServer(locale, servers);
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [listAttempt, setListAttempt] = useState(0);
  const [subject, setSubject] = useState<Subject | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedKinds, setSelectedKinds] = useState<Kind[]>([]);
  const [showLowQuality, setShowLowQuality] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setList({ kind: "loading" });
    setRestored(false);
    setModelId(null);
    setSubject(null);
    fetchLive2DModels(controller.signal, server, { blockedModelIds: blockedModelIds?.[server] }).then(
      (models) => setList({ kind: "ready", server, models }),
      (error: unknown) => {
        if (!controller.signal.aborted) setList({ kind: "error", detail: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => controller.abort();
  }, [listAttempt, server, blockedModelIds]);

  const currentList: ListState = list.kind === "ready" && list.server !== server ? { kind: "loading" } : list;

  const characterById = useMemo(
    () => new Map(characters.filter((character) => character.servers.includes(server)).map((character) => [character.id, character])),
    [characters, server],
  );
  const entries = useMemo<ModelEntry[]>(() => {
    if (list.kind !== "ready" || list.server !== server) return [];
    return list.models.map((model) => {
      const name = (model.characterId !== null ? characterById.get(model.characterId)?.name : undefined) ?? (model.sideName ?? model.id).replaceAll("_", " ");
      const costume = costumeLabel(locale, model);
      return { model, name, costume, searchText: [name, costume, model.id].join(" ").toLocaleLowerCase() };
    });
  }, [list, characterById, locale]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return entries.filter(({ model, searchText }) =>
      (showLowQuality || !model.lowQuality || model.id === modelId)
      && (selectedKinds.length === 0 || selectedKinds.includes(model.kind))
      && (!needle || searchText.includes(needle)));
  }, [entries, query, selectedKinds, showLowQuality, modelId]);
  const listed = useMemo(() => entries.filter(({ model }) => showLowQuality || !model.lowQuality).length, [entries, showLowQuality]);

  const bandGroups = useMemo(() => {
    const available = new Set(filtered.map(({ model }) => model.characterId).filter((id): id is number => id !== null));
    return bands
      .map((band) => ({ band, members: characters.filter((character) => character.bandId === band.id && available.has(character.id)) }))
      .filter((group) => group.members.length > 0);
  }, [filtered, bands, characters]);
  const sideNames = useMemo(
    () => [...new Set(filtered.map(({ model }) => model.sideName).filter((name): name is string => name !== null))].sort(),
    [filtered],
  );

  const costumesOf = useCallback(
    (owner: Subject) => filtered
      .filter(({ model }) => ("character" in owner ? model.characterId === owner.character : model.sideName === owner.side))
      .sort((a, b) => costumeOrder(a.model) - costumeOrder(b.model) || a.model.id.localeCompare(b.model.id)),
    [filtered],
  );
  const costumes = useMemo(() => (subject ? costumesOf(subject) : []), [subject, costumesOf]);
  const current = useMemo(() => entries.find((entry) => entry.model.id === modelId) ?? null, [entries, modelId]);

  useEffect(() => {
    if (list.kind !== "ready" || list.server !== server || restored) return;
    const found = findRequestedLive2DModel(window.location.search, list.models);
    if (found) {
      setModelId(found.id);
      setSubject(subjectOf(found));
    }
    setRestored(true);
  }, [list, restored, server]);

  useEffect(() => {
    if (!restored) return;
    const href = getLive2DViewerHref(locale, modelId ?? undefined);
    if (`${window.location.pathname}${window.location.search}` !== href) window.history.replaceState(window.history.state, "", href);
  }, [restored, modelId, locale]);

  const choose = (owner: Subject) => {
    setSubject(owner);
    const first = costumesOf(owner)[0];
    if (first) setModelId(first.model.id);
    if (window.matchMedia("(max-width: 1023px)").matches) closeFilterDrawer();
  };
  const isSubject = (owner: Subject) => subject !== null
    && ("character" in owner ? "character" in subject && subject.character === owner.character : "side" in subject && subject.side === owner.side);
  const hasActiveFilters = Boolean(query) || selectedKinds.length > 0 || showLowQuality;
  const resetFilters = useCallback(() => {
    setQuery("");
    setSelectedKinds([]);
    setShowLowQuality(false);
  }, []);

  const quickFilterContent = (
    <BaseFilters
      locale={locale}
      variant="plain"
      title={t(locale, "live2d.filterTitle")}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "live2d.searchPlaceholder")}
      resultCount={filtered.length}
      totalCount={listed}
      hasActiveFilters={hasActiveFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <FilterSection title={t(locale, "live2d.kindTitle")}>
        <div className="flex flex-wrap gap-2">
          <FilterButton active={selectedKinds.length === 0} onClick={() => setSelectedKinds([])}>{t(locale, "search.kinds.all")}</FilterButton>
          {KINDS.map((kind) => (
            <FilterButton key={kind} active={selectedKinds.includes(kind)} onClick={() => setSelectedKinds((previous) => toggleArrayItem(previous, kind))}>
              {t(locale, `live2d.kind.${kind}`)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>
      {bandGroups.map(({ band, members }) => (
        <CharacterFilter allLabel={t(locale, "search.kinds.all")}
          key={band.id}
          title={band.name}
          characters={members.map((character) => ({ id: character.id, name: character.name }))}
          selectedCharacters={subject && "character" in subject ? [subject.character] : []}
          onToggle={(id) => choose({ character: id })}
          showAll={false}
        />
      ))}
      {sideNames.length > 0 && (
        <FilterSection title={t(locale, "live2d.sideCharacters")}>
          <div className="flex flex-wrap gap-2">
            {sideNames.map((name) => (
              <FilterButton key={name} active={isSubject({ side: name })} onClick={() => choose({ side: name })}>
                <span className="capitalize">{name.replaceAll("_", " ")}</span>
              </FilterButton>
            ))}
          </div>
        </FilterSection>
      )}
      <FilterToggle checked={showLowQuality} onChange={setShowLowQuality} label={t(locale, "live2d.showLowQuality")} />
    </BaseFilters>
  );

  useQuickFilter(t(locale, "live2d.filterTitle"), quickFilterContent, [
    query, selectedKinds, showLowQuality, bandGroups, sideNames, subject, filtered.length, listed, hasActiveFilters, locale,
  ]);

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <div className="space-y-2 @container">
        <DataNotice locale={locale} />
      {current ? (
        <div className="grid min-w-0 gap-2 @4xl:grid-cols-[minmax(0,1fr)_19rem] @4xl:items-start">
          <ModelView
            key={current.model.id}
            locale={locale}
            entry={current}
            costumes={costumes.length > 0 ? costumes : [current]}
            onCostume={setModelId}
            onChooseCharacter={openFilterDrawer}
          />
        </div>
      ) : (
        <StageEmpty locale={locale} list={currentList} onChoose={openFilterDrawer} onRetry={() => setListAttempt((value) => value + 1)} />
      )}
      <p className="px-1 text-right text-caption text-muted">{t(locale, "live2d.credit")}</p>
      </div>
    </ServerScope>
  );
}

interface PlayerState {
  motions: string[];
  expressions: string[];
  motion: string;
  expression: string;
  hasPhysics: boolean;
  physics: boolean;
  breath: boolean;
  paused: boolean;
}

function ModelView({ locale, entry, costumes, onCostume, onChooseCharacter }: {
  locale: AppLocale;
  entry: ModelEntry;
  costumes: ModelEntry[];
  onCostume: (id: string) => void;
  onChooseCharacter: () => void;
}) {
  const { model } = entry;
  const [player, setPlayer] = useState<ModelPlayer | null>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [loop, setLoop] = useState(false);

  const read = useCallback((source: ModelPlayer) => setState({
    motions: source.motions, expressions: source.expressions, motion: source.motion, expression: source.expression,
    hasPhysics: source.hasPhysics, physics: source.physics, breath: source.breath, paused: source.paused,
  }), []);

  // A motion that ends hands over to the default motion without an event: follow the player's state.
  useEffect(() => {
    if (!player) return;
    read(player);
    const timer = window.setInterval(() => {
      if (player.disposed) return;
      setState((previous) => (!previous || (previous.motion === player.motion && previous.expression === player.expression && previous.paused === player.paused)
        ? previous
        : { ...previous, motion: player.motion, expression: player.expression, paused: player.paused }));
    }, 400);
    return () => window.clearInterval(timer);
  }, [player, read]);

  const act = (change: (source: ModelPlayer) => void) => {
    if (!player || player.disposed) return;
    change(player);
    read(player);
  };

  return (
    <>
      <Live2DStage locale={locale} manifestUrl={model.manifestUrl} onReady={setPlayer} />
      <aside className="paper min-w-0 space-y-2 p-2 @4xl:max-h-[80vh] @4xl:overflow-y-auto" aria-label={t(locale, "live2d.controls")}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-subtitle capitalize text-ink">{entry.name}</h2>
            <p className="mt-1 break-all font-mono text-caption text-muted">
              {model.id}{model.bytes > 0 ? ` · ${(model.bytes / (1024 * 1024)).toFixed(1)} MB` : ""}
            </p>
          </div>
          <button type="button" onClick={onChooseCharacter} className="button button-outline button-small">{t(locale, "live2d.chooseCharacter")}</button>
        </div>

        <ControlGroup title={t(locale, "live2d.costumes")}>
          <div className="flex flex-wrap gap-1.5">
            {costumes.map((costume) => (
              <button
                key={costume.model.id}
                type="button"
                title={costume.model.id}
                aria-pressed={costume.model.id === model.id}
                onClick={() => onCostume(costume.model.id)}
                className="filter-option max-w-full [overflow-wrap:anywhere]"
              >
                <span className="mr-1.5 text-caption opacity-70">{t(locale, `live2d.kind.${costume.model.kind}`)}</span>
                {costume.costume}
              </button>
            ))}
          </div>
        </ControlGroup>

        {state ? (
          <>
            <ControlGroup title={t(locale, "live2d.motions")}>
              <div className="grid max-h-48 grid-cols-2 overflow-y-auto">
                {state.motions.map((motion) => (
                  <button
                    key={motion}
                    type="button"
                    title={motion}
                    onClick={() => {
                      void (async () => {
                        if (!player || player.disposed) return;
                        if (player.ensureMotion) await player.ensureMotion(motion);
                        act((source) => source.playMotion(motion, { loop }));
                      })();
                    }}
                    aria-pressed={motion === state.motion}
                    className="interactive min-h-9 truncate px-2 text-left font-mono text-caption aria-pressed:bg-primary-light aria-pressed:text-primary-text"
                  >
                    {motion.replace(/^mtn_/, "")}
                  </button>
                ))}
              </div>
              <Toggle label={t(locale, "live2d.loop")} checked={loop} onChange={setLoop} />
            </ControlGroup>

            <ControlGroup title={t(locale, "live2d.expressions")}>
              {state.expressions.length === 0 ? (
                <p className="text-caption text-muted">{t(locale, "live2d.noExpressions")}</p>
              ) : (
                <div className="grid max-h-36 grid-cols-2 overflow-y-auto">
                  {state.expressions.map((expression) => (
                    <button
                      key={expression}
                      type="button"
                      title={expression}
                      onClick={() => act((source) => source.setExpression(expression))}
                      aria-pressed={expression === state.expression}
                      className="interactive min-h-9 truncate px-2 text-left font-mono text-caption aria-pressed:bg-primary-light aria-pressed:text-primary-text"
                    >
                      {expression.replace(/^exp_/, "")}
                    </button>
                  ))}
                </div>
              )}
            </ControlGroup>

            <ControlGroup title={t(locale, "live2d.options")}>
              <Toggle label={t(locale, "live2d.physics")} checked={state.physics} disabled={!state.hasPhysics} onChange={(on) => act((source) => { source.physics = on; })} />
              <Toggle label={t(locale, "live2d.breath")} checked={state.breath} onChange={(on) => act((source) => { source.breath = on; })} />
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => act((source) => (source.paused ? source.play() : source.pause()))} className="button button-outline button-small">
                  {t(locale, state.paused ? "live2d.resume" : "live2d.pause")}
                </button>
                <button
                  type="button"
                  onClick={() => act((source) => {
                    source.playMotion(source.defaultMotion);
                    if (source.defaultExpression) source.setExpression(source.defaultExpression);
                  })}
                  className="button button-outline button-small"
                >
                  {t(locale, "live2d.reset")}
                </button>
              </div>
            </ControlGroup>
          </>
        ) : (
          <p className="text-caption text-muted">{t(locale, "live2d.controlsWaiting")}</p>
        )}
      </aside>
    </>
  );
}

function DataNotice({ locale }: { locale: AppLocale }) {
  return (
    <aside className="flex gap-2 text-caption text-muted" aria-label={t(locale, "live2d.noticeTitle")}>
      <svg className="mt-0.5 h-4 w-4 shrink-0 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" />
      </svg>
      <p>
        <strong className="text-ink">{t(locale, "live2d.noticeTitle")}</strong>
        <span className="mx-1.5 text-muted">·</span>
        {t(locale, "live2d.notice")}
      </p>
    </aside>
  );
}

function ControlGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-caption text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-2 text-label text-ink ${disabled ? "opacity-45" : "cursor-pointer"}`}>
      <input type="checkbox" className="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function StageEmpty({ locale, list, onChoose, onRetry }: { locale: AppLocale; list: ListState; onChoose: () => void; onRetry: () => void }) {
  const empty = list.kind === "ready" && list.models.length === 0;
  return (
    <div className="paper grid min-h-40 place-items-center p-4">
      <div className="relative">
        {list.kind === "loading" && <SiriusLoader locale={locale} compact label={t(locale, "live2d.listLoading")} />}
        {list.kind === "error" && (
          <>
            <p className="text-label text-error">{t(locale, "live2d.listError")}</p>
            <button type="button" onClick={onRetry} className="button button-outline mt-2">{t(locale, "live2d.retry")}</button>
          </>
        )}
        {empty && <p className="text-label text-muted">{t(locale, "live2d.listEmpty")}</p>}
        {list.kind === "ready" && !empty && (
          <>
            <button
              type="button"
              onClick={onChoose}
              className="button button-primary"
            >
              {t(locale, "live2d.chooseCharacter")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function subjectOf(model: Live2DModel): Subject | null {
  if (model.characterId !== null) return { character: model.characterId };
  return model.sideName !== null ? { side: model.sideName } : null;
}

function costumeOrder(model: Live2DModel): number {
  const first = model.costume[0];
  const casual = first !== undefined && "token" in first && first.token === "casual" ? 0 : 1;
  return (model.lowQuality ? 20 : 0) + KINDS.indexOf(model.kind) * 2 + casual;
}

function costumeLabel(locale: AppLocale, model: Live2DModel): string {
  const words = model.costume.map((part) => ("token" in part ? t(locale, `live2d.costume.${part.token}`) : part.text)).filter(Boolean);
  if (model.lowQuality) words.push(t(locale, "live2d.lowQuality"));
  return words.length > 0 ? words.join(" · ") : t(locale, "live2d.costumeDefault");
}
