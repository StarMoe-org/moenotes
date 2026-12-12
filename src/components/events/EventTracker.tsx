"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import EventBanner from "@/components/events/EventBanner";
import RankingList, { RankingLoading } from "@/components/music/RankingList";
import PlayerNamecard from "@/components/music/PlayerNamecard";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { serverAssetUrl } from "@/lib/assets/release";
import { replaceUrl } from "@/lib/browser/history";
import { eventPath } from "@/lib/events/links";
import type { EventViewModel } from "@/lib/events/data";
import {
  GameApiError,
  fetchChallengeRanking,
  fetchChallengeTotalRanking,
  fetchCurrentEvent,
  fetchEvent,
  fetchEvents,
  fetchPointRankingLatest,
  type GameApiResponse,
} from "@/lib/game-api/client";
import {
  challengeReadable,
  hasPointRanking,
  missingRanks,
  pointRankingReadable,
  rewardBoundaries,
  totalRankingReadable,
  type ChallengeRanking,
  type ChallengeTotalRanking,
  type PointRankingLatest,
  type RankdEvent,
} from "@/lib/game-api/events";
import { getEventTrackerHref, parseEventTrackerSearch } from "@/lib/game-api/links";
import { toRankingRows, type DeckCardLookup, type MusicRanking, type RankingRow } from "@/lib/game-api/music-ranking";
import { formatAge, formatServerSchedule, formatServerTimeInZone } from "@/lib/game-api/server";
import { useGameServer } from "@/lib/game-api/use-game-server";
import { usePollTick } from "@/lib/game-api/use-poll";
import { getRoutePathById } from "@/lib/route/registry";
import { useNow } from "@/lib/schedule/use-now";
import { entityServer, forServer, type ServerFaceted } from "@/lib/servers/facets";
import { ContentServerProvider, useServerAssetUrl } from "@/lib/servers/use-content-server";

export interface TrackerSong {
  title: string;
  jacketUrl: string;
  bandName: string;
  servers: GameServer[];
}

interface Props {
  locale: AppLocale;
  events: ServerFaceted<EventViewModel>[];
  songs: Record<string, TrackerSong>;
  deckCards: DeckCardLookup;
  servers: GameServer[];
}

type ErrorKind = "pending" | "upstream" | "failed";

type EventLoad =
  | { state: "loading" }
  | { state: "ready"; event: RankdEvent; serverTime: number | null }
  | { state: "none" }
  | { state: "error"; kind: ErrorKind };

const BOARD_POLL_MS = 60_000;
const EVENT_POLL_MS = 5 * 60_000;
const LIVE_EVENT = new Set(["feature", "nowOn", "aggregation"]);

function errorKind(error: unknown): ErrorKind {
  return error instanceof GameApiError && (error.kind === "pending" || error.kind === "upstream") ? error.kind : "failed";
}

export default function EventTracker(props: Props) {
  const [initial] = useState(() => typeof window === "undefined" ? null : parseEventTrackerSearch(window.location.search));
  const server = useGameServer(props.locale, () => initial?.server ?? null);
  if (!server) return <SiriusLoader locale={props.locale} label={t(props.locale, "eventTracker.loading")} className="paper min-h-40" />;
  return <ServerEvents key={server} {...props} server={server} />;
}

