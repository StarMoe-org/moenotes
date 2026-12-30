"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ArenaDeckTrendPanel from "@/components/events/arena-ranking/ArenaDeckTrendPanel";
import ArenaDistributionPanel from "@/components/events/arena-ranking/ArenaDistributionPanel";
import ArenaLeaderboardPanel from "@/components/events/arena-ranking/ArenaLeaderboardPanel";
import ArenaRewardsPanel from "@/components/events/arena-ranking/ArenaRewardsPanel";
import ArenaRulesPanel from "@/components/events/arena-ranking/ArenaRulesPanel";
import { ArenaStatusDot, collectStatusKey, eventStatusKey } from "@/components/events/arena-ranking/shared";
import { arenaErrorKind, useArenaLoad } from "@/components/events/arena-ranking/use-arena-load";
import SiriusLoader from "@/components/shared/SiriusLoader";
import type { AppLocale } from "@/config/locales";
import { GAME_SERVERS, type GameServer } from "@/config/servers";
import { t } from "@/i18n";
import type { ArenaCatalogViewModel, ArenaLeagueViewModel, ArenaSeasonViewModel } from "@/lib/arena/data";
import { selectDefaultArenaSeason } from "@/lib/arena/data";
import { replaceUrl } from "@/lib/browser/history";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import type { ArenaLatest, ArenaSummary, ArenaSummaryBand, DeckPowerLookup, RankdArena } from "@/lib/game-api/arena-ranking";
import { fetchArenaLatest, fetchArenas, fetchArenaSummary, GameApiError } from "@/lib/game-api/client";
import { getArenaRankingHref, parseArenaRankingSearch } from "@/lib/game-api/links";
import type { DeckCardLookup } from "@/lib/game-api/music-ranking";
import { formatAge, formatServerTimeInZone } from "@/lib/game-api/server";
import { useGameServer } from "@/lib/game-api/use-game-server";
import { usePollTick } from "@/lib/game-api/use-poll";
import { formatScheduleRange, scheduleStatus } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import { ContentServerProvider, useServerAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  arenaCatalogs: Partial<Record<GameServer, ArenaCatalogViewModel>>;
  deckCards: DeckCardLookup;
  deckPower: DeckPowerLookup;
  servers?: readonly GameServer[];
}

const ARENA_TABS = ["leaderboard", "distribution", "deckTrend", "rewards", "rules"] as const;
type ArenaTab = (typeof ARENA_TABS)[number];

const LIVE_EVENT = new Set(["feature", "nowOn", "aggregation"]);
const LIVE_COLLECT = new Set(["collecting", "finalizing"]);

export default function ArenaRankingTool(props: Props) {
  const availableServers = props.servers && props.servers.length > 0 ? props.servers : GAME_SERVERS;
  const [initial] = useState(() => (typeof window === "undefined" ? null : parseArenaRankingSearch(window.location.search)));
  const settingServer = useGameServer(props.locale, () => initial?.server ?? null);
  const [pickedServer, setPickedServer] = useState<GameServer | null>(null);
  const rawServer = pickedServer ?? settingServer;
  const server = rawServer ? (availableServers.includes(rawServer) ? rawServer : availableServers[0]!) : null;
  if (!server) return <SiriusLoader locale={props.locale} label={t(props.locale, "arenaRanking.loading")} className="paper min-h-40" />;
  return <ServerArenaRanking key={server} {...props} servers={availableServers} server={server} onPickServer={setPickedServer} />;
}

