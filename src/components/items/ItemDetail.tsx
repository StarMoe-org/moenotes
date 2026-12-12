"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import DetailHero from "@/components/shared/DetailHero";
import { DetailList, DetailRow } from "@/components/shared/DetailRows";
import EntityPager from "@/components/shared/EntityPager";
import { moveReleaseUrls } from "@/lib/assets/release";
import { entityServer, valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useAssetUrl, useContentServer } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import { entityLinkPath } from "@/lib/route/entity-link";
import type { DetailNeighbors } from "@/lib/route/detail-neighbors";
import { getItemIconUrl } from "@/lib/items/assets";
import type { ItemSourceEntry, ItemUsageEntry } from "@/lib/items/sources";
import type { ItemDetailViewModel } from "@/lib/masterdata/build-item-sources";
import { formatScheduleRange } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";

interface Props {
  locale: AppLocale;
  detail: ServerFacetedValue<ItemDetailViewModel> | null;
  neighbors: DetailNeighbors;
  servers: GameServer[];
}

const panelHeader = "border-b border-divider px-3 py-2";
const panelTitle = "text-subtitle";
// Unlimited stacks carry int32 max; anything that large reads as "no cap".
const UNCAPPED = 2_000_000_000;
const TARGET_PREVIEW = 8;

export default function ItemDetail({ locale, detail, neighbors, servers }: Props) {
  const server = useContentServer(locale, servers);
  const value = useMemo(() => detail && moveReleaseUrls(valueForServer(detail, server), entityServer(detail, server)), [detail, server]);
  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={detail?.servers ?? []}>
      <div className="min-w-0 space-y-3">
        {value ? <ItemDetailView locale={locale} detail={value} /> : <NotFound locale={locale} />}
        <EntityPager locale={locale} listRouteId="items" {...neighbors} />
      </div>
    </ServerScope>
  );
}

function ItemDetailView({ locale, detail }: { locale: AppLocale; detail: ItemDetailViewModel }) {
  const { item } = detail;
  const timeZone = useDisplayTimeZone();
  const period = formatScheduleRange(detail.startAt, detail.endAt, locale, timeZone);
  const facts: Array<[string, ReactNode]> = [
    [t(locale, "items.detail.group"), t(locale, `items.groups.${item.group}`) || String(item.group)],
    [t(locale, "items.detail.type"), `#${item.type}`],
    [t(locale, "items.detail.max"), detail.max > 0 && detail.max < UNCAPPED ? detail.max.toLocaleString(locale) : t(locale, "items.detail.noMax")],
    [t(locale, "items.detail.id"), `#${item.id}`],
  ];
  if (period) facts.push([t(locale, "items.detail.period"), <span className="tabular-nums">{period}</span>]);

  return (
    <>
      <DetailHero
        title={item.name}
        subtitle={detail.reading || undefined}
        media={<ItemIcon locale={locale} imagePath={item.imagePath} name={item.name} className="size-16 sm:size-20" />}
      >
        {item.desc && <p className="mt-1 max-w-[60ch] whitespace-pre-line text-sm text-muted">{item.desc}</p>}
      </DetailHero>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)] lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-24">
          <DetailList>
            {facts.map(([label, value]) => <DetailRow key={label} label={label} value={value} />)}
          </DetailList>
        </aside>

        <section className="min-w-0 space-y-3">
          <SourcesPanel locale={locale} sources={detail.sources} />
          <UsagesPanel locale={locale} usages={detail.usages} />
          <div className="flex justify-start">
            <a href={localizePath(getRoutePathById("items"), locale)} className="button button-flat">
              {t(locale, "items.detail.backToList")}
            </a>
          </div>
        </section>
      </div>
    </>
  );
}

