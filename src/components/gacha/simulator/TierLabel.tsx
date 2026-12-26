import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { getRarityIconUrl, type CardRarity } from "@/lib/cards/assets";
import type { SimulatorTier } from "@/lib/gacha/simulator";
import { getSupportRarityIconUrl, type SupportCardRarity } from "@/lib/support-cards/assets";

/** A tier's rarity, card kind and size. */
export default function TierLabel({ locale, tier }: { locale: AppLocale; tier: SimulatorTier }) {
  const rarity = tier.rarity ? t(locale, `cards.rarities.${tier.rarity}`) : "";
  const icon = tier.kind === "member" && [2, 3, 4, 20].includes(tier.rarity)
    ? getRarityIconUrl(tier.rarity as CardRarity)
    : tier.kind === "support" ? getSupportRarityIconUrl(tier.rarity as SupportCardRarity) : "";
  return (
    <span className="block min-w-0">
      <span className="flex min-w-0 items-center gap-2 text-label text-ink">
        {icon ? <img className="h-5 w-auto max-w-12 shrink-0 object-contain" src={icon} alt={rarity} /> : rarity && <span className="text-caption text-primary">{rarity}</span>}
        <span className="truncate">{t(locale, `gacha.poolKinds.${tier.kind}`)}</span>
      </span>
      <span className="mt-0.5 block text-caption text-muted">
        {t(locale, "gacha.poolSize", { count: tier.cards.length })}
        {tier.pickups.length > 0 && <> <span className="whitespace-nowrap">· {t(locale, "gacha.poolPickup", { count: tier.pickups.length })}</span></>}
      </span>
    </span>
  );
}
