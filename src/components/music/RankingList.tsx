"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { Fragment, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getCardFrameUrl, getCardRankIconUrl, getCardThumbnailUrl, getCharacterFaceIconUrl } from "@/lib/cards/assets";
import { levelFromExp, type DeckCardLookup, type RankingDeckCard, type RankingRow } from "@/lib/game-api/music-ranking";
import { buildDynamicPath, findRouteById } from "@/lib/route/registry";
import { getSupportCardFrameUrl, getSupportCardRankIconUrl, getSupportCardThumbnailUrl } from "@/lib/support-cards/assets";
import PlayerNamecard from "@/components/music/PlayerNamecard";

export type AssetUrl = (url: string | undefined | null) => string;

interface Props {
  locale: AppLocale;
  rows: RankingRow[];
  cards: DeckCardLookup;
  assetUrl: AssetUrl;
  boundaries?: readonly number[];
  server: GameServer;
  /** Label of the score column; defaults to "Score". */
  scoreLabelKey?: string;
}

const COLLAPSED_ROWS = 20;

export default function RankingList({ locale, rows, cards, assetUrl, boundaries = [], server, scoreLabelKey = "music.ranking.columns.score" }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const numbers = new Intl.NumberFormat(locale);
  const cutoffs = new Set(boundaries);

  return (
    <>
      <div className="hidden grid-cols-[3rem_minmax(0,1fr)_7rem] gap-2 border-b border-divider bg-subtle px-2 py-2 text-caption text-muted sm:grid md:grid-cols-[3rem_3rem_minmax(0,1fr)_7rem_12.5rem]">
        <span>{t(locale, "music.ranking.columns.rank")}</span>
        <span className="hidden md:block" aria-label={t(locale, "music.ranking.columns.namecard")} />
        <span>{t(locale, "music.ranking.columns.player")}</span>
        <span className="text-right">{t(locale, scoreLabelKey)}</span>
        <span className="hidden md:block">{t(locale, "music.ranking.columns.deck")}</span>
      </div>
      <ol className="divide-y divide-divider">
        {shown.map((row, index) => (
          <Fragment key={row.uid}>
            <RankingRowItem
              locale={locale}
              row={row}
              cards={cards}
              assetUrl={assetUrl}
              numbers={numbers}
              open={openRow === row.uid}
              onToggle={() => setOpenRow((current) => (current === row.uid ? null : row.uid))}
              server={server}
            />
            {cutoffs.has(row.rank) && index < shown.length - 1 && (
              <li aria-hidden="true" className="flex items-center gap-2 px-2 py-1 text-caption text-primary">
                <span className="h-px flex-1 border-t border-dashed border-primary/60" />
                {t(locale, "eventTracker.cutoff", { rank: numbers.format(row.rank) })}
                <span className="h-px flex-1 border-t border-dashed border-primary/60" />
              </li>
            )}
          </Fragment>
        ))}
      </ol>
      {rows.length > COLLAPSED_ROWS && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="button button-flat button-small"
          >
            {expanded ? t(locale, "music.ranking.showLess") : t(locale, "music.ranking.showAll", { count: rows.length })}
          </button>
        </div>
      )}
    </>
  );
}

