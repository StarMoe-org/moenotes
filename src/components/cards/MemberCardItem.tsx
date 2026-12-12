"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import CardCaption from "@/components/cards/CardCaption";
import ListCardBadge from "@/components/shared/ListCardBadge";
import MemberCardArtwork from "@/components/shared/MemberCardArtwork";
import { MemberSquareArtwork } from "@/components/shared/CardSquareArtwork";
import CardItemSurface, { type CardItemSelection } from "@/components/shared/CardItemSurface";
import { getRarityIconUrl } from "@/lib/cards/assets";
import type { CardViewModel } from "@/lib/cards/data";
import { getRoutePathById } from "@/lib/route/registry";

interface Props {
  card: CardViewModel;
  locale: AppLocale;
  onClick?: () => void;
  badge?: string | undefined;
  selection?: CardItemSelection | undefined;
}

export default function MemberCardItem({ card, locale, onClick, badge, selection }: Props) {
  const alt = t(locale, "cards.cardImageAlt", { title: card.title, character: card.characterName });

  return (
    <CardItemSurface
      href={localizePath(`${getRoutePathById("cards")}/${card.id}`, locale)}
      onClick={onClick}
      selection={selection}
      className="list-card flex min-w-0 w-full flex-col overflow-hidden text-left"
      cardId={card.id}
      label={t(locale, "cards.openDetail", { title: card.title, character: card.characterName })}
    >
      <div className="relative">
        <MemberCardArtwork
          assetId={card.assetId}
          characterId={card.characterId}
          rarity={card.rarity}
          cardType={card.cardType}
          alt={alt}
          attributeLabel={t(locale, `cards.attributes.${card.cardType}`)}
          fallbackLabel={card.characterName}
        />
        {badge && <ListCardBadge label={badge} />}
      </div>
      <CardCaption
        locale={locale}
        title={card.title}
        name={card.characterName}
        color={card.characterColor}
        icon={getRarityIconUrl(card.rarity)}
        rarity={t(locale, `cards.rarities.${card.rarity}`)}
        bandId={card.bandId}
        bandName={card.bandName}
      />
    </CardItemSurface>
  );
}

export function MemberCardTile({ card, locale, onClick, badge, selection }: Props) {
  return (
    <CardItemSurface
      href={localizePath(`${getRoutePathById("cards")}/${card.id}`, locale)}
      onClick={onClick}
      selection={selection}
      className="list-card flex min-w-0 flex-col items-center gap-1 overflow-hidden p-1 text-center"
      cardId={card.id}
      label={t(locale, "cards.openDetail", { title: card.title, character: card.characterName })}
    >
      <span className="relative block w-full">
        <MemberSquareArtwork locale={locale} card={card} />
        {badge && <ListCardBadge label={badge} position="right-0 top-0" />}
      </span>
      <span className="w-full min-w-0">
        <span className="block truncate text-caption text-ink">{card.characterName}</span>
        <span className="block truncate text-caption text-muted">{card.title}</span>
      </span>
    </CardItemSurface>
  );
}