function ItemIcon({ locale, imagePath, name, className }: { locale: AppLocale; imagePath: string; name: string; className: string }) {
  const src = useAssetUrl()(getItemIconUrl(imagePath, locale));
  const [failed, setFailed] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center ${className}`}>
      {src && !failed
        ? <img className="h-full w-full object-contain" src={src} alt={name} onError={() => setFailed(true)} />
        : <span className="text-caption text-muted">{name}</span>}
    </span>
  );
}

function sourceName(locale: AppLocale, source: ItemSourceEntry): string {
  if (source.name) return source.name;
  if (source.kind === "story") return t(locale, `story.categories.${source.key === "live-result" ? "liveResult" : source.key}`);
  if (source.kind === "characterRank" || source.kind === "friendshipRank" || source.kind === "characterMission") return t(locale, "items.sources.everyCharacter");
  return t(locale, `items.sources.kinds.${source.kind}`);
}

function SourcesPanel({ locale, sources }: { locale: AppLocale; sources: ItemSourceEntry[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, ItemSourceEntry[]>();
    for (const source of sources) {
      const list = map.get(source.kind);
      if (list) list.push(source);
      else map.set(source.kind, [source]);
    }
    return [...map];
  }, [sources]);
  return (
    <div className="paper overflow-hidden">
      <div className={panelHeader}>
        <h2 className={panelTitle}>{t(locale, "items.sources.title")}</h2>
      </div>
      {groups.length === 0 ? (
        <p className="p-3 text-sm text-muted">{t(locale, "items.sources.empty")}</p>
      ) : (
        <div className="space-y-3 p-3">
          {groups.map(([kind, entries]) => (
            <CollapsibleGroup key={kind} locale={locale} title={t(locale, `items.sources.kinds.${kind}`)} count={entries.length} limit={6}>
              {(visible) => (
                <ul className="divide-y divide-divider">
                  {entries.slice(0, visible).map((source) => {
                    const name = sourceName(locale, source);
                    return (
                      <li key={`${source.kind}:${source.key}`} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2 text-sm">
                        <span className="min-w-0">
                          {source.link
                            ? <a href={localizePath(entityLinkPath(source.link), locale)} className="text-primary hover:underline">{name}</a>
                            : <span className="font-medium text-ink">{name}</span>}
                          <span className="ml-2 text-caption text-muted">
                            {source.details.map((detail) => t(locale, `items.sources.details.${detail}`)).join(" · ")}
                          </span>
                        </span>
                        <span className="font-mono text-caption tabular-nums text-primary">
                          {t(locale, "items.sources.total", { count: source.total.toLocaleString(locale) })}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CollapsibleGroup>
          ))}
        </div>
      )}
    </div>
  );
}

function UsagesPanel({ locale, usages }: { locale: AppLocale; usages: ItemUsageEntry[] }) {
  return (
    <div className="paper overflow-hidden">
      <div className={panelHeader}>
        <h2 className={panelTitle}>{t(locale, "items.usages.title")}</h2>
        <p className="mt-1 text-caption text-muted">{t(locale, "items.usages.description")}</p>
      </div>
      {usages.length === 0 ? (
        <p className="p-3 text-sm text-muted">{t(locale, "items.usages.empty")}</p>
      ) : (
        <div className="space-y-3 p-3">
          {usages.map((usage) => (
            <CollapsibleGroup
              key={`${usage.kind}:${usage.perTarget}:${usage.alternative ? 1 : 0}`}
              locale={locale}
              title={t(locale, `items.usages.kinds.${usage.kind}`)}
              aside={t(locale, usage.alternative ? "items.usages.perTargetAlternative" : "items.usages.perTarget", { count: usage.perTarget.toLocaleString(locale) })}
              count={usage.targets.length}
              limit={TARGET_PREVIEW}
            >
              {(visible) => (
                <ul className="flex flex-wrap gap-x-3 gap-y-1">
                  {usage.targets.slice(0, visible).map((target) => (
                    <li key={target.id}>
                      <a href={localizePath(entityLinkPath(target.link), locale)} className="interactive inline-flex min-h-8 items-center py-1 text-caption text-primary hover:underline [overflow-wrap:anywhere]">
                        {target.name || `#${target.id}`}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CollapsibleGroup>
          ))}
        </div>
      )}
    </div>
  );
}

function CollapsibleGroup({ locale, title, aside, count, limit, children }: { locale: AppLocale; title: string; aside?: string; count: number; limit: number; children: (visible: number) => ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const foldable = count > limit;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-label text-ink">
          {title}
          <span className="ml-2 text-caption text-muted">{count.toLocaleString(locale)}</span>
        </h3>
        {aside && <span className="text-caption text-primary">{aside}</span>}
      </div>
      {children(foldable && !expanded ? limit : count)}
      {foldable && (
        <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="button button-flat button-small mt-2">
          {expanded ? t(locale, "items.detail.showLess") : t(locale, "items.detail.showAll", { count })}
        </button>
      )}
    </section>
  );
}

function NotFound({ locale }: { locale: AppLocale }) {
  return (
    <div className="py-6 text-center">
      <h1 className="text-subtitle text-ink">{t(locale, "items.detail.notFoundTitle")}</h1>
      <p className="mx-auto mt-1 max-w-xl text-sm text-muted">{t(locale, "items.detail.notFoundDescription")}</p>
    </div>
  );
}