function RankingRowItem({ locale, row, cards, assetUrl, numbers, open, onToggle, server }: {
  locale: AppLocale;
  row: RankingRow;
  cards: DeckCardLookup;
  assetUrl: AssetUrl;
  numbers: Intl.NumberFormat;
  open: boolean;
  onToggle: () => void;
  server: GameServer;
}) {
  const podium = row.rank <= 3 ? "text-primary" : "text-ink";
  const namecardImages = row.profileCard?.images ?? 0;
  const hasNamecard = namecardImages > 0;

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-2 px-2 py-2 text-left hover:bg-track sm:grid-cols-[3rem_minmax(0,1fr)_7rem] md:grid-cols-[3rem_3rem_minmax(0,1fr)_7rem_12.5rem]"
      >
        <span className={`font-mono text-subtitle ${podium}`}>
          {row.rank}
          {row.tied && <span className="ml-0.5 align-top text-caption text-muted" title={t(locale, "music.ranking.tied")}>=</span>}
        </span>
        <span className="hidden md:block">
          {hasNamecard && (
            <PlayerNamecard
              server={server}
              profileId={row.profileId}
              images={namecardImages}
              playerName={row.name}
              variant="thumbnail"
              useRankingApi={true}
            />
          )}
        </span>
        <div className="min-w-0 overflow-x-auto">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 shrink-0">
              <span className="block truncate text-label text-ink">{row.name}</span>
              {(row.rankBadge || row.totalPower !== null) && (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap text-caption text-muted">
                  {row.rankBadge && (
                    <span className="inline-flex shrink-0 items-center gap-1">
                      {row.rankBadge.iconUrl && (
                        <img
                          src={assetUrl(row.rankBadge.iconUrl)}
                          alt=""
                          className="h-4 w-4 shrink-0 object-contain"
                          loading="lazy"
                        />
                      )}
                      <span>{row.rankBadge.name}</span>
                    </span>
                  )}
                  {row.totalPower !== null && (
                    <span>{t(locale, "music.ranking.power", { power: numbers.format(row.totalPower) })}</span>
                  )}
                </span>
              )}
            </span>
          </div>
        </div>
        <span className="flex-shrink-0 text-right font-mono text-label text-ink">{numbers.format(row.score)}</span>
        <span className="hidden grid-cols-5 gap-1 md:grid" aria-hidden="true">
          {row.cards.slice(0, 5).map((card) => <MemberThumb key={card.slot} card={card} cards={cards} assetUrl={assetUrl} locale={locale} compact />)}
        </span>
      </button>
      {open && <DeckDetail locale={locale} row={row} cards={cards} assetUrl={assetUrl} numbers={numbers} server={server} profileId={row.profileId ?? null} profileCard={row.profileCard ?? null} />}
    </li>
  );
}

