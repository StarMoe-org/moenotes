"use client";

import { useContext, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import type { HomeData } from "@/lib/home/data";
import { valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useContentServerScope } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import MemberCardItem from "@/components/cards/MemberCardItem";
import { CompactHomeRewards } from "@/components/home/HomeLayoutEditor";
import SongCard from "@/components/music/SongCard";
import BannerImage from "@/components/shared/BannerImage";
import RewardChip from "@/components/shared/RewardChip";
import { rewardBannerCrop } from "@/components/rewards/RewardsExplorer";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import ServerAvailabilityBadge from "@/components/shared/ServerAvailabilityBadge";
import SectionHeading, { SectionLink } from "@/components/shared/SectionHeading";
import SupportCardItem from "@/components/support-cards/SupportCardItem";
import type { RewardEntrySummary } from "@/lib/rewards/data";
import { getRoutePathById } from "@/lib/route/registry";
import { parseMasterDate } from "@/lib/schedule";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  home: ServerFacetedValue<Pick<HomeData, "rewards" | "latestMusic" | "latestCards" | "latestSupportCards">>;
  module: "rewards" | "music" | "cards";
  availability?: HomeAvailability;
}

export interface HomeAvailability {
  music: Record<number, GameServer[]>;
  cards: Record<number, GameServer[]>;
  supportCards: Record<number, GameServer[]>;
}

type CardKind = "member" | "support";

const latestGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6";

