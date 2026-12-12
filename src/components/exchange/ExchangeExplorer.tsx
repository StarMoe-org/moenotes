"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import BannerImage from "@/components/shared/BannerImage";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useAssetUrl, useServerList, useServerOnlyLabel } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import type { ExchangeCategoryViewModel, ExchangeSummaryViewModel } from "@/lib/exchange/data";
import { exchangePath } from "@/lib/exchange/links";
import { compareByStartDesc, formatScheduleRange } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  initialCategories: ServerFaceted<ExchangeCategoryViewModel>[];
  servers: GameServer[];
}

export default function ExchangeExplorer({ locale, servers, initialCategories }: Props) {
  const { server, items: categories } = useServerList(locale, servers, initialCategories);
  const timeZone = useDisplayTimeZone();
  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const serverOnly = useServerOnlyLabel(locale);
  const [activeId, setActiveId] = useState<number | null>(null);

  const visibleCategories = useMemo(() => {
    return categories
      .map((category) => ({
        ...category,
        exchanges: [...category.exchanges]
          .filter((exchange) => showSpoiler || !isSpoiler(exchange.startAt, now))
          .sort(compareByStartDesc),
      }))
      .filter((category) => category.exchanges.length > 0);
  }, [categories, showSpoiler, now]);

  const active = activeId === null ? visibleCategories : visibleCategories.filter((category) => category.id === activeId);

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <nav aria-label={t(locale, "exchange.categories")} className="tabs">
        <CategoryTab active={activeId === null} onClick={() => setActiveId(null)} label={t(locale, "exchange.categories")} />
        {categories.map((category) => (
          <CategoryTab key={category.id} active={activeId === category.id} onClick={() => setActiveId(category.id)} label={category.name} />
        ))}
      </nav>
      <div className="mt-4 space-y-4">
        {active.map((category) => (
          <section key={category.id} aria-labelledby={`exchange-category-${category.id}`}>
            <CategoryHeading category={category} note={serverOnly(category)} />
            <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
              {category.exchanges.map((exchange) => (
                <li key={exchange.id} className="min-w-0">
                  <ExchangeCard exchange={exchange} locale={locale} timeZone={timeZone} now={now} />
                </li>
              ))}
            </ul>
          </section>
        ))}
        {active.length === 0 ? (
          <p className="paper p-4 text-center text-sm text-muted">{t(locale, "search.noResults")}</p>
        ) : null}
      </div>
    </ServerScope>
  );
}

function CategoryTab({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="tab"
    >
      {label}
    </button>
  );
}

function CategoryHeading({ category, note }: { category: ExchangeCategoryViewModel; note: string | undefined }) {
  const iconUrl = useAssetUrl()(category.iconUrl);
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex items-center gap-2">
      {iconUrl && !failed ? (
        <img
          src={iconUrl}
          alt=""
          width={356}
          height={446}
          loading="lazy"
          className="h-10 w-auto shrink-0 rounded-[2px] object-contain sm:h-12"
          onError={() => setFailed(true)}
        />
      ) : null}
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 id={`exchange-category-${category.id}`} className="text-subtitle text-ink">{category.name}</h2>
        {note ? <span className="text-caption text-muted">{note}</span> : null}
      </div>
    </div>
  );
}

function ExchangeCard({ exchange, locale, timeZone, now }: { exchange: ExchangeSummaryViewModel; locale: AppLocale; timeZone: string | null; now: number | null }) {
  const currencyUrl = useAssetUrl()(exchange.currency.imageUrl);
  const [currencyFailed, setCurrencyFailed] = useState(false);
  const schedule = formatScheduleRange(exchange.startAt, exchange.endAt, locale, timeZone) || t(locale, "exchange.alwaysOpen");
  return (
    <a
      href={localizePath(exchangePath(exchange.id), locale)}
      className="list-card group flex h-full min-w-0 flex-col overflow-hidden hover:bg-subtle"
      data-list-item-id={exchange.id}
      aria-label={t(locale, "exchange.openDetail", { name: exchange.name })}
    >
      <div className="relative border-b border-divider">
        <BannerImage src={exchange.bannerUrl} alt="" fallback={exchange.name} />
        <div className="absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-1.5">
          <ScheduleBadge locale={locale} startAt={exchange.startAt} endAt={exchange.endAt} now={now} />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-2">
        <h3 className="line-clamp-2 text-label leading-5 text-ink group-hover:text-primary">{exchange.name}</h3>
        <p className="text-caption tabular-nums text-muted">{schedule}</p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1.5 text-caption text-muted">
          {exchange.currency.name ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              {currencyUrl && !currencyFailed ? <img src={currencyUrl} alt="" loading="lazy" className="h-4 w-4 shrink-0 object-contain" onError={() => setCurrencyFailed(true)} /> : null}
              <span className="truncate font-medium text-ink">{exchange.currency.name}</span>
            </span>
          ) : <span />}
          <span className="shrink-0">{t(locale, "exchange.productCount", { count: exchange.productCount })}</span>
        </div>
      </div>
    </a>
  );
}
