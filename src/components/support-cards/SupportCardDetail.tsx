"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import AssetGallery, { type GalleryAsset } from "@/components/shared/AssetGallery";
import DetailHero from "@/components/shared/DetailHero";
import { DetailList, DetailRow } from "@/components/shared/DetailRows";
import { BandLogoMark } from "@/components/shared/BandLogo";
import { moveReleaseUrls } from "@/lib/assets/release";
import { entityServer, valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useAssetUrl, useContentServer } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { formatMasterDay } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { localizePath } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import {
  getSupportCardFullUrl,
  getSupportCardThumbnailUrl,
  getSupportCardSkillSpriteUrl,
  getSupportRarityIconUrl,
  getSupportCardTypeIconUrl,
} from "@/lib/support-cards/assets";
import {
  type SupportCardViewModel,
} from "@/lib/support-cards/data";
import {
  maxSupportCardBuild,
  supportCardLevelLimit,
  type SupportCardBuild,
  type SupportCardGrowth,
} from "@/lib/support-cards/growth";
import { levelParameters, maxSkillLevel, pickSkillLevel } from "@/lib/cards/growth";
import {
  type SkillViewModel,
} from "@/lib/cards/skills";
import {
  getBandSmallIconUrl,
  getCharacterFaceIconUrl,
} from "@/lib/cards/assets";
import { LevelControl, StepControl } from "@/components/shared/CardGrowthControls";
import CardParameters from "@/components/cards/CardParameters";
import CardSkill from "@/components/cards/CardSkill";
import CardMaterialsPanel from "@/components/cards/CardMaterialsPanel";
import type { CardMaterials } from "@/lib/cards/materials";

interface Props {
  locale: AppLocale;
  supportCardId: number;
  initialData: ServerFacetedValue<DetailData>;
  materials?: ServerFacetedValue<CardMaterials> | null;
  servers: GameServer[];
}

interface DetailData {
  card: SupportCardViewModel | null;
  skills: SkillViewModel[];
  growth: SupportCardGrowth;
}

export default function SupportCardDetail({ locale, initialData, materials: facetedMaterials = null, servers }: Props) {
  const server = useContentServer(locale, servers);
  const data = useMemo(() => moveReleaseUrls(valueForServer(initialData, server), entityServer(initialData, server)), [initialData, server]);
  const materials = useMemo(() => facetedMaterials && moveReleaseUrls(valueForServer(facetedMaterials, server), entityServer(facetedMaterials, server)), [facetedMaterials, server]);
  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={initialData.servers}>
      <SupportCardDetailView locale={locale} data={data} materials={materials} />
    </ServerScope>
  );
}

