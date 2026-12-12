import UpgradeCostTable from "@/components/shared/UpgradeCostTable";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getCardThumbnailUrl, getCardTypeIconUrl } from "@/lib/cards/assets";
import { entityLinkPath } from "@/lib/route/entity-link";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { skillLevelRanges, type SkillListRow } from "@/lib/skills/skill-list";
import { getSupportCardThumbnailUrl } from "@/lib/support-cards/assets";

function levelEffect(description: string, previous: string | undefined) {
  if (!description) return "—";
  if (!previous) return description;
  const numbers = /(\d+(?:[.,]\d+)*[%％]?)/;
  const before = previous.split(numbers);
  const parts = description.split(numbers);
  if (before.length !== parts.length || parts.some((part, i) => i % 2 === 0 && part !== before[i])) return description;
  return parts.map((part, i) => part === before[i] ? part : <strong key={i} className="font-medium text-primary">{part}</strong>);
}

export default function SkillDetails({ locale, row }: { locale: AppLocale; row: SkillListRow }) {
  const assetUrl = useAssetUrl();
  const { entry, cards, materials } = row;
  const ranges = skillLevelRanges(entry.levels);
  const levelLabel = (n: number) => t(locale, "skillsDictionary.levelSingle", { n });

  return (
    <div className="space-y-3 px-3 pb-3 text-sm sm:px-4 sm:pb-4">
      <dl className="divide-y divide-divider">
        {ranges.map(({ from, to, description }, index) => (
          <div key={from} className="grid grid-cols-[4rem_minmax(0,1fr)] items-baseline gap-2 py-1">
            <dt className="text-caption tabular-nums text-primary">{levelLabel(from)}{to !== from && `–${to}`}</dt>
            <dd className="whitespace-pre-line tabular-nums">{levelEffect(description, ranges[index - 1]?.description)}</dd>
          </div>
        ))}
      </dl>
      {cards.length > 0 && (
        <section>
          <h3 className="mb-1 text-label text-muted">{t(locale, "skillsDictionary.relatedCards")}</h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-x-3">
            {cards.map((card) => {
              const member = "characterName" in card;
              const routeId = member ? "cards" : "support-cards";
              const thumbnail = member ? getCardThumbnailUrl(card.assetId) : getSupportCardThumbnailUrl(card.assetId);
              return (
                <li key={`${routeId}:${card.id}`} className="min-w-0">
                  <a
                    className="interactive flex min-h-12 items-center gap-2 py-1 text-primary hover:underline"
                    href={localizePath(entityLinkPath({ routeId, detailId: card.id }), locale)}
                  >
                    <img src={assetUrl(thumbnail)} alt="" loading="lazy" decoding="async" className={member ? "h-10 w-8 shrink-0 object-cover" : "h-8 w-12 shrink-0 object-cover"} />
                    <img src={getCardTypeIconUrl(card.cardType)} alt="" className="size-4 shrink-0" />
                    <span className="min-w-0">
                      {member && card.characterName !== card.title && <span className="block text-caption text-muted">{card.characterName}</span>}
                      {card.title || `#${card.id}`}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {materials.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-label text-muted">{t(locale, "skillsDictionary.upgradeMaterials")}</h3>
          {materials.map(({ id, steps }) => (
            <div key={id} className="overflow-x-auto">
              {materials.length > 1 && <h4 className="text-label">{t(locale, "skillsDictionary.upgradeGroup", { id })}</h4>}
              <UpgradeCostTable
                locale={locale}
                cumulative
                steps={steps.map((step) => ({
                  from: levelLabel(step.from),
                  to: levelLabel(step.to),
                  costs: step.costs.map((cost) => ({
                    id: cost.id,
                    name: cost.name,
                    count: cost.count,
                    imageUrl: assetUrl(cost.imageUrl),
                    ...(cost.link && { href: entityLinkPath(cost.link) }),
                  })),
                }))}
              />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
