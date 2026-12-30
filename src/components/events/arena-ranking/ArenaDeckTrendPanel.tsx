"use client";

import { useCallback, useState, type ReactNode } from "react";
import { RankingLoading } from "@/components/music/RankingList";
import { ArenaNotice } from "@/components/events/arena-ranking/shared";
import { useArenaLoad } from "@/components/events/arena-ranking/use-arena-load";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import type { ArenaLeagueViewModel, ArenaSeasonViewModel } from "@/lib/arena/data";
import {
  getCardFrameUrl,
  getCardThumbnailUrl,
  getCardTypeIconUrl,
  getCharacterFaceIconUrl,
  type CardType,
} from "@/lib/cards/assets";
import { fetchArenaDeckTrend } from "@/lib/game-api/client";
import type { ArenaDeckTrend } from "@/lib/game-api/arena-ranking";
import type { DeckCardLookup } from "@/lib/game-api/music-ranking";
import { formatAge } from "@/lib/game-api/server";
import { buildDynamicPath, findRouteById } from "@/lib/route/registry";
import { getSupportCardFrameUrl, getSupportCardThumbnailUrl } from "@/lib/support-cards/assets";

interface Props {
  locale: AppLocale;
  server: GameServer;
  season: ArenaSeasonViewModel;
  league: ArenaLeagueViewModel;
  deckCards: DeckCardLookup;
  assetUrl: (url: string | undefined | null) => string;
  live: boolean;
}

type DetailRoute = ReturnType<typeof findRouteById>;

const cardRoute = findRouteById("card-detail");
const supportRoute = findRouteById("support-card-detail");

function detailHref(locale: AppLocale, route: DetailRoute, id: number): string | undefined {
  return route ? localizePath(buildDynamicPath(route.pattern ?? route.path, { id: String(id) }), locale) : undefined;
}