function SupportCardDetailView({ locale, data, materials }: { locale: AppLocale; data: DetailData; materials: CardMaterials | null }) {
  const assetUrl = useAssetUrl();
  const timeZone = useDisplayTimeZone();

  const card = data.card;
  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const isUnreleased = Boolean(card?.startAt && isSpoiler(card.startAt, now));
  const growth = data.growth;
  const maxBuild = useMemo(() => maxSupportCardBuild(growth), [growth]);
  const [build, setBuild] = useState<SupportCardBuild>(maxBuild);
  const assets = useMemo<GalleryAsset[]>(() => {
    if (!card) return [];
    return [
      { id: "full", label: t(locale, "cards.assets.full"), description: "1920 × 1080", url: assetUrl(getSupportCardFullUrl(card.assetId)) },
      { id: "thumbnail", label: t(locale, "cards.assets.thumbnail"), description: "512 × 288", url: assetUrl(getSupportCardThumbnailUrl(card.assetId)) },
      { id: "sprite", label: t(locale, "cards.assets.skillSprite"), description: "120 × 48", url: assetUrl(getSupportCardSkillSpriteUrl(card.assetId)), transparent: true, compact: true },
    ];
  }, [card, locale, assetUrl]);

  if (!card) {
    return (
      <div className="py-6 text-center">
        <h1 className="text-subtitle text-ink">{t(locale, "supportCards.detailNotFound")}</h1>
        <p className="mx-auto mt-1 max-w-xl text-sm text-muted">{t(locale, "cards.detailNotFoundDescription")}</p>
      </div>
    );
  }

  if (isUnreleased && !showSpoiler) {
    return <SpoilerNotice locale={locale} />;
  }

  const attribute = t(locale, `cards.attributes.${card.cardType}`);
  const rarity = t(locale, `cards.rarities.${card.rarity}`);
  const levelLimit = supportCardLevelLimit(growth, build.rank);
  const parameters = levelParameters(card, growth.levelCurve, build.level);
  const maxParameters = levelParameters(card, growth.levelCurve, maxBuild.level);
  const parameterScale = Math.max(maxParameters.performancePower, maxParameters.technicPower, maxParameters.visualPower);
  const isMaxBuild = build.level === maxBuild.level && build.rank === maxBuild.rank;
  const rankStep = growth.rankSteps.find((step) => step.rank === build.rank);
  const skillLevelFor = (skill: SkillViewModel) =>
    (skill.kind === "gekisou" ? rankStep?.gekisouSupportSkillLevel : rankStep?.supportSkillLevel) ?? maxSkillLevel(skill);
  const setRank = (rank: number) =>
    setBuild((current) => ({ rank, level: Math.min(current.level, supportCardLevelLimit(growth, rank)) }));

  return (
    <div className="min-w-0 space-y-3">
      <DetailHero
        title={card.title}
        subtitle={card.name}
        eyebrow={<>
          <BandLogoMark locale={locale} bandId={card.bandId} />
          <span>{card.bandName}</span>
          {getSupportRarityIconUrl(card.rarity)
            ? <img className="h-6 w-auto" src={assetUrl(getSupportRarityIconUrl(card.rarity))} alt={rarity} />
            : <span className="text-ink">{rarity}</span>}
          <span className="inline-flex items-center gap-1.5 text-ink"><img className="h-5 w-5" src={assetUrl(getSupportCardTypeIconUrl(card.cardType))} alt="" aria-hidden="true" />{attribute}</span>
        </>}
      >
        {card.characters.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-2">
            {card.characters.map((character) => (
              <li key={character.id}>
                <a href={localizePath(`/characters/${character.id}`, locale)} className="interactive inline-flex items-center gap-1.5 px-1 py-1 text-sm text-primary hover:underline">
                  <img className="h-7 w-7 rounded-full bg-track object-cover" src={assetUrl(getCharacterFaceIconUrl(character.id))} alt="" aria-hidden="true" />
                  {character.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </DetailHero>

      <div className="grid min-w-0 gap-3 lg:grid-cols-2 lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-24">
          <AssetGallery locale={locale} assets={assets} shape="wide" />
        </aside>

        <section className="min-w-0 space-y-3">
          <DetailList>
            <DetailRow label={t(locale, "cards.detailRarity")} value={rarity} />
            <DetailRow label={t(locale, "cards.detailAttribute")} value={<span className="inline-flex items-center gap-2"><img className="h-5 w-5" src={assetUrl(getSupportCardTypeIconUrl(card.cardType))} alt="" aria-hidden="true" />{attribute}</span>} />
            <DetailRow
              label={t(locale, "cards.detailBand")}
              value={
                <span className="inline-flex items-center gap-2">
                  {card.bandId > 0 && (
                    <img
                      className="h-5 w-5 object-contain"
                      src={assetUrl(getBandSmallIconUrl(card.bandId))}
                      alt=""
                      aria-hidden="true"
                      onError={(e) => { (e.target as HTMLElement).style.display = 'none'; }}
                    />
                  )}
                  {card.bandName}
                </span>
              }
            />
            <DetailRow label={t(locale, "cards.detailReleasedAt")} value={formatMasterDay(card.startAt, locale, timeZone)} />
            <DetailRow label={t(locale, "cards.detailCardId")} value={`#${card.id}`} />
            <DetailRow label={t(locale, "cards.detailAssetId")} value={`#${card.assetId}`} />
          </DetailList>
          <CardParameters locale={locale} values={parameters} max={parameterScale} isMaxBuild={isMaxBuild}>
            {growth.levelCurve.length > 0 && (
              <div className="space-y-2 border-b border-divider p-3">
                <LevelControl locale={locale} level={build.level} limit={levelLimit} onChange={(level) => setBuild((current) => ({ ...current, level }))} />
                {growth.rankSteps.length > 1 && (
                  <StepControl
                    label={t(locale, "supportCards.growth.limitBreak")}
                    value={build.rank}
                    options={growth.rankSteps.map((step) => step.rank)}
                    onChange={setRank}
                  />
                )}
              </div>
            )}
          </CardParameters>

          <section className="paper divide-y divide-divider">
            <h2 className="px-3 py-2 text-subtitle">{t(locale, "supportCards.skillsTitle")}</h2>
            {data.skills.length > 0 ? data.skills.map((skill, index) => (
              <CardSkill
                key={`${skill.id}-${index}`}
                locale={locale}
                skill={skill}
                current={pickSkillLevel(skill, skillLevelFor(skill))}
                kind={t(locale, skill.kind === "gekisou" ? "supportCards.skillKinds.gekisouSupport" : "supportCards.skillKinds.support")}
              />
            )) : (
              <p className="p-3 text-sm text-muted">{t(locale, "characters.related.none")}</p>
            )}
          </section>

          {card.diaryText && (
            <section className="paper">
              <h2 className="border-b border-divider px-3 py-2 text-subtitle">{t(locale, "supportCards.diaryTitle")}</h2>
              <p className="whitespace-pre-wrap p-3 text-sm leading-6 [overflow-wrap:anywhere]">{card.diaryText}</p>
            </section>
          )}

          {materials && materials.groups.length > 0 && <CardMaterialsPanel locale={locale} groups={materials.groups} />}

          <div className="flex justify-start">
            <a href={localizePath(getRoutePathById("support-cards"), locale)} className="button button-flat">
              {t(locale, "supportCards.backToList")}
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
