"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import CardCaption from "@/components/cards/CardCaption";
import ListCardBadge from "@/components/shared/ListCardBadge";
import SupportCardArtwork from "@/components/support-cards/SupportCardArtwork";
import { SupportSquareArtwork } from "@/components/shared/CardSquareArtwork";
import CardItemSurface, { type CardItemSelection } from "@/components/shared/CardItemSurface";
import { getRoutePathById } from "@/lib/route/registry";
import { getSupportRarityIconUrl } from "@/lib/support-cards/assets";
import type { SupportCardViewModel } from "@/lib/support-cards/data";

interface Props {
  card: SupportCardViewModel;
  locale: AppLocale;
  onClick?: () => void;
  badge?: string | undefined;
  selection?: CardItemSelection | undefined;
}

export default function SupportCardItem({ card, locale, onClick, badge, selection }: Props) {
  const alt = t(locale, "supportCards.cardImageAlt", { title: card.title, character: card.name });

  return (
    <CardItemSurface
      href={localizePath(`${getRoutePathById("support-cards")}/${card.id}`, locale)}
      onClick={onClick}
      selection={selection}
      className="list-card flex min-w-0 w-full flex-col overflow-hidden text-left"
      cardId={card.id}
      label={t(locale, "supportCards.openDetail", { title: card.title, character: card.name })}
    >
      <div className="relative">
        <SupportCardArtwork
          assetId={card.assetId}
          characterIds={card.characterIds}
          rarity={card.rarity}
          cardType={card.cardType}
          alt={alt}
          attributeLabel={t(locale, `cards.attributes.${card.cardType}`)}
          fallbackLabel={card.name}
        />
        {badge && <ListCardBadge label={badge} />}
      </div>
      <CardCaption
        locale={locale}
        title={card.title}
        name={card.name}
        color={card.characters[0]?.color || "var(--primary)"}
        icon={getSupportRarityIconUrl(card.rarity)}
        rarity={t(locale, `cards.rarities.${card.rarity}`)}
        bandId={card.bandId}
        bandName={card.bandName}
      />
    </CardItemSurface>
  );
}

export function SupportCardTile({ card, locale, onClick, badge, selection }: Props) {
  return (
    <CardItemSurface
      href={localizePath(`${getRoutePathById("support-cards")}/${card.id}`, locale)}
      onClick={onClick}
      selection={selection}
      className="list-card flex min-w-0 flex-col items-center gap-1 overflow-hidden p-1 text-center"
      cardId={card.id}
      label={t(locale, "supportCards.openDetail", { title: card.title, character: card.name })}
    >
      <span className="relative block w-full">
        <SupportSquareArtwork locale={locale} card={card} />
        {badge && <ListCardBadge label={badge} position="right-0 top-0" />}
      </span>
      <span className="w-full min-w-0">
        <span className="block truncate text-caption text-ink">{card.name}</span>
        <span className="block truncate text-caption text-muted">{card.title}</span>
      </span>
    </CardItemSurface>
  );
}
