"use client";

import { useEffect, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import type { DetailNeighbors } from "@/lib/route/detail-neighbors";
import { getRoutePathById } from "@/lib/route/registry";
import { readQueryParam, safeReturnPath } from "@/lib/route/url-state";

export interface EntityPagerProps extends DetailNeighbors {
  locale: AppLocale;
  listRouteId: string;
  returnParam?: string;
  className?: string;
}

export default function EntityPager({ locale, previous, next, listRouteId, returnParam = "return", className = "" }: EntityPagerProps) {
  const listHref = localizePath(getRoutePathById(listRouteId), locale);
  // The static HTML links to the list; the browser then honours `?return=`.
  const [backHref, setBackHref] = useState<string>(listHref);
  useEffect(() => {
    setBackHref(safeReturnPath(readQueryParam(returnParam)) ?? listHref);
  }, [returnParam, listHref]);

  const card = "interactive flex min-h-14 min-w-0 items-center gap-3 rounded border border-divider px-4 py-2 transition-colors";
  const arrow = "h-6 w-6 shrink-0 text-muted";

  return (
    <nav aria-label={t(locale, "detailNav.label")} className={`grid grid-cols-[1fr_auto_1fr] items-stretch gap-2 sm:gap-3 ${className}`}>
      {previous ? (
        <a href={localizePath(previous.href, locale)} rel="prev" className={card}>
          <svg className={arrow} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          <span className="min-w-0">
            <span className="block text-caption text-muted">{t(locale, "detailNav.previous")}</span>
            <span className="block truncate text-label text-ink">{previous.title}</span>
          </span>
        </a>
      ) : <span aria-hidden="true" />}
      <a href={backHref} className={`${card} justify-center px-3 sm:px-4`} title={t(locale, "detailNav.backToList")}>
        <svg className={arrow} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
        <span className="hidden whitespace-nowrap text-label text-ink sm:inline">{t(locale, "detailNav.backToList")}</span>
        <span className="sr-only sm:hidden">{t(locale, "detailNav.backToList")}</span>
      </a>
      {next ? (
        <a href={localizePath(next.href, locale)} rel="next" className={`${card} justify-end text-right`}>
          <span className="min-w-0">
            <span className="block text-caption text-muted">{t(locale, "detailNav.next")}</span>
            <span className="block truncate text-label text-ink">{next.title}</span>
          </span>
          <svg className={arrow} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </a>
      ) : <span aria-hidden="true" />}
    </nav>
  );
}
