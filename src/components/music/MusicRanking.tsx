"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { gameApiConfig, type GameServer } from "@/config/game-api";
import type { AppLocale } from "@/config/locales";
import { PRIMARY_SERVER } from "@/config/servers";
import { t } from "@/i18n";
import RankingList, { RankingLoading } from "@/components/music/RankingList";
import TurnstileWidget from "@/components/shared/TurnstileWidget";
import { GameApiError, fetchMusicRanking, refreshMusicRanking } from "@/lib/game-api/client";
import { toRankingRows, type DeckCardLookup, type RankingRow } from "@/lib/game-api/music-ranking";
import { formatAge } from "@/lib/game-api/server";
import { useGameServer } from "@/lib/game-api/use-game-server";
import { useServerAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  musicId: number;
  cards: DeckCardLookup;
}

type Load =
  | { state: "loading" }
  | { state: "ready"; server: GameServer; rows: RankingRow[]; fetchedAt: number | null; serverTime: number | null; stale: boolean; bgRefreshing: boolean }
  | { state: "error"; kind: "pending" | "upstream" | "failed" };

type RefreshErrorKind =
  | "cooldown"
  | "rate_limited"
  | "turnstile_required"
  | "turnstile_failed"
  | "refresh_disabled"
  | "pending"
  | "upstream"
  | "failed";

interface RefreshError {
  kind: RefreshErrorKind;
  /** Seconds the server asked us to wait, for cooldown and rate limit errors. */
  retryAfter: number | null;
}

const AUTO_RETRIES = 1;
const DEFAULT_REFRESH_COOLDOWN = 60;
const REFRESH_ERROR_KINDS: ReadonlySet<string> = new Set<RefreshErrorKind>([
  "cooldown",
  "rate_limited",
  "turnstile_required",
  "turnstile_failed",
  "refresh_disabled",
  "pending",
  "upstream",
]);

function refreshErrorKind(error: unknown): RefreshErrorKind {
  if (error instanceof GameApiError && REFRESH_ERROR_KINDS.has(error.kind)) return error.kind as RefreshErrorKind;
  return "failed";
}

function refreshErrorMessage(locale: AppLocale, error: RefreshError, remaining: number): string {
  if (error.kind === "cooldown" || error.kind === "rate_limited") {
    const seconds = remaining > 0 ? remaining : error.retryAfter ?? DEFAULT_REFRESH_COOLDOWN;
    return t(locale, `music.ranking.refreshErrors.${error.kind}`, { seconds });
  }
  return t(locale, `music.ranking.refreshErrors.${error.kind}`);
}