function ServerEvents({ locale, events, songs, deckCards, servers, server }: Props & { server: GameServer }) {
  const [initial] = useState(() => parseEventTrackerSearch(window.location.search));
  const linked = !initial.server || initial.server === server;
  const [pinned, setPinned] = useState(linked ? initial.event : null);
  const [song, setSong] = useState(linked ? initial.song : null);
  const [catalog, setCatalog] = useState<RankdEvent[]>([]);
  const [load, setLoad] = useState<EventLoad>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const eventTick = usePollTick(load.state === "ready" && LIVE_EVENT.has(load.event.eventStatus) ? EVENT_POLL_MS : null);

  useEffect(() => {
    const controller = new AbortController();
    setCatalog([]);
    fetchEvents(server, controller.signal).then(setCatalog).catch(() => undefined);
    return () => controller.abort();
  }, [server, attempt]);

  useEffect(() => {
    const controller = new AbortController();
    const request = pinned ? fetchEvent(server, pinned, controller.signal) : fetchCurrentEvent(server, controller.signal);
    request
      .then((response) => setLoad({ state: "ready", event: response.data, serverTime: response.serverTime }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof GameApiError && error.kind === "not_found") {
          setLoad({ state: "none" });
          return;
        }
        // A refresh that fails keeps the event on screen.
        setLoad((current) => (current.state === "ready" && (!pinned || current.event.eventId === pinned) ? current : { state: "error", kind: errorKind(error) }));
      });
    return () => controller.abort();
  }, [server, pinned, attempt, eventTick]);

  const event = load.state === "ready" ? load.event : null;
  const challenges = event?.challengeRankings ?? [];
  const challenge = challenges.find((entry) => entry.challengeMusicId === song) ?? challenges[0] ?? null;

  useEffect(() => {
    // Wait for the event, or a `?song=` not checked yet would be dropped.
    if (load.state === "loading") return;
    replaceUrl(getEventTrackerHref(locale, { server, event: pinned, song: song && challenge?.challengeMusicId === song ? song : null }));
  }, [locale, server, pinned, song, challenge, load.state]);

  const pickEvent = (eventId: string | null) => {
    setPinned(eventId);
    setSong(null);
    setLoad({ state: "loading" });
  };

  const eventName = (eventId: string) => {
    const entry = events.find((item) => String(item.id) === eventId);
    return entry ? forServer(entry, server).name : t(locale, "eventTracker.eventFallback", { id: eventId });
  };

  return (
    <div className="space-y-4">
      {catalog.length > 1 && (
        <label className="flex min-w-0 items-center gap-2 text-caption text-muted">
          <span className="shrink-0">{t(locale, "eventTracker.eventLabel")}</span>
          <select
            className="select-field min-w-0 max-w-full sm:max-w-72 truncate"
            value={pinned ?? ""}
            onChange={(change) => pickEvent(change.target.value || null)}
          >
            <option value="">{t(locale, "eventTracker.currentEvent")}</option>
            {catalog.map((entry) => (
              <option key={entry.eventId} value={entry.eventId}>
                {`${eventName(entry.eventId)} · ${t(locale, `eventTracker.eventStatus.${entry.eventStatus}`)}`}
              </option>
            ))}
          </select>
        </label>
      )}

      {load.state === "loading" && (
        <SiriusLoader locale={locale} label={t(locale, "eventTracker.loading")} className="paper min-h-40" />
      )}

      {load.state === "error" && (
        <Notice
          title={t(locale, `music.ranking.errors.${load.kind}`)}
          hint={t(locale, `music.ranking.errors.${load.kind}Hint`)}
          action={<RetryButton locale={locale} onClick={() => setAttempt((value) => value + 1)} />}
        />
      )}

      {load.state === "none" && (
        <Notice
          title={t(locale, pinned ? "eventTracker.notFound" : "eventTracker.noEvent")}
          hint={t(locale, pinned ? "eventTracker.notFoundHint" : "eventTracker.noEventHint")}
          action={pinned ? <RetryButton locale={locale} label={t(locale, "eventTracker.currentEvent")} onClick={() => pickEvent(null)} /> : undefined}
        />
      )}

      {event && (
        <>
          <EventHeader
            locale={locale}
            server={server}
            servers={servers}
            event={event}
            entry={events.find((item) => String(item.id) === event.eventId) ?? null}
            name={eventName(event.eventId)}
          />

          <section className="paper overflow-hidden" aria-labelledby="event-tracker-challenges">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4">
              <h2 id="event-tracker-challenges" className="text-subtitle text-ink">
                {t(locale, "eventTracker.challenges.title")}
              </h2>
            </div>
            {challenges.length === 0 ? (
              <p className="p-4 text-center text-label text-muted">{t(locale, "eventTracker.challenges.none")}</p>
            ) : (
              <>
                <SongTabs locale={locale} server={server} challenges={challenges} songs={songs} selected={challenge?.challengeMusicId ?? null} onSelect={setSong} />
                {challenge && (
                  <ChallengeBoard
                    key={`${server}:${event.eventId}:${challenge.challengeMusicId}`}
                    locale={locale}
                    server={server}
                    eventId={event.eventId}
                    challenge={challenge}
                    song={songs[challenge.musicId] ?? null}
                    cards={deckCards}
                    servers={servers}
                  />
                )}
              </>
            )}
          </section>

          {event.totalRanking && (
            <TotalRankingBoard
              key={`${server}:${event.eventId}:total`}
              locale={locale}
              server={server}
              eventId={event.eventId}
              board={event.totalRanking}
              cards={deckCards}
            />
          )}

          <PointRankingPanel key={`${server}:${event.eventId}`} locale={locale} server={server} event={event} servers={servers} />
        </>
      )}
    </div>
  );
}

