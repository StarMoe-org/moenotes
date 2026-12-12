"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { stripLocaleFromPathname } from "@/i18n/routing";
import { searchContent, type ContentSearchResult } from "@/lib/search/client";
import { CONTENT_KIND_ORDER, KIND_LABEL_KEY } from "@/lib/search/kinds";
import { buildStaticIndexPageItems } from "@/lib/search/static-page-items";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

type Kind = ContentSearchResult["kind"];

export default function SearchPage({ locale }: { locale: AppLocale }) {
  const [query, setQuery] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<Kind | "all">("all");
  const [content, setContent] = useState<ContentSearchResult[] | null>(null);
  const staticItems = useMemo(() => buildStaticIndexPageItems(locale), [locale]);
  const { showSpoiler, now } = useSpoilerSetting();
  const q = query?.trim().toLocaleLowerCase();

  useEffect(() => {
    setQuery(new URLSearchParams(window.location.search).get("q") ?? "");
  }, []);

  useEffect(() => {
    if (query === null) return;
    let cancelled = false;
    void searchContent(query, locale).then((results) => { if (!cancelled) setContent(results); });
    return () => { cancelled = true; };
  }, [query, locale]);

  const matchedStatic = useMemo(() => {
    if (!q) return [];
    return staticItems.filter((item) =>
      [t(locale, item.labelKey), item.path, ...item.keywords].some((value) => value.toLocaleLowerCase().includes(q)));
  }, [staticItems, locale, q]);

  const grouped = useMemo(() => {
    const byKind = new Map<Kind, ContentSearchResult[]>();
    for (const kind of CONTENT_KIND_ORDER) byKind.set(kind, []);
    for (const result of content ?? []) {
      if (showSpoiler || !isSpoiler(result.startAt, now)) byKind.get(result.kind)?.push(result);
    }
    return CONTENT_KIND_ORDER.map((kind) => ({ kind, results: byKind.get(kind) ?? [] })).filter(({ results }) => results.length > 0);
  }, [content, showSpoiler, now]);

  const selected = grouped.some(({ kind }) => kind === activeKind) ? activeKind : "all";
  const visibleGroups = selected === "all" ? grouped : grouped.filter(({ kind }) => kind === selected);
  const showStatic = selected === "all" && matchedStatic.length > 0;
  const groupHeading = "bg-subtle px-4 py-2 text-label text-muted";
  const row = "interactive flex min-h-12 flex-wrap items-center gap-x-4 px-4 py-2 text-sm hover:text-primary [overflow-wrap:anywhere]";

  return (
    <div className="paper min-w-0">
      <div role="search" className="flex items-center gap-4 p-4">
        <Icon name="search" className="size-6 shrink-0 text-muted" />
        <input
          type="search"
          value={query ?? ""}
          onChange={(event) => { setQuery(event.currentTarget.value); setActiveKind("all"); }}
          placeholder={t(locale, "search.placeholder")}
          aria-label={t(locale, "search.placeholder")}
          className="text-field min-w-0 flex-1"
        />
      </div>
      {q && grouped.length > 0 && (
        <div className="tabs" role="group" aria-label={t(locale, "search.filterByKind")}>
          <button type="button" onClick={() => setActiveKind("all")} aria-pressed={selected === "all"} className="tab">
            {t(locale, "search.kinds.all")}
          </button>
          {grouped.map(({ kind }) => (
            <button type="button" key={kind} onClick={() => setActiveKind(kind)} aria-pressed={selected === kind} className="tab">
              {t(locale, KIND_LABEL_KEY[kind])}
            </button>
          ))}
        </div>
      )}
      {content === null ? (
        <p role="status" className="px-4 py-2 text-sm text-muted">{t(locale, "loader.loading")}</p>
      ) : q && !showStatic && !visibleGroups.length ? (
        <p role="status" className="border-t border-divider px-4 py-6 text-sm text-muted">{t(locale, "search.noResults")}</p>
      ) : null}
      {showStatic && (
        <section>
          <h2 className={groupHeading}>{t(locale, "search.kinds.page")}</h2>
          <ul className="divide-y divide-divider">
            {matchedStatic.map((item) => (
              <li key={item.id}>
                <a href={item.localizedPath} className={row}>
                  <span>{t(locale, item.labelKey)}</span>
                  <span className="text-caption text-muted">{stripLocaleFromPathname(item.path)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {visibleGroups.map(({ kind, results }) => (
        <section key={kind}>
          <h2 className={groupHeading}>{t(locale, KIND_LABEL_KEY[kind])}</h2>
          <ul className="divide-y divide-divider">
            {results.map((result) => (
              <li key={result.key}><a href={result.href} className={row}>{result.title}</a></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