export default function MusicRanking({ locale, musicId, cards }: Props) {
  const rootRef = useRef<HTMLElement | null>(null);
  const server = useGameServer(locale);
  const [visible, setVisible] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<RefreshError | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const cooldownUntilRef = useRef<number | null>(null);
  const refreshInFlightRef = useRef(false);
  const refreshRequestRef = useRef(0);
  const refreshControllerRef = useRef<AbortController | null>(null);
  const refreshSiteKey = gameApiConfig.turnstileSiteKey;
  const refreshAvailable = Boolean(refreshSiteKey);

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "300px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!server || !visible) return;
    const controller = new AbortController();
    let retryTimer: number | undefined;
    setLoad({ state: "loading" });
    fetchMusicRanking(server, musicId, controller.signal)
      .then((response) => setLoad({
        state: "ready",
        server,
        rows: toRankingRows(response.data),
        fetchedAt: response.fetchedAt,
        serverTime: response.serverTime,
        stale: response.stale,
        bgRefreshing: response.refreshing,
      }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const kind = error instanceof GameApiError && (error.kind === "pending" || error.kind === "upstream") ? error.kind : "failed";
        if (kind === "pending" && attempt < AUTO_RETRIES) {
          const seconds = error instanceof GameApiError && error.retryAfter ? error.retryAfter : 5;
          retryTimer = window.setTimeout(() => setAttempt((value) => value + 1), Math.min(Math.max(seconds, 2), 15) * 1000);
          return;
        }
        setLoad({ state: "error", kind });
      });
    return () => {
      controller.abort();
      window.clearTimeout(retryTimer);
    };
  }, [server, visible, musicId, attempt]);

  // Switching server or song drops the previous on-demand refresh: its request, challenge, error and cooldown.
  useEffect(() => {
    refreshControllerRef.current?.abort();
    refreshControllerRef.current = null;
    refreshRequestRef.current += 1;
    refreshInFlightRef.current = false;
    cooldownUntilRef.current = null;
    setAttempt(0);
    setChallengeOpen(false);
    setRefreshing(false);
    setRefreshError(null);
    setCooldownRemaining(0);
    setTurnstileResetKey((value) => value + 1);
  }, [server, musicId]);

  useEffect(() => () => {
    refreshControllerRef.current?.abort();
  }, []);

  const cooling = cooldownRemaining > 0;

  useEffect(() => {
    if (!cooling) return;
    const timer = window.setInterval(() => {
      const until = cooldownUntilRef.current;
      if (until === null) {
        setCooldownRemaining(0);
        return;
      }
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setCooldownRemaining(remaining);
      if (remaining <= 0) cooldownUntilRef.current = null;
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooling]);

  useEffect(() => {
    if (cooldownRemaining > 0) return;
    setRefreshError((current) => (current && (current.kind === "cooldown" || current.kind === "rate_limited") ? null : current));
  }, [cooldownRemaining]);

  const startCooldown = useCallback((seconds: number) => {
    const whole = Math.max(1, Math.ceil(seconds));
    cooldownUntilRef.current = Date.now() + whole * 1000;
    setCooldownRemaining(whole);
  }, []);

  const runRefresh = useCallback((token: string) => {
    if (!server || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const requestId = ++refreshRequestRef.current;
    refreshControllerRef.current?.abort();
    const controller = new AbortController();
    refreshControllerRef.current = controller;
    setRefreshing(true);
    setRefreshError(null);
    refreshMusicRanking(server, musicId, token, controller.signal)
      .then((response) => {
        if (refreshRequestRef.current !== requestId || controller.signal.aborted) return;
        refreshInFlightRef.current = false;
        refreshControllerRef.current = null;
        setLoad({
          state: "ready",
          server,
          rows: toRankingRows(response.data),
          fetchedAt: response.fetchedAt,
          serverTime: response.serverTime,
          stale: false,
          bgRefreshing: false,
        });
        setRefreshing(false);
        setChallengeOpen(false);
        setRefreshError(null);
        startCooldown(response.refreshCooldown ?? DEFAULT_REFRESH_COOLDOWN);
      })
      .catch((error: unknown) => {
        if (refreshRequestRef.current !== requestId || controller.signal.aborted) return;
        refreshInFlightRef.current = false;
        refreshControllerRef.current = null;
        setRefreshing(false);
        const kind = refreshErrorKind(error);
        const retryAfter = error instanceof GameApiError && error.retryAfter !== null && error.retryAfter > 0 ? Math.ceil(error.retryAfter) : null;
        if (kind === "cooldown" || kind === "rate_limited") {
          const seconds = retryAfter ?? DEFAULT_REFRESH_COOLDOWN;
          setRefreshError({ kind, retryAfter: seconds });
          setChallengeOpen(false);
          startCooldown(seconds);
          return;
        }
        setRefreshError({ kind, retryAfter: null });
        if (kind === "turnstile_failed" || kind === "turnstile_required") {
          // A Turnstile token is single-use; reset the widget so the reader can verify again.
          setTurnstileResetKey((value) => value + 1);
          return;
        }
        setChallengeOpen(false);
      });
  }, [server, musicId, startCooldown]);

  const handleTurnstileVerify = useCallback((token: string) => {
    runRefresh(token);
  }, [runRefresh]);

  const handleTurnstileExpire = useCallback(() => {
    setRefreshError({ kind: "turnstile_failed", retryAfter: null });
    setTurnstileResetKey((value) => value + 1);
  }, []);

  const handleTurnstileError = useCallback(() => {
    setRefreshError({ kind: "turnstile_failed", retryAfter: null });
  }, []);

  const rows = load.state === "ready" ? load.rows : [];
  const assetUrl = useServerAssetUrl(load.state === "ready" ? load.server : server ?? PRIMARY_SERVER);
  const canRequest = load.state === "ready" && !refreshing && !cooling && server !== null;

  const handleRefreshClick = () => {
    if (!canRequest) return;
    setRefreshError(null);
    if (challengeOpen) {
      setTurnstileResetKey((value) => value + 1);
      return;
    }
    setChallengeOpen(true);
  };

  const refreshLabel = refreshing
    ? t(locale, "music.ranking.refreshBusy")
    : cooling
      ? t(locale, "music.ranking.refreshCooldown", { seconds: cooldownRemaining })
      : t(locale, "music.ranking.refresh");

  return (
    <section ref={rootRef} className="paper overflow-hidden" aria-labelledby="music-ranking-title">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-3 py-2">
        <h3 id="music-ranking-title" className="text-subtitle">
          {t(locale, "music.ranking.title")}
        </h3>
        {refreshAvailable && (
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={!canRequest}
            aria-expanded={challengeOpen}
            className="button button-flat button-small"
          >
            {refreshLabel}
          </button>
        )}
      </div>

      <div className="px-2 py-2">
        {load.state === "ready" && load.fetchedAt !== null && (
          <p className="mb-2 px-2 text-right text-caption text-muted" title={new Date(load.fetchedAt).toLocaleString(locale)}>
            {t(locale, "music.ranking.updatedAgo", { time: formatAge(load.fetchedAt, load.serverTime ?? load.fetchedAt, locale) })}
            {load.bgRefreshing && ` · ${t(locale, "music.ranking.refreshing")}`}
          </p>
        )}

        {refreshAvailable && challengeOpen && (
          <div className="mb-2 rounded-[2px] border border-divider bg-subtle px-3 py-2">
            <p className="text-caption text-muted">{t(locale, "music.ranking.refreshPrompt")}</p>
            <TurnstileWidget
              locale={locale}
              siteKey={refreshSiteKey}
              resetKey={turnstileResetKey}
              onVerify={handleTurnstileVerify}
              onExpire={handleTurnstileExpire}
              onError={handleTurnstileError}
              className="mt-2 min-h-[65px]"
            />
          </div>
        )}

        {refreshError && (
          <p role="alert" className="mb-2 px-2 text-caption text-error">
            {refreshErrorMessage(locale, refreshError, cooldownRemaining)}
          </p>
        )}

        {load.state === "loading" && <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />}

        {load.state === "error" && (
          <div className="px-2 py-4 text-center" role="status">
            <p className="text-label text-ink">{t(locale, `music.ranking.errors.${load.kind}`)}</p>
            <p className="mx-auto mt-1.5 max-w-md text-caption text-muted">{t(locale, `music.ranking.errors.${load.kind}Hint`)}</p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="button button-flat button-small mt-4"
            >
              {t(locale, "music.ranking.retry")}
            </button>
          </div>
        )}

        {load.state === "ready" && rows.length === 0 && (
          <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "music.ranking.empty")}</p>
        )}

        {rows.length > 0 && load.state === "ready" && <RankingList key={load.server} locale={locale} rows={rows} cards={cards} assetUrl={assetUrl} server={load.server} />}
      </div>
    </section>
  );
}