function EventHeader({ locale, server, servers, event, entry, name }: {
  locale: AppLocale;
  server: GameServer;
  servers: GameServer[];
  event: RankdEvent;
  entry: ServerFaceted<EventViewModel> | null;
  name: string;
}) {
  const shown = entry ? forServer(entry, server) : null;
  const source = entityServer(entry, server);
  const art = { name, bannerUrl: shown?.bannerUrl ?? "", logoUrl: shown?.logoUrl ?? "", backgroundUrl: shown?.backgroundUrl ?? "" };

  return (
    <div className="paper overflow-hidden">
      <div className="grid gap-0 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 self-center overflow-hidden">
          <ContentServerProvider server={source} servers={servers}>
            <EventBanner event={art} alt={t(locale, "events.bannerAlt", { name })} eager />
          </ContentServerProvider>
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-2 p-2 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip tone={event.eventStatus === "nowOn" ? "live" : event.eventStatus === "aggregation" || event.eventStatus === "feature" ? "wait" : "done"}>
              {t(locale, `eventTracker.eventStatus.${event.eventStatus}`)}
            </StatusChip>
            <span className="font-mono text-caption text-muted">#{event.eventId}</span>
          </div>
          <h2 className="text-subtitle text-ink sm:text-heading">{name}</h2>
          <p className="text-caption tabular-nums text-muted">
            {formatServerSchedule(event.startAt, event.endAt, server, locale)}
          </p>
          <Countdown locale={locale} event={event} />
          {entry?.servers.includes(server) && (
            <a
              href={localizePath(eventPath(Number(event.eventId)), locale)}
              className="w-fit text-caption text-primary underline-offset-4 hover:underline"
            >
              {t(locale, "eventTracker.openEvent")}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function Countdown({ locale, event }: { locale: AppLocale; event: RankdEvent }) {
  const now = useNow(1000);
  if (now === null) return null;
  const countingEnd = event.endAt + (event.aggregationSeconds ?? 0) * 1000;
  const [key, target] = now < event.startAt
    ? ["startsIn", event.startAt] as const
    : now < event.endAt
      ? ["endsIn", event.endAt] as const
      : now < countingEnd
        ? ["countingEndsIn", countingEnd] as const
        : [null, 0] as const;
  if (!key) return null;
  return (
    <p className="text-label text-ink">
      {t(locale, `eventTracker.countdown.${key}`)}{" "}
      <span className="font-mono tabular-nums text-primary">{formatDuration(locale, target - now)}</span>
    </p>
  );
}

function formatDuration(locale: AppLocale, ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const clock = [Math.floor((total % 86_400) / 3600), Math.floor((total % 3600) / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
  return days > 0 ? t(locale, "eventTracker.countdown.daysClock", { days, clock }) : clock;
}

function SongTabs({ locale, server, challenges, songs, selected, onSelect }: {
  locale: AppLocale;
  server: GameServer;
  challenges: ChallengeRanking[];
  songs: Record<string, TrackerSong>;
  selected: string | null;
  onSelect: (challengeMusicId: string) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto border-b border-divider px-2 sm:px-4" role="tablist" aria-label={t(locale, "eventTracker.challenges.songs")}>
      {challenges.map((entry, index) => {
        const song = songs[entry.musicId];
        const active = entry.challengeMusicId === selected;
        return (
          <button
            key={entry.challengeMusicId}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(entry.challengeMusicId)}
            className={`flex min-w-40 max-w-60 shrink-0 items-center gap-2 border-b-2 p-2 text-left ${active ? "border-primary bg-primary-light" : "border-transparent hover:bg-subtle"}`}
          >
            <SongJacket song={song} server={server} className="h-11 w-11" />
            <span className="min-w-0">
              <span className="block text-caption text-muted">{t(locale, "eventTracker.challenges.songNumber", { n: index + 1 })}</span>
              <span className={`block truncate text-label ${active ? "text-primary" : "text-ink"}`}>
                {song?.title || t(locale, "eventTracker.songFallback", { id: entry.musicId })}
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-caption text-muted">
                <StatusDot status={entry.collectStatus} />
                {t(locale, `eventTracker.collect.${entry.collectStatus}`)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SongJacket({ song, server, className }: { song: TrackerSong | undefined | null; server: GameServer; className: string }) {
  const source = song?.servers.length && !song.servers.includes(server) ? song.servers[0]! : server;
  return song?.jacketUrl ? (
    <img className={`${className} shrink-0 rounded-[2px] border border-divider bg-track object-cover`} src={serverAssetUrl(song.jacketUrl, source)} alt="" loading="lazy" />
  ) : (
    <span className={`${className} placeholder-art shrink-0 rounded-[2px]`} aria-hidden="true" />
  );
}

type BoardLoad =
  | { state: "loading" }
  | { state: "ready"; response: GameApiResponse<unknown>; rows: RankingRow[] }
  | { state: "error"; kind: ErrorKind | "notStarted" | "disabled" | "missed" | "unknown" };

function useChallengeBoard(request: ((signal: AbortSignal) => Promise<GameApiResponse<MusicRanking>>) | null, live: boolean) {
  const tick = usePollTick(live ? BOARD_POLL_MS : null);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<BoardLoad>({ state: "loading" });

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    let retry: number | undefined;
    request(controller.signal)
      .then((response) => setLoad({ state: "ready", response, rows: toRankingRows(response.data, "response") }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const kind = error instanceof GameApiError ? error.kind : "";
        const mapped = kind === "challenge_not_started" ? "notStarted"
          : kind === "challenge_ranking_disabled" ? "disabled"
            : kind === "challenge_not_collected" ? "missed"
              : kind === "challenge_ranking_unknown" ? "unknown"
                : errorKind(error);
        if (mapped === "pending" && attempt === 0) {
          const seconds = error instanceof GameApiError && error.retryAfter ? error.retryAfter : 5;
          retry = window.setTimeout(() => setAttempt((value) => value + 1), Math.min(Math.max(seconds, 2), 15) * 1000);
          return;
        }
        // A failed refresh keeps the last board on screen.
        setLoad((current) => (current.state === "ready" ? current : { state: "error", kind: mapped }));
      });
    return () => {
      controller.abort();
      window.clearTimeout(retry);
    };
    // `request` changes with the board it loads; `attempt` and `tick` re-run it.
  }, [request, attempt, tick]);

  return { load, retry: () => setAttempt((value) => value + 1) };
}

function ChallengeBoard({ locale, server, eventId, challenge, song, cards, servers }: {
  locale: AppLocale;
  server: GameServer;
  eventId: string;
  challenge: ChallengeRanking;
  song: TrackerSong | null;
  cards: DeckCardLookup;
  servers: GameServer[];
}) {
  const readable = challengeReadable(challenge);
  const live = readable && (challenge.collectStatus === "collecting" || challenge.collectStatus === "finalizing");
  const request = useCallback(
    (signal: AbortSignal) => fetchChallengeRanking(server, eventId, challenge.challengeMusicId, signal),
    [server, eventId, challenge.challengeMusicId],
  );
  const { load, retry } = useChallengeBoard(readable ? request : null, live);
  const assetUrl = useServerAssetUrl(server);

  const boundaries = useMemo(() => rewardBoundaries(challenge), [challenge]);
  const top = load.state === "ready" ? load.rows : [];
  // A board the service never fetched reports `lastFetchedAt: 0`, not a missing field.
  const fetchedAt = (load.state === "ready" ? load.response.fetchedAt : null) || challenge.lastFetchedAt || null;
  const serverTime = load.state === "ready" ? load.response.serverTime : null;
  const finalQuality = load.state === "ready" ? load.response.finalQuality : null;
  const stale = load.state === "ready" ? load.response.stale : Boolean(challenge.stale);

  return (
    <div className="p-2 sm:px-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-2">
        <a href={song ? localizePath(`${getRoutePathById("music")}/${challenge.musicId}`, locale) : undefined} className="group flex min-w-0 items-center gap-2">
          <SongJacket song={song} server={server} className="h-14 w-14" />
          <span className="min-w-0">
            <span className="block truncate text-subtitle text-ink group-hover:text-primary">
              {song?.title || t(locale, "eventTracker.songFallback", { id: challenge.musicId })}
            </span>
            {song?.bandName && <span className="block truncate text-caption text-muted">{song.bandName}</span>}
          </span>
        </a>
        <div className="flex flex-col items-end gap-1 text-right text-caption text-muted">
          <span className="flex items-center gap-1.5">
            <StatusDot status={challenge.collectStatus} />
            {t(locale, `eventTracker.collect.${challenge.collectStatus}`)}
          </span>
          {fetchedAt !== null && (
            <span title={formatServerTimeInZone(fetchedAt, server, locale)}>
              {t(locale, "music.ranking.updatedAgo", { time: formatAge(fetchedAt, serverTime ?? Date.now(), locale) })}
              {stale && ` · ${t(locale, "eventTracker.stale")}`}
            </span>
          )}
        </div>
      </div>

      {!readable ? (
        <BoardNotice locale={locale} server={server} challenge={challenge} />
      ) : load.state === "loading" ? (
        <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />
      ) : load.state === "error" ? (
        load.kind === "pending" || load.kind === "upstream" || load.kind === "failed" ? (
          <Notice
            compact
            title={t(locale, `music.ranking.errors.${load.kind}`)}
            hint={t(locale, `music.ranking.errors.${load.kind}Hint`)}
            action={<RetryButton locale={locale} onClick={retry} />}
          />
        ) : (
          <BoardNotice locale={locale} server={server} challenge={{ ...challenge, collectStatus: load.kind === "notStarted" ? "pending" : load.kind }} />
        )
      ) : top.length === 0 ? (
        <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "music.ranking.empty")}</p>
      ) : (
        <RankingList locale={locale} rows={top} cards={cards} assetUrl={assetUrl} boundaries={boundaries} server={server} />
      )}

      {finalQuality === "lastSeen" && (
        <p className="mt-4 border-t border-divider px-2 pt-2 text-caption leading-6 text-muted">
          {t(locale, "eventTracker.challenges.lastSeen")}
        </p>
      )}
    </div>
  );
}

function BoardNotice({ locale, server, challenge }: { locale: AppLocale; server: GameServer; challenge: ChallengeRanking }) {
  const key = challenge.rankingEnabled ? challenge.collectStatus : "disabled";
  const start = challenge.effectiveStartAt;
  return (
    <Notice
      compact
      title={t(locale, `eventTracker.board.${key === "collecting" || key === "finalizing" || key === "archived" ? "pending" : key}`)}
      hint={key === "pending" && start ? t(locale, "eventTracker.board.startsAt", { time: formatServerTimeInZone(start, server, locale) }) : ""}
    />
  );
}

function totalNotice(status: string): "disabled" | "unknown" | "pending" | "missed" {
  return status === "disabled" || status === "unknown" || status === "missed" ? status : "pending";
}

function TotalRankingBoard({ locale, server, eventId, board, cards }: {
  locale: AppLocale;
  server: GameServer;
  eventId: string;
  board: ChallengeTotalRanking;
  cards: DeckCardLookup;
}) {
  const readable = totalRankingReadable(board);
  const status = board.collectStatus;
  const live = readable && (status === "collecting" || status === "finalizing");
  const request = useCallback(
    (signal: AbortSignal) => fetchChallengeTotalRanking(server, eventId, signal),
    [server, eventId],
  );
  const { load, retry } = useChallengeBoard(readable ? request : null, live);
  const assetUrl = useServerAssetUrl(server);

  const boundaries = useMemo(() => rewardBoundaries(board), [board]);
  const rows = load.state === "ready" ? load.rows : [];
  // A board the service never fetched reports `lastFetchedAt: 0`, not a missing field.
  const fetchedAt = (load.state === "ready" ? load.response.fetchedAt : null) || board.lastFetchedAt || null;
  const serverTime = load.state === "ready" ? load.response.serverTime : null;
  const finalQuality = load.state === "ready" ? load.response.finalQuality : null;
  const stale = load.state === "ready" ? load.response.stale : Boolean(board.stale);

  return (
    <section className="paper overflow-hidden" aria-labelledby="event-tracker-total">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4">
        <h2 id="event-tracker-total" className="text-subtitle text-ink">
          {t(locale, "eventTracker.total.title")}
        </h2>
        <div className="flex flex-col items-end gap-1 text-right text-caption text-muted">
          <span className="flex items-center gap-1.5">
            <StatusDot status={status} />
            {t(locale, `eventTracker.collect.${status}`)}
          </span>
          {fetchedAt !== null && (
            <span title={formatServerTimeInZone(fetchedAt, server, locale)}>
              {t(locale, "music.ranking.updatedAgo", { time: formatAge(fetchedAt, serverTime ?? Date.now(), locale) })}
              {stale && ` · ${t(locale, "eventTracker.stale")}`}
            </span>
          )}
        </div>
      </div>

      <div className="p-2 sm:px-4">
        {!readable ? (
          <p className="px-2 py-4 text-sm leading-7 text-muted">
            {t(locale, `eventTracker.total.${totalNotice(status)}`)}
          </p>
        ) : load.state === "loading" ? (
          <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />
        ) : load.state === "error" ? (
          load.kind === "pending" || load.kind === "upstream" || load.kind === "failed" ? (
            <Notice
              compact
              title={t(locale, `music.ranking.errors.${load.kind}`)}
              hint={t(locale, `music.ranking.errors.${load.kind}Hint`)}
              action={<RetryButton locale={locale} onClick={retry} />}
            />
          ) : (
            <p className="px-2 py-4 text-sm leading-7 text-muted">
              {t(locale, `eventTracker.total.${totalNotice(load.kind === "notStarted" ? "pending" : load.kind)}`)}
            </p>
          )
        ) : rows.length === 0 ? (
          <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "music.ranking.empty")}</p>
        ) : (
          <RankingList locale={locale} rows={rows} cards={cards} assetUrl={assetUrl} boundaries={boundaries} server={server} />
        )}

        {finalQuality === "lastSeen" && (
          <p className="mt-4 border-t border-divider px-2 pt-2 text-caption leading-6 text-muted">
            {t(locale, "eventTracker.challenges.lastSeen")}
          </p>
        )}
      </div>
    </section>
  );
}

function PointRankingPanel({ locale, server, event, servers }: { locale: AppLocale; server: GameServer; event: RankdEvent; servers: GameServer[] }) {
  const enabled = hasPointRanking(event);
  const readable = pointRankingReadable(event);
  const status = event.pointRanking?.collectStatus ?? event.collectStatus;
  const live = readable && (status === "collecting" || status === "finalizing" || status === "archiving");
  const tick = usePollTick(live ? BOARD_POLL_MS : null);
  const [latest, setLatest] = useState<GameApiResponse<PointRankingLatest> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!readable) return;
    const controller = new AbortController();
    fetchPointRankingLatest(server, event.eventId, controller.signal)
      .then((response) => {
        setLatest(response);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [server, event.eventId, readable, tick]);

  const numbers = new Intl.NumberFormat(locale);
  const data = latest?.data;
  const rows = (data?.rows ?? []).slice(0, 100);
  const missing = data ? missingRanks(data) : [];

  return (
    <section className="paper overflow-hidden" aria-labelledby="event-tracker-points">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4">
        <h2 id="event-tracker-points" className="text-subtitle text-ink">{t(locale, "eventTracker.points.title")}</h2>
        {enabled && (
          <span className="flex items-center gap-1.5 text-caption text-muted">
            <StatusDot status={status} />
            {t(locale, `eventTracker.collect.${status}`)}
          </span>
        )}
      </div>
      <div className="p-2 sm:px-4">
        {!enabled ? (
          <p className="px-2 py-4 text-sm leading-7 text-muted">{t(locale, "eventTracker.points.disabled")}</p>
        ) : !readable ? (
          <p className="px-2 py-4 text-sm leading-7 text-muted">{t(locale, `eventTracker.board.${status === "missed" ? "missed" : "pending"}`)}</p>
        ) : !data ? (
          failed
            ? <p className="px-2 py-4 text-label text-muted">{t(locale, "music.ranking.errors.failed")}</p>
            : <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />
        ) : (
          <>
            <p className="mb-2 px-2 text-right text-caption text-muted">
              {t(locale, "music.ranking.updatedAgo", { time: formatAge(data.updatedAt, latest.serverTime ?? Date.now(), locale) })}
              {data.stale && ` · ${t(locale, "eventTracker.points.interrupted")}`}
              {data.frozen && ` · ${t(locale, "eventTracker.points.frozen")}`}
            </p>
            <ol className="divide-y divide-divider">
              {rows.map((row, index) => {
                const profile = row.profile;
                const thumbnails = profile?.profileCard?.thumbnailUrl;
                const namecardImages = Array.isArray(thumbnails) ? thumbnails.length : 0;
                return (
                  <li key={`${row.rank}:${profile?.id ?? index}`} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-2 px-2 py-2">
                    <span className={`font-mono text-subtitle ${row.rank <= 3 ? "text-primary" : "text-ink"}`}>
                      {numbers.format(row.rank)}
                      {row.dup && <span className="ml-0.5 align-top text-caption text-muted" title={t(locale, "eventTracker.points.tied")}>=</span>}
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      {profile && namecardImages > 0 && (
                        <PlayerNamecard
                          server={server}
                          profileId={profile.profileId}
                          images={namecardImages}
                          playerName={profile.name ?? ""}
                          variant="thumbnail"
                          useRankingApi={true}
                        />
                      )}
                      <span className="truncate text-label text-ink">{profile?.name ?? ""}</span>
                    </span>
                    <span className="text-right font-mono text-label tabular-nums text-ink">{numbers.format(row.point)}</span>
                  </li>
                );
              })}
            </ol>
            {missing.length > 0 && (
              <p className="mt-2 px-2 text-caption text-muted">
                {t(locale, "eventTracker.points.notReturned", { ranks: missing.map((rank) => numbers.format(rank)).join(", ") })}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

const dotTone: Record<string, string> = {
  collecting: "bg-success-text",
  finalizing: "bg-primary",
  archiving: "bg-primary",
  archived: "bg-muted",
  pending: "bg-category1",
};

function StatusDot({ status }: { status: string }) {
  return <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone[status] ?? "bg-divider"}`} aria-hidden="true" />;
}

const chipTone = {
  live: "bg-primary-light text-primary-text",
  wait: "bg-tertiary-light text-tertiary-text",
  done: "bg-track text-muted",
};

function StatusChip({ tone, children }: { tone: keyof typeof chipTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[2px] px-2 py-1 text-caption ${chipTone[tone]}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

function Notice({ title, hint, action, compact = false }: { title: string; hint?: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={compact ? "px-2 py-4 text-center" : "paper p-4 text-center"} role="status">
      <p className={compact ? "text-label text-ink" : "text-subtitle text-ink"}>{title}</p>
      {hint && <p className="mx-auto mt-2 max-w-lg text-caption leading-6 text-muted">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

function RetryButton({ locale, onClick, label }: { locale: AppLocale; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="button button-secondary button-small"
    >
      {label ?? t(locale, "music.ranking.retry")}
    </button>
  );
}
