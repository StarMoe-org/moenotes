"use client";

import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import ListCardBadge from "@/components/shared/ListCardBadge";
import MemberCardArtwork from "@/components/shared/MemberCardArtwork";
import type { CardRarity, CardType } from "@/lib/cards/assets";
import { formatCompactCount } from "@/lib/format/compact-count";
import type { GachaDrawEntry, GachaItemPrize } from "@/lib/gacha/data";
import { isTopPrize } from "@/lib/gacha/simulator";
import { getItemIconUrl } from "@/lib/items/assets";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { getSupportCardThumbnailUrl, getSupportRarityIconUrl, type SupportCardRarity } from "@/lib/support-cards/assets";

export interface GachaPrizeCard {
  assetId: number;
  characterId: number;
  rarity: number;
  cardType: number;
  name: string;
  title: string;
}

interface Props {
  locale: AppLocale;
  prize: Pick<GachaDrawEntry, "kind" | "rarity" | "amount" | "pickup">;
  card?: GachaPrizeCard | undefined;
  item?: GachaItemPrize | undefined;
  /** Highlights the top rarities, for a list that mixes all of them. */
  highlight?: boolean;
  /** Shrinks the attribute icon, for tiles about 5rem wide. */
  compact?: boolean;
  children?: ReactNode;
}

/** One drawn prize: the card's or item's artwork with its rarity and pickup badge. */
export default function GachaPrizeTile({ locale, prize, card, item, highlight = true, compact = false, children }: Props) {
  const assetUrl = useAssetUrl();
  const label = card ? `${card.name} · ${card.title}` : item ? `${item.name} ${t(locale, "gacha.itemAmount", { count: prize.amount.toLocaleString(locale) })}` : "";
  const top = highlight && isTopPrize(prize);
  const supportIcon = prize.kind === "support" ? getSupportRarityIconUrl(prize.rarity as SupportCardRarity) : "";
  return (
    <div title={label} className={`relative min-w-0 overflow-hidden rounded-[2px] border bg-track ${top ? "border-primary ring-1 ring-primary" : "border-divider"}`}>
      <span className="sr-only">{label}</span>
      {card && prize.kind === "member" ? (
        <MemberCardArtwork assetId={card.assetId} characterId={card.characterId} rarity={card.rarity as CardRarity} cardType={card.cardType as CardType} alt="" attributeLabel={t(locale, `cards.attributes.${card.cardType}`)} fallbackLabel={card.name} className={compact ? "[&>img:last-child]:left-1 [&>img:last-child]:top-1 [&>img:last-child]:h-5 [&>img:last-child]:w-5" : ""} />
      ) : card ? (
        <div className="relative aspect-[3/4]">
          <img className="h-full w-full object-cover" src={assetUrl(getSupportCardThumbnailUrl(card.assetId))} alt="" loading="lazy" />
          <span className="absolute inset-x-0 bottom-0 flex justify-center bg-black/65 py-1">
            {supportIcon ? <img className="h-4 w-auto" src={supportIcon} alt="" /> : <span className="text-caption text-white">{t(locale, `cards.rarities.${prize.rarity}`)}</span>}
          </span>
        </div>
      ) : (
        <div className="grid aspect-[3/4] place-items-center p-2">
          <img className="max-h-[60%] w-auto object-contain" src={item ? assetUrl(getItemIconUrl(item.imagePath, locale)) : ""} alt="" loading="lazy" />
          <span className="font-mono text-caption text-primary">{t(locale, "gacha.itemAmount", { count: formatCompactCount(prize.amount) })}</span>
        </div>
      )}
      {prize.pickup && prize.kind !== "item" && <ListCardBadge label={t(locale, "gacha.pickup")} position="right-1 top-1" />}
      {children}
    </div>
  );
}