function parseCardId(value: string | undefined): number | null {
  const id = value ? Number(value) : Number.NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isCardType(value: number): value is CardType {
  return value >= 1 && value <= 5;
}

export default function ArenaDeckTrendPanel({ locale, server, season, league, deckCards, assetUrl, live }: Props) {
  const request = useCallback(
    (signal: AbortSignal) => fetchArenaDeckTrend(server, season.id, league.bandId, signal),
    [server, season.id, league.bandId],
  );
  const { load, retry } = useArenaLoad<ArenaDeckTrend>(request, live ? 60_000 : null);

  if (load.state === "loading") return <RankingLoading locale={locale} label={t(locale, "music.ranking.loading")} />;
  if (load.state === "error") return <ArenaNotice locale={locale} kind={load.kind} onRetry={retry} compact />;

  const data = load.data.data;
  const leaders = (data.leaders ?? []).map((entry) => entry.memberCardId).slice(0, 10);
  const members = (data.members ?? []).map((entry) => entry.memberCardId).slice(0, 10);
  const supports = (data.supports ?? []).map((entry) => entry.supportCardId).slice(0, 10);

  if (leaders.length === 0 && members.length === 0 && supports.length === 0) {
    return <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.deckTrend.empty")}</p>;
  }

  return (
    <div className="space-y-4">
      {data.fetchedAt > 0 && (
        <p className="text-right text-caption text-muted">
          {t(locale, "music.ranking.updatedAgo", { time: formatAge(data.fetchedAt, load.data.serverTime ?? Date.now(), locale) })}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <DeckTrendSection
          locale={locale}
          title={t(locale, "arenaRanking.deckTrend.leaders")}
          kind="member"
          ids={leaders}
          deckCards={deckCards}
          assetUrl={assetUrl}
        />
        <DeckTrendSection
          locale={locale}
          title={t(locale, "arenaRanking.deckTrend.members")}
          kind="member"
          ids={members}
          deckCards={deckCards}
          assetUrl={assetUrl}
        />
        <DeckTrendSection
          locale={locale}
          title={t(locale, "arenaRanking.deckTrend.supports")}
          kind="support"
          ids={supports}
          deckCards={deckCards}
          assetUrl={assetUrl}
        />
      </div>
    </div>
  );
}

function DeckTrendSection({ locale, title, kind, ids, deckCards, assetUrl }: {
  locale: AppLocale;
  title: string;
  kind: "member" | "support";
  ids: readonly string[];
  deckCards: DeckCardLookup;
  assetUrl: (url: string | undefined | null) => string;
}) {
  return (
    <section className="min-w-0">
      <h3 className="mb-1 border-b border-divider pb-1 text-label text-ink">{title}</h3>
      {ids.length === 0 ? (
        <p className="py-3 text-caption text-muted">{t(locale, "arenaRanking.deckTrend.sectionEmpty")}</p>
      ) : (
        <ol className="divide-y divide-divider">
          {ids.map((rawId, index) => (
            <li key={`${rawId}:${index}`}>
              {kind === "member"
                ? <MemberTrendRow locale={locale} index={index} rawId={rawId} deckCards={deckCards} assetUrl={assetUrl} />
                : <SupportTrendRow locale={locale} index={index} rawId={rawId} deckCards={deckCards} assetUrl={assetUrl} />}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function TrendRowShell({ href, children }: { href: string | undefined; children: ReactNode }) {
  const className = "group flex min-w-0 items-center gap-2 py-1.5";
  return href
    ? <a href={href} className={`${className} hover:text-primary`}>{children}</a>
    : <div className={className}>{children}</div>;
}

function TrendRank({ index }: { index: number }) {
  return <span className="w-5 shrink-0 text-right font-mono text-caption tabular-nums text-muted">{index + 1}</span>;
}

function TrendCardText({ locale, name, cardType }: { locale: AppLocale; name: string; cardType: number | null }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-caption text-ink group-hover:text-primary">{name}</span>
      {cardType !== null && isCardType(cardType) && (
        <span className="mt-0.5 flex items-center gap-1 text-caption text-muted">
          <img src={getCardTypeIconUrl(cardType)} alt="" className="h-3.5 w-3.5 shrink-0" />
          {t(locale, `cards.attributes.${cardType}`)}
        </span>
      )}
    </span>
  );
}

function UnknownTrendThumb({ rawId, ratio }: { rawId: string; ratio: string }) {
  return (
    <span className={`grid ${ratio} w-10 shrink-0 place-items-center rounded border border-dashed border-divider bg-track font-mono text-caption text-muted`}>
      {rawId ? `#${rawId}` : "?"}
    </span>
  );
}

function MemberTrendRow({ locale, index, rawId, deckCards, assetUrl }: {
  locale: AppLocale;
  index: number;
  rawId: string;
  deckCards: DeckCardLookup;
  assetUrl: (url: string | undefined | null) => string;
}) {
  const [fallback, setFallback] = useState(false);
  const id = parseCardId(rawId);
  const entry = id !== null ? deckCards.member[String(id)] : undefined;
  if (!entry || id === null) {
    return (
      <TrendRowShell href={undefined}>
        <TrendRank index={index} />
        <UnknownTrendThumb rawId={rawId} ratio="aspect-[3/4]" />
        <span className="min-w-0 truncate text-caption text-muted">
          {t(locale, "arenaRanking.deckTrend.unknownCard", { id: rawId || "?" })}
        </span>
      </TrendRowShell>
    );
  }
  const [assetId, characterId, rarity, cardType, title] = entry;
  return (
    <TrendRowShell href={detailHref(locale, cardRoute, id)}>
      <TrendRank index={index} />
      <span className="relative block aspect-[3/4] w-10 shrink-0 overflow-hidden rounded bg-track">
        <img
          className="h-full w-full object-cover"
          src={assetUrl(fallback ? getCharacterFaceIconUrl(characterId) : getCardThumbnailUrl(assetId))}
          alt={title}
          loading="lazy"
          onError={() => setFallback(true)}
        />
        <img className="pointer-events-none absolute inset-0 h-full w-full" src={getCardFrameUrl(rarity)} alt="" aria-hidden="true" />
      </span>
      <TrendCardText locale={locale} name={title} cardType={cardType} />
    </TrendRowShell>
  );
}

function SupportTrendRow({ locale, index, rawId, deckCards, assetUrl }: {
  locale: AppLocale;
  index: number;
  rawId: string;
  deckCards: DeckCardLookup;
  assetUrl: (url: string | undefined | null) => string;
}) {
  const id = parseCardId(rawId);
  const entry = id !== null ? deckCards.support[String(id)] : undefined;
  if (!entry || id === null) {
    return (
      <TrendRowShell href={undefined}>
        <TrendRank index={index} />
        <UnknownTrendThumb rawId={rawId} ratio="aspect-[16/9]" />
        <span className="min-w-0 truncate text-caption text-muted">
          {t(locale, "arenaRanking.deckTrend.unknownCard", { id: rawId || "?" })}
        </span>
      </TrendRowShell>
    );
  }
  const [assetId, rarity, cardType, title] = entry;
  const frame = getSupportCardFrameUrl(rarity);
  return (
    <TrendRowShell href={detailHref(locale, supportRoute, id)}>
      <TrendRank index={index} />
      <span className="relative block aspect-[16/9] w-16 shrink-0 overflow-hidden rounded bg-track">
        <img className="h-full w-full object-cover" src={assetUrl(getSupportCardThumbnailUrl(assetId))} alt={title} loading="lazy" />
        {frame && <img className="pointer-events-none absolute inset-0 h-full w-full" src={frame} alt="" aria-hidden="true" />}
      </span>
      <TrendCardText locale={locale} name={title} cardType={cardType} />
    </TrendRowShell>
  );
}