export default function HomeUpdates({ locale, home, module, availability = { music: {}, cards: {}, supportCards: {} } }: Props) {
  const { server, servers } = useContentServerScope();
  const { rewards, latestMusic: songs, latestCards: cards, latestSupportCards: supportCards } = valueForServer(home, server);
  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const [preferredCardKind, setCardKind] = useState<CardKind>("member");
  const upcoming = t(locale, "schedule.upcoming");
  const compactRewards = useContext(CompactHomeRewards);

  const visibleRewards = useMemo(() => {
    if (showSpoiler) return rewards;
    return rewards.filter((entry) => !isSpoiler(entry.startAt, now));
  }, [rewards, showSpoiler, now]);

  const visibleSongs = useMemo(() => {
    if (showSpoiler) return songs;
    return songs.filter((song) => !isSpoiler(song.startAt, now));
  }, [songs, showSpoiler, now]);

  const visibleCards = useMemo(() => {
    if (showSpoiler) return cards;
    return cards.filter((card) => !isSpoiler(card.startAt, now));
  }, [cards, showSpoiler, now]);

  const visibleSupportCards = useMemo(() => {
    if (showSpoiler) return supportCards;
    return supportCards.filter((card) => !isSpoiler(card.startAt, now));
  }, [supportCards, showSpoiler, now]);

  // Scheduled releases already ship in MasterData; mark them once the browser clock is known.
  const badgeFor = (startAt: string) => {
    const start = parseMasterDate(startAt);
    return now !== null && start !== null && start > now ? { badge: upcoming } : {};
  };

  const flags = (ids: Record<number, GameServer[]>, id: number) => <ServerAvailabilityBadge locale={locale} entity={{ servers: ids[id] ?? [] }} servers={servers} />;

  if (module === "rewards") {
    return (
      <section aria-labelledby="home-rewards">
        <SectionHeading id="home-rewards" title={t(locale, "home.activities")}>
          <SectionLink href={localizePath(getRoutePathById("rewards"), locale)} label={t(locale, "home.viewAll")} />
        </SectionHeading>
        {visibleRewards.length > 0 ? (
          <ul className="paper divide-y divide-divider">
            {visibleRewards.slice(0, compactRewards ? 2 : 3).map((entry) => (
              <RewardRow key={entry.slug} entry={entry} locale={locale} now={now} compact={compactRewards} />
            ))}
          </ul>
        ) : (
          <p className="paper px-4 py-3 text-sm text-muted">{t(locale, "home.noActivitiesTitle")}</p>
        )}
      </section>
    );
  }

  if (module === "music") {
    if (visibleSongs.length === 0) return null;
    return (
      <section aria-labelledby="home-music">
        <SectionHeading id="home-music" title={t(locale, "home.latestMusic")}>
          <SectionLink href={localizePath(getRoutePathById("music"), locale)} label={t(locale, "home.viewAll")} />
        </SectionHeading>
        <div className={latestGrid}>
          {visibleSongs.map((song) => (
            <div key={song.id} className="relative min-w-0">
              <SongCard song={song} locale={locale} {...badgeFor(song.startAt)} />
              <span className="pointer-events-none absolute right-2 top-9 z-10">{flags(availability.music, song.id)}</span>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (!visibleCards.length && !visibleSupportCards.length) return null;
  const cardKind = !visibleCards.length ? "support" : !visibleSupportCards.length ? "member" : preferredCardKind;
  return (
    <section aria-labelledby="home-cards">
      <SectionHeading id="home-cards" title={t(locale, "home.latestCards")}>
        <SectionLink href={localizePath(getRoutePathById(cardKind === "member" ? "cards" : "support-cards"), locale)} label={t(locale, "home.viewAll")} />
      </SectionHeading>
      {visibleCards.length > 0 && visibleSupportCards.length > 0 && (
        <div className="toggle-group mb-3 max-w-full" role="group" aria-label={t(locale, "home.cardKind")}>
          {(["member", "support"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setCardKind(kind)}
              aria-pressed={cardKind === kind}
              className="toggle-button"
            >
              {t(locale, kind === "member" ? "nav.items.cards" : "nav.items.supportCards")}
            </button>
          ))}
        </div>
      )}
      <div className={latestGrid}>
        {cardKind === "member"
          ? visibleCards.map((card) => (
            <div key={card.id} className="relative min-w-0">
              <MemberCardItem card={card} locale={locale} {...badgeFor(card.startAt)} />
              <span className="pointer-events-none absolute right-2 top-9 z-10">{flags(availability.cards, card.id)}</span>
            </div>
          ))
          : visibleSupportCards.map((card) => (
            <div key={card.id} className="relative min-w-0">
              <SupportCardItem card={card} locale={locale} {...badgeFor(card.startAt)} />
              <span className="pointer-events-none absolute right-2 top-9 z-10">{flags(availability.supportCards, card.id)}</span>
            </div>
          ))}
      </div>
    </section>
  );
}

function RewardRow({ entry, locale, now, compact }: { entry: RewardEntrySummary; locale: AppLocale; now: number | null; compact: boolean }) {
  return (
    <li className="min-w-0">
      <a
        href={localizePath(`${getRoutePathById("rewards")}/${entry.slug}`, locale)}
        className={`interactive group flex min-w-0 items-center gap-3 px-3 ${compact ? "py-2" : "py-3"}`}
      >
        <div className={`w-1/3 shrink-0 ${compact ? "max-w-28" : "max-w-36"}`}>
          <BannerImage className="list-caption" src={entry.bannerUrl} alt="" fallback={t(locale, `rewards.kinds.${entry.kind}`)} imageClassName={rewardBannerCrop(entry.kind)} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-caption text-primary">{t(locale, `rewards.kinds.${entry.kind}`)}</span>
            <ScheduleBadge locale={locale} startAt={entry.startAt} endAt={entry.endAt} now={now} />
          </div>
          <p className="mt-1.5 line-clamp-2 text-label leading-5 text-ink group-hover:text-primary">{entry.title}</p>
          {!compact && entry.highlights.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {entry.highlights.slice(0, 4).map((reward) => <RewardChip key={`${reward.kind}:${reward.id}`} reward={reward} locale={locale} variant="icon" linked={false} />)}
            </div>
          )}
        </div>
      </a>
    </li>
  );
}