function ServerArenaRanking({ locale, arenaCatalogs, deckCards, deckPower, servers, server, onPickServer }: Props & {
  servers: readonly GameServer[];
  server: GameServer;
  onPickServer: (server: GameServer) => void;
}) {
  const [initial] = useState(() =>
    typeof window === "undefined" ? { server: null, season: null, band: null } : parseArenaRankingSearch(window.location.search),
  );
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const assetUrl = useServerAssetUrl(server);
  const numbers = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const seasons = arenaCatalogs[server]?.seasons ?? [];
  const defaultSeason = useMemo(() => selectDefaultArenaSeason(seasons, now), [seasons, now]);
  const [seasonId, setSeasonId] = useState<number | null>(() =>
    initial.season !== null && seasons.some((entry) => entry.id === initial.season) ? initial.season : null,
  );
  const season = useMemo(
    () => seasons.find((entry) => entry.id === seasonId) ?? defaultSeason,
    [seasons, seasonId, defaultSeason],
  );
  const [bandId, setBandId] = useState<number | null>(() =>
    initial.band !== null && season?.leagues.some((entry) => entry.bandId === initial.band) ? initial.band : null,
  );
  const league = season?.leagues.find((entry) => entry.bandId === bandId) ?? season?.leagues[0] ?? null;

  useEffect(() => {
    if (!season || !league) {
      replaceUrl(getArenaRankingHref(locale, { server }));
      return;
    }
    replaceUrl(getArenaRankingHref(locale, { server, season: season.id, band: league.bandId }));
  }, [locale, server, season, league]);

  const seasonLive = now !== null && season !== null && scheduleStatus(season.startAt, season.endAt, now) === "ongoing";
  const tick = usePollTick(seasonLive ? 60_000 : null);
  const [arenas, setArenas] = useState<RankdArena[]>([]);
  const [summaryState, setSummaryState] = useState<{ seasonId: number; data: ArenaSummary } | null>(null);
  const [latestMaxRanks, setLatestMaxRanks] = useState<Record<number, number>>({});
  const reportMaxRank = useCallback((band: number, maxRank: number) => {
    setLatestMaxRanks((current) => (current[band] === maxRank ? current : { ...current, [band]: maxRank }));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchArenas(server, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setArenas(Array.isArray(response.data.arenas) ? response.data.arenas : []);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [server, tick]);

  const [summaryAttempt, setSummaryAttempt] = useState(0);
  useEffect(() => {
    if (!season) return;
    const controller = new AbortController();
    let retryTimer: number | undefined;
    fetchArenaSummary(server, season.id, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setSummaryState({ seasonId: season.id, data: response.data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (arenaErrorKind(error) === "pending" && summaryAttempt < 2) {
          const seconds = error instanceof GameApiError && error.retryAfter ? error.retryAfter : 5;
          retryTimer = window.setTimeout(() => setSummaryAttempt((value) => value + 1), Math.min(Math.max(seconds, 2), 15) * 1000);
        }
      });
    return () => {
      controller.abort();
      window.clearTimeout(retryTimer);
    };
  }, [server, season, tick, summaryAttempt]);

  const summary = season && summaryState?.seasonId === season.id ? summaryState.data : null;
  const arenaEntry = season && league
    ? arenas.find((entry) => entry.seasonId === String(season.id) && entry.bandId === league.bandId) ?? null
    : null;
  const live = arenaEntry
    ? LIVE_COLLECT.has(arenaEntry.collectStatus) || LIVE_EVENT.has(arenaEntry.eventStatus)
    : seasonLive;

  const pickSeason = (id: number) => {
    setSeasonId(id);
    setBandId(null);
    setLatestMaxRanks({});
    setSummaryAttempt(0);
  };

  return (
    <ContentServerProvider server={server} servers={servers}>
      <div className="space-y-4">
        <section className="paper flex flex-col gap-2 p-2 sm:p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 items-center gap-2 text-caption text-muted">
              <span className="shrink-0">{t(locale, "arenaRanking.serverLabel")}</span>
              <select
                className="select-field min-w-0 max-w-full truncate"
                value={server}
                onChange={(event) => onPickServer(event.target.value as GameServer)}
              >
                {servers.map((entry) => (
                  <option key={entry} value={entry}>{t(locale, `gameServer.names.${entry}`)}</option>
                ))}
              </select>
            </label>
            {seasons.length > 0 && season && (
              <label className="flex min-w-0 items-center gap-2 text-caption text-muted">
                <span className="shrink-0">{t(locale, "arenaRanking.seasonLabel")}</span>
                <select
                  className="select-field min-w-0 max-w-full truncate"
                  value={season.id}
                  onChange={(event) => pickSeason(Number(event.target.value))}
                >
                  {seasons.map((entry) => (
                    <option key={entry.id} value={entry.id}>{entry.title}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {season && league && (
            <>
              <div className="tabs" role="tablist" aria-label={t(locale, "arenaRanking.bandLabel")}>
                {season.leagues.map((entry) => {
                  const bandSummary = summary?.bands?.find((band) => band.bandId === entry.bandId);
                  const bandMaxRank = bandSummary && bandSummary.maxRank > 0 ? bandSummary.maxRank : latestMaxRanks[entry.bandId];
                  const active = entry.bandId === league.bandId;
                  return (
                    <button
                      key={entry.bandId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setBandId(entry.bandId)}
                      className="tab"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {entry.bandId > 0 && (
                          <img src={assetUrl(getBandSmallIconUrl(entry.bandId))} alt="" className="h-4 w-4 shrink-0 object-contain" />
                        )}
                        {entry.color && (
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} aria-hidden="true" />
                        )}
                        <span>{entry.name}</span>
                        {bandMaxRank !== undefined && bandMaxRank > 0 && (
                          <span className="font-mono text-caption tabular-nums opacity-70">{numbers.format(bandMaxRank)}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-caption tabular-nums text-muted">
                {formatScheduleRange(season.startAt, season.endAt, locale, timeZone)}
              </p>
            </>
          )}
        </section>

        {season && league ? (
          <ArenaBoard
            key={`${season.id}:${league.bandId}`}
            locale={locale}
            server={server}
            season={season}
            league={league}
            arenaEntry={arenaEntry}
            summaryBand={summary?.bands?.find((band) => band.bandId === league.bandId) ?? null}
            deckCards={deckCards}
            deckPower={deckPower}
            live={live}
            onMaxRank={reportMaxRank}
          />
        ) : (
          <div className="paper p-4 text-center">
            <p className="text-sm text-muted">{t(locale, "arenaOverview.empty")}</p>
          </div>
        )}
      </div>
    </ContentServerProvider>
  );
}

function ArenaBoard({ locale, server, season, league, arenaEntry, summaryBand, deckCards, deckPower, live, onMaxRank }: {
  locale: AppLocale;
  server: GameServer;
  season: ArenaSeasonViewModel;
  league: ArenaLeagueViewModel;
  arenaEntry: RankdArena | null;
  summaryBand: ArenaSummaryBand | null;
  deckCards: DeckCardLookup;
  deckPower: DeckPowerLookup;
  live: boolean;
  onMaxRank: (band: number, maxRank: number) => void;
}) {
  const [tab, setTab] = useState<ArenaTab>("leaderboard");
  const assetUrl = useServerAssetUrl(server);
  const numbers = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const latestRequest = useCallback(
    (signal: AbortSignal) => fetchArenaLatest(server, season.id, league.bandId, signal),
    [server, season.id, league.bandId],
  );
  const { load: latestLoad, retry: retryLatest } = useArenaLoad<ArenaLatest>(latestRequest, live ? 60_000 : null);
  const latest = latestLoad.state === "ready" ? latestLoad.data : null;
  useEffect(() => {
    const maxRank = latest?.data.maxRank;
    if (maxRank !== undefined && maxRank > 0) onMaxRank(league.bandId, maxRank);
  }, [latest, league.bandId, onMaxRank]);
  const updatedAt = latest?.data.updatedAt || arenaEntry?.lastFetchedAt || null;
  const serverTime = latest?.serverTime ?? null;
  const maxRank = latest?.data.maxRank ?? summaryBand?.maxRank ?? null;
  const statusKey = collectStatusKey(arenaEntry?.collectStatus);
  const eventKey = eventStatusKey(arenaEntry?.eventStatus);

  return (
    <section className="paper overflow-hidden" aria-labelledby="arena-ranking-board-title">
      <div className="flex flex-col gap-1 border-b border-divider px-2 py-2 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="arena-ranking-board-title" className="text-subtitle text-ink">{league.name}</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted tabular-nums">
            {arenaEntry && (
              <span className="flex items-center gap-1.5">
                <ArenaStatusDot status={arenaEntry.collectStatus} />
                {t(locale, `eventTracker.collect.${statusKey}`)}
              </span>
            )}
            {eventKey && <span>{t(locale, `eventTracker.eventStatus.${eventKey}`)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption tabular-nums text-muted">
          {updatedAt !== null && (
            <span title={formatServerTimeInZone(updatedAt, server, locale)}>
              {t(locale, "music.ranking.updatedAgo", { time: formatAge(updatedAt, serverTime ?? Date.now(), locale) })}
              {latest?.data.stale && ` · ${t(locale, "arenaRanking.stale")}`}
              {latest?.data.frozen && ` · ${t(locale, "arenaRanking.frozen")}`}
            </span>
          )}
          {maxRank !== null && maxRank > 0 && (
            <span>{t(locale, "arenaRanking.participants", { count: numbers.format(maxRank) })}</span>
          )}
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label={t(locale, "arenaRanking.tabs.label")}>
        {ARENA_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className="tab"
          >
            {t(locale, `arenaRanking.tabs.${key}`)}
          </button>
        ))}
      </div>

      <div className="p-2 sm:p-4">
        {tab === "leaderboard" && (
          <ArenaLeaderboardPanel
            locale={locale}
            server={server}
            league={league}
            latestLoad={latestLoad}
            retry={retryLatest}
            deckCards={deckCards}
            deckPower={deckPower}
            assetUrl={assetUrl}
            finalQuality={arenaEntry?.finalQuality ?? null}
          />
        )}
        {tab === "distribution" && (
          <ArenaDistributionPanel
            locale={locale}
            server={server}
            season={season}
            league={league}
            live={live}
            assetUrl={assetUrl}
          />
        )}
        {tab === "deckTrend" && (
          <ArenaDeckTrendPanel
            locale={locale}
            server={server}
            season={season}
            league={league}
            deckCards={deckCards}
            assetUrl={assetUrl}
            live={live}
          />
        )}
        {tab === "rewards" && <ArenaRewardsPanel locale={locale} season={season} league={league} assetUrl={assetUrl} />}
        {tab === "rules" && <ArenaRulesPanel locale={locale} league={league} assetUrl={assetUrl} />}
      </div>
    </section>
  );
}