function DeckDetail({ locale, row, cards, assetUrl, numbers, server, profileId, profileCard }: {
  locale: AppLocale;
  row: RankingRow;
  cards: DeckCardLookup;
  assetUrl: AssetUrl;
  numbers: Intl.NumberFormat;
  server: GameServer;
  profileId: string | null;
  profileCard: { name: string | null; images: number } | null;
}) {
  const cardRoute = findRouteById("card-detail");
  const supportRoute = findRouteById("support-card-detail");
  const href = (route: typeof cardRoute, id: number | null) =>
    route && id !== null ? localizePath(buildDynamicPath(route.pattern ?? route.path, { id: String(id) }), locale) : undefined;
  const hasNamecard = profileCard && profileCard.images > 0;

  return (
    <div className="bg-paper p-2 sm:p-3">
      {hasNamecard && profileId && (
        <div className="mb-2 flex items-center gap-2">
          <PlayerNamecard
            server={server}
            profileId={profileId}
            images={profileCard.images}
            playerName={row.name}
            variant="thumbnail"
            useRankingApi={true}
          />
          <div className="min-w-0">
            <div className="truncate text-label text-ink">{row.name}</div>
            {profileCard.name && (
              <div className="truncate text-caption text-muted">{profileCard.name}</div>
            )}
          </div>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 text-caption text-muted">
        <span className="font-medium text-ink">{row.deckName || t(locale, "music.ranking.columns.deck")}</span>
        {row.totalPower !== null && <span>{t(locale, "music.ranking.power", { power: numbers.format(row.totalPower) })}</span>}
      </div>
      <div className="grid grid-cols-5 gap-1 sm:gap-2">
        {row.cards.map((card) => {
          const member = card.memberCardId !== null ? cards.member[String(card.memberCardId)] : undefined;
          const support = card.supportCardId !== null ? cards.support[String(card.supportCardId)] : undefined;
          const memberHref = member ? href(cardRoute, card.memberCardId) : undefined;
          const supportHref = support ? href(supportRoute, card.supportCardId) : undefined;
          return (
            <div key={card.slot} className="min-w-0 space-y-2">
              <a href={memberHref} className="block rounded" title={member?.[4]}>
                <MemberThumb card={card} cards={cards} assetUrl={assetUrl} locale={locale} />
              </a>
              {card.supportCardId !== null && (
                <a href={supportHref} className="block rounded" title={support?.[3]}>
                  <SupportThumb card={card} id={card.supportCardId} cards={cards} assetUrl={assetUrl} locale={locale} />
                </a>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MemberThumb({ card, cards, assetUrl, locale, compact = false }: { card: RankingDeckCard; cards: DeckCardLookup; assetUrl: AssetUrl; locale: AppLocale; compact?: boolean }) {
  const entry = card.memberCardId !== null ? cards.member[String(card.memberCardId)] : undefined;
  const [fallback, setFallback] = useState(false);
  if (!entry) return <UnknownThumb id={card.memberCardId} ratio="aspect-[3/4]" />;
  const [assetId, characterId, rarity, , title, levelGroup] = entry;
  return (
    <span className="relative block aspect-[3/4] overflow-hidden rounded bg-track">
      <img
        className="h-full w-full object-cover"
        src={assetUrl(fallback ? getCharacterFaceIconUrl(characterId) : getCardThumbnailUrl(assetId))}
        alt={title}
        loading="lazy"
        onError={() => setFallback(true)}
      />
      <img className="pointer-events-none absolute inset-0 h-full w-full" src={getCardFrameUrl(rarity)} alt="" aria-hidden="true" />
      <CardBadges
        locale={locale}
        level={compact ? null : levelFromExp(cards.levelExp.member[String(levelGroup)], card.memberExp)}
        rankIcon={card.cardRank !== null ? getCardRankIconUrl(card.cardRank) : null}
        rankLabel={`${t(locale, "cards.growth.awaken")} ${card.cardRank ?? ""}`}
        iconClassName={compact ? "bottom-[2%] w-[44%]" : "bottom-[3%] w-[30%]"}
      />
    </span>
  );
}

function SupportThumb({ card, id, cards, assetUrl, locale }: { card: RankingDeckCard; id: number; cards: DeckCardLookup; assetUrl: AssetUrl; locale: AppLocale }) {
  const entry = cards.support[String(id)];
  if (!entry) return <UnknownThumb id={id} ratio="aspect-[16/9]" />;
  const [assetId, rarity, , title, levelGroup] = entry;
  const frame = getSupportCardFrameUrl(rarity);
  return (
    <span className="relative block aspect-[16/9] overflow-hidden rounded bg-track">
      <img className="h-full w-full object-cover" src={assetUrl(getSupportCardThumbnailUrl(assetId))} alt={title} loading="lazy" />
      {frame && <img className="pointer-events-none absolute inset-0 h-full w-full" src={frame} alt="" aria-hidden="true" />}
      <CardBadges
        locale={locale}
        level={levelFromExp(cards.levelExp.support[String(levelGroup)], card.supportExp)}
        rankIcon={card.supportRank !== null ? getSupportCardRankIconUrl(card.supportRank) : null}
        rankLabel={`${t(locale, "supportCards.growth.limitBreak")} ${card.supportRank ?? ""}`}
        iconClassName="bottom-[31%] h-[38%] w-auto"
      />
    </span>
  );
}

function CardBadges({ locale, level, rankIcon, rankLabel, iconClassName }: { locale: AppLocale; level: number | null; rankIcon: string | null; rankLabel: string; iconClassName: string }) {
  return (
    <>
      {level !== null && (
        <span className="pointer-events-none absolute bottom-[5%] left-[7%] bg-inverse px-0.5 text-caption tabular-nums text-inverse-ink sm:text-caption">
          {t(locale, "music.ranking.level", { level })}
        </span>
      )}
      {rankIcon && <img className={`pointer-events-none absolute right-[4%] ${iconClassName}`} src={rankIcon} alt={rankLabel} title={rankLabel} />}
    </>
  );
}

function UnknownThumb({ id, ratio }: { id: number | null; ratio: string }) {
  return (
    <span className={`grid ${ratio} place-items-center rounded border border-dashed border-divider bg-track font-mono text-caption text-muted`}>
      {id !== null ? `#${id}` : "?"}
    </span>
  );
}

export function RankingLoading({ locale, label }: { locale: AppLocale; label: string }) {
  return <SiriusLoader locale={locale} label={label} className="min-h-32" />;
}
