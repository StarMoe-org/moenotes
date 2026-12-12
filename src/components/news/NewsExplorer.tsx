"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useEffect, useMemo, useState } from "react";
import type { GameServer } from "@/config/game-api";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import NewsCategoryBadge from "@/components/news/NewsCategoryBadge";
import {
  NEWS_CATEGORIES,
  isUpdatedSinceSeen,
  listAnnouncements,
  newsCategory,
  seenAnnouncements,
  type Announcement,
  type NewsCategory,
} from "@/lib/game-api/announcements";
import { GameApiError, fetchAnnouncements } from "@/lib/game-api/client";
import { formatAge, formatServerSchedule, isGameServer, parseGameSeconds } from "@/lib/game-api/server";
import { useGameServer } from "@/lib/game-api/use-game-server";
import { getRoutePathById } from "@/lib/route/registry";

interface Props {
  locale: AppLocale;
}

type Load =
  | { state: "loading" }
  | { state: "ready"; items: Announcement[]; fetchedAt: number | null; serverTime: number | null; stale: boolean }
  | { state: "error"; kind: "pending" | "upstream" | "failed" };

type Filter = "all" | NewsCategory;

export default function NewsExplorer({ locale }: Props) {
  const server = useGameServer(locale, () => {
    const requested = new URLSearchParams(window.location.search).get("server");
    return isGameServer(requested) ? requested : null;
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [seen, setSeen] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!server) return;
    const controller = new AbortController();
    setLoad({ state: "loading" });
    setSeen(seenAnnouncements(server));
    fetchAnnouncements(server, controller.signal)
      .then((response) => setLoad({
        state: "ready",
        items: listAnnouncements(response.data),
        fetchedAt: response.fetchedAt,
        serverTime: response.serverTime,
        stale: response.stale,
      }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ state: "error", kind: error instanceof GameApiError && (error.kind === "pending" || error.kind === "upstream") ? error.kind : "failed" });
      });
    return () => controller.abort();
  }, [server, attempt]);

  useEffect(() => {
    if (!server) return;
    setFilter("all");
    const url = new URL(window.location.href);
    if (url.searchParams.has("server") && url.searchParams.get("server") !== server) {
      url.searchParams.set("server", server);
      window.history.replaceState(window.history.state, "", url);
    }
  }, [server]);

  const items = load.state === "ready" ? load.items : [];
  const counts = useMemo(() => {
    const result = new Map<NewsCategory, number>();
    for (const item of items) result.set(newsCategory(item.category), (result.get(newsCategory(item.category)) ?? 0) + 1);
    return result;
  }, [items]);
  const shown = filter === "all" ? items : items.filter((item) => newsCategory(item.category) === filter);
  const detailPath = localizePath(getRoutePathById("news-detail"), locale);

  return (
    <div className="space-y-4">
      {load.state === "ready" && load.fetchedAt !== null && (
        <p className="text-caption text-muted">
          {t(locale, "news.checkedAgo", { time: formatAge(load.fetchedAt, load.serverTime ?? load.fetchedAt, locale) })}
        </p>
      )}

      {load.state === "ready" && items.length > 0 && (
        <div className="tabs" role="group" aria-label={t(locale, "news.categoryLabel")}>
          {(["all", ...NEWS_CATEGORIES] as const).filter((key) => key === "all" || counts.has(key)).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              className="tab"
            >
              {t(locale, `news.category.${key}`)}
              <span className="ml-2 font-mono opacity-70">{key === "all" ? items.length : counts.get(key)}</span>
            </button>
          ))}
        </div>
      )}

      {load.state === "loading" && (
        <SiriusLoader locale={locale} label={t(locale, "news.loading")} className="paper min-h-40" />
      )}

      {load.state === "error" && (
        <div className="paper p-4 text-center" role="alert">
          <p className="text-subtitle text-ink">{t(locale, `news.errors.${load.kind}`)}</p>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-7 text-muted">{t(locale, `news.errors.${load.kind}Hint`)}</p>
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="button button-primary mt-4"
          >
            {t(locale, "news.retry")}
          </button>
        </div>
      )}

      {load.state === "ready" && items.length === 0 && (
        <div className="paper p-4 text-center text-label text-muted">{t(locale, "news.empty")}</div>
      )}

      {server && shown.length > 0 && (
        <ul className="paper divide-y divide-divider">
          {shown.map((item) => (
            <li key={item.id}>
              <NewsListItem
                locale={locale}
                server={server}
                item={item}
                href={`${detailPath}?${new URLSearchParams({ server, id: item.id })}`}
                updated={isUpdatedSinceSeen(item, seen)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NewsListItem({ locale, server, item, href, updated }: { locale: AppLocale; server: GameServer; item: Announcement; href: string; updated: boolean }) {
  const start = parseGameSeconds(item.startAt);
  const end = parseGameSeconds(item.endAt);
  const [bannerFailed, setBannerFailed] = useState(false);
  return (
    <a href={href} className="interactive group flex min-w-0 items-center gap-2 p-2 sm:gap-4 sm:px-4">
      {item.bannerUrl && !bannerFailed && (
        <img
          className="aspect-[2/1] w-20 shrink-0 rounded-[2px] object-cover sm:w-36"
          src={item.bannerUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBannerFailed(true)}
        />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <NewsCategoryBadge locale={locale} category={newsCategory(item.category)} />
          {updated && (
            <span className="text-caption text-primary">{t(locale, "news.updated")}</span>
          )}
        </div>
        <p className="text-label text-ink [overflow-wrap:anywhere] group-hover:text-primary">{item.title}</p>
        {start !== null && (
          <p className="text-caption text-muted">
            {formatServerSchedule(start, end, server, locale)}
          </p>
        )}
      </div>
    </a>
  );
}
