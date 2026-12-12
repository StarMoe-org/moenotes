"use client";

import { useState } from "react";
import MemberCardArtwork from "@/components/shared/MemberCardArtwork";
import { playerCardPath } from "@/config/account";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { snapshotLevel, type PlayerRanks, type PlayerSnapshot } from "@/lib/account/player-profile";
import type { ProfileCardInfo } from "@/lib/account/profile-cards";
import { buildDynamicPath, findRouteById } from "@/lib/route/registry";
import { ContentServerProvider } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  snapshot: PlayerSnapshot;
  cards: ReadonlyMap<number, ProfileCardInfo>;
  playerRanks?: PlayerRanks | undefined;
  own?: boolean;
}

export default function PlayerProfileCard({ locale, snapshot, cards, playerRanks, own = false }: Props) {
  const card = snapshot.favoriteCard ? cards.get(snapshot.favoriteCard.cardId) : undefined;
  const cardPattern = findRouteById("card-detail")?.pattern;
  const name = snapshot.name ?? t(locale, "account.games.unnamed");
  const level = snapshotLevel(snapshot, playerRanks);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const imageKey = (index: number) => `${snapshot.fetchedAt}/${index}`;
  const cardImages = Array.from({ length: snapshot.profileCard?.images ?? 0 }, (_, index) => index).filter((index) => !failedImages.has(imageKey(index)));
  const stats = [
    { label: t(locale, "account.profile.level"), value: level === null ? "—" : `Lv.${level}` },
    { label: t(locale, "account.profile.favorites"), value: snapshot.favorites === null ? "—" : String(snapshot.favorites) },
  ];
  const favorite = card ? t(locale, "account.profile.favoriteCard", { title: card.title, character: card.characterName }) : null;

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-start gap-4">
        {card && (
          <a
            href={cardPattern ? localizePath(buildDynamicPath(cardPattern, { id: String(card.id) }), locale) : undefined}
            className="block w-20 shrink-0 overflow-hidden rounded sm:w-24"
            title={favorite ?? undefined}
          >
            <ContentServerProvider server={snapshot.server} servers={[snapshot.server]}>
              <MemberCardArtwork
                assetId={card.assetId}
                characterId={card.characterId}
                rarity={card.rarity}
                cardType={card.cardType}
                alt={t(locale, "cards.cardImageAlt", { title: card.title, character: card.characterName })}
                attributeLabel={t(locale, `cards.attributes.${card.cardType}`)}
                fallbackLabel={card.characterName}
              />
            </ContentServerProvider>
          </a>
        )}
        <div className="min-w-0 flex-[1_1_9rem]">
          {own ? <p className="text-subtitle">{name}</p> : <h2 className="text-subtitle">{name}</h2>}
          <p className="text-caption text-muted">
            {t(locale, `account.games.servers.${snapshot.server}`)} · ID {snapshot.profileId}
          </p>
          <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            {stats.map((stat) => (
              <div key={stat.label} className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-caption text-muted">{stat.label}</dt>
                <dd className="text-subtitle tabular-nums">{stat.value}</dd>
              </div>
            ))}
          </dl>
          {favorite && <p className="mt-2 text-caption">{favorite}</p>}
          <p className="mt-1 text-caption text-muted">
            {t(locale, "account.profile.fetchedAt", {
              time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(snapshot.fetchedAt)),
            })}
          </p>
        </div>
      </div>
      {snapshot.profileCard && cardImages.length > 0 && (
        <section className="border-t border-divider pt-4">
          <h3 className="mb-2 text-label">
            {snapshot.profileCard.name
              ? t(locale, "account.profile.profileCardNamed", { name: snapshot.profileCard.name })
              : t(locale, "account.profile.profileCard")}
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {cardImages.map((index) => (
              <img
                key={imageKey(index)}
                onError={() => setFailedImages((current) => new Set(current).add(imageKey(index)))}
                src={playerCardPath(snapshot.server, snapshot.profileId, index, own)}
                alt={t(locale, "account.profile.profileCardAlt", { name, index: index + 1 })}
                loading="lazy"
                className="aspect-[1224/688] w-full rounded bg-subtle object-contain"
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
