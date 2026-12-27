"use client";

import { useEffect, useMemo, useState } from "react";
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
  canPlayCardAnimation,
  getCardAnimationUrls,
  getCardBackgroundUrl,
  getCardCharacterUrl,
  getCardFullUrl,
  getCardSkillSpriteUrl,
  getCardThumbnailUrl,
  getCardTypeIconUrl,
  getRarityIconUrl,
  getBandSmallIconUrl,
} from "@/lib/cards/assets";
import type { CardViewModel } from "@/lib/cards/data";
import {
  maxMemberCardBuild,
  maxSkillLevel,
  memberCardLevelLimit,
  memberCardParameters,
  pickSkillLevel,
  type MemberCardBuild,
  type MemberCardGrowth,
} from "@/lib/cards/growth";
import {
  type SkillKind,
  type SkillViewModel,
} from "@/lib/cards/skills";
import { LevelControl, StepControl } from "@/components/shared/CardGrowthControls";
import AudioPlayButton from "@/components/shared/AudioPlayButton";
import CardParameters from "@/components/cards/CardParameters";
import CardSkill from "@/components/cards/CardSkill";
import CardMaterialsPanel from "@/components/cards/CardMaterialsPanel";
import type { CardMaterials } from "@/lib/cards/materials";

interface Props {
  locale: AppLocale;
  cardId: number;
  initialData: ServerFacetedValue<DetailData>;
  materials?: ServerFacetedValue<CardMaterials> | null;
  servers: GameServer[];
}

interface DetailData {
  card: CardViewModel | null;
  skills: SkillViewModel[];
  growth: MemberCardGrowth;
}

export default function CardDetail({ locale, initialData, materials: facetedMaterials = null, servers }: Props) {
  const server = useContentServer(locale, servers);
  const data = useMemo(() => moveReleaseUrls(valueForServer(initialData, server), entityServer(initialData, server)), [initialData, server]);
  const materials = useMemo(() => facetedMaterials && moveReleaseUrls(valueForServer(facetedMaterials, server), entityServer(facetedMaterials, server)), [facetedMaterials, server]);
  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={initialData.servers}>
      <CardDetailView locale={locale} data={data} materials={materials} />
    </ServerScope>
  );
}

export function buildCardGalleryAssets(
  card: Pick<CardViewModel, "id" | "assetId" | "rarity">,
  locale: AppLocale,
  resolveAssetUrl: (url: string) => string,
  includeAnimation = true,
): GalleryAsset[] {
  // The game gives every SSR card a two-part gacha show-up animation (MemberCard/<card id>/movie/...).
  const animation = includeAnimation && card.rarity === 4 ? getCardAnimationUrls(card.id).map(resolveAssetUrl) : [];
  const fullUrl = resolveAssetUrl(getCardFullUrl(card.assetId));
  return [
    { id: "full", label: t(locale, "cards.assets.full"), description: "1440 × 1920", url: fullUrl },
    ...(animation.length > 0 ? [{
      id: "animation",
      label: t(locale, "cards.assets.animation"),
      description: t(locale, "cards.assets.animationDescription"),
      url: animation[0]!,
      video: { parts: animation, poster: fullUrl },
      shape: "square" as const,
      downloadName: `card-${card.id}-animation.mp4`,
    }] : []),
    { id: "character", label: t(locale, "cards.assets.character"), description: t(locale, "cards.assets.transparentLayer"), url: resolveAssetUrl(getCardCharacterUrl(card.assetId)), transparent: true },
    ...(card.rarity >= 3 ? [{ id: "background", label: t(locale, "cards.assets.background"), description: "1440 × 1920", url: resolveAssetUrl(getCardBackgroundUrl(card.assetId)) }] : []),
    { id: "thumbnail", label: t(locale, "cards.assets.thumbnail"), description: "384 × 512", url: resolveAssetUrl(getCardThumbnailUrl(card.assetId)) },
    { id: "sprite", label: t(locale, "cards.assets.skillSprite"), description: "120 × 48", url: resolveAssetUrl(getCardSkillSpriteUrl(card.assetId)), transparent: true, compact: true },
  ];
}

function CardDetailView({ locale, data, materials }: { locale: AppLocale; data: DetailData; materials: CardMaterials | null }) {
  const assetUrl = useAssetUrl();
  const timeZone = useDisplayTimeZone();

  const card = data.card;
  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const isUnreleased = Boolean(card?.startAt && isSpoiler(card.startAt, now));
  const growth = data.growth;
  const maxBuild = useMemo(() => maxMemberCardBuild(growth), [growth]);
  const [build, setBuild] = useState<MemberCardBuild>(maxBuild);
  const [skillLevels, setSkillLevels] = useState<Partial<Record<SkillKind, number>>>({});
  const [animationSupported, setAnimationSupported] = useState(true);
  useEffect(() => setAnimationSupported(canPlayCardAnimation()), []);
  const assets = useMemo<GalleryAsset[]>(
    () => (card ? buildCardGalleryAssets(card, locale, assetUrl, animationSupported) : []),
    [card, locale, assetUrl, animationSupported],
  );

  if (!card) {
    return (
      <div className="py-6 text-center">
        <h1 className="text-subtitle text-ink">{t(locale, "cards.detailNotFound")}</h1>
        <p className="mx-auto mt-1 max-w-xl text-sm text-muted">{t(locale, "cards.detailNotFoundDescription")}</p>
      </div>
    );
  }

  if (isUnreleased && !showSpoiler) {
    return <SpoilerNotice locale={locale} />;
  }

  const attribute = t(locale, `cards.attributes.${card.cardType}`);
  const rarity = t(locale, `cards.rarities.${card.rarity}`);
  const levelLimit = memberCardLevelLimit(growth, build.awakeCount);
  const parameters = memberCardParameters(card, growth, build);
  const maxParameters = memberCardParameters(card, growth, maxBuild);
  const parameterScale = Math.max(maxParameters.performancePower, maxParameters.technicPower, maxParameters.visualPower);
  const isMaxBuild = build.level === maxBuild.level && build.awakeCount === maxBuild.awakeCount && build.rank === maxBuild.rank;
  const leaderSkillLevel = growth.rankSteps.find((step) => step.rank === build.rank)?.leaderSkillLevel;
  const skillLevelFor = (skill: SkillViewModel) =>
    (skill.kind === "leader" && leaderSkillLevel !== undefined ? leaderSkillLevel : skillLevels[skill.kind]) ?? maxSkillLevel(skill);
  // Leader skill level follows the awaken rank.
  const setSkillLevel = (skill: SkillViewModel, level: number) => {
    const rankStep = skill.kind === "leader"
      ? [...growth.rankSteps].reverse().find((step) => step.leaderSkillLevel <= level) ?? growth.rankSteps[0]
      : undefined;
    if (rankStep) setBuild((current) => ({ ...current, rank: rankStep.rank }));
    else setSkillLevels((current) => ({ ...current, [skill.kind]: level }));
  };
  const setAwakeCount = (awakeCount: number) =>
    setBuild((current) => ({ ...current, awakeCount, level: Math.min(current.level, memberCardLevelLimit(growth, awakeCount)) }));

  return (
    <div className="min-w-0 space-y-3">
      <DetailHero
        title={card.title}
        subtitle={<a href={localizePath(`/characters/${card.characterId}`, locale)} className="hover:text-primary hover:underline">{card.characterName}</a>}
        strap={card.characterColor ? { main: card.characterColor } : null}
        eyebrow={<>
          <BandLogoMark locale={locale} bandId={card.bandId} />
          <span>{card.bandName}</span>
          <img className="h-6 w-auto" src={assetUrl(getRarityIconUrl(card.rarity))} alt={rarity} />
          <span className="inline-flex items-center gap-1.5 text-ink"><img className="h-5 w-5" src={assetUrl(getCardTypeIconUrl(card.cardType))} alt="" aria-hidden="true" />{attribute}</span>
        </>}
      >
        {card.gachaVoice && (
          <p className="mt-1 flex max-w-[52ch] items-start gap-2 text-sm text-ink">
            {materials?.gachaVoiceUrl && (
              <AudioPlayButton locale={locale} size="sm" className="mt-0.5 shrink-0" track={{ id: `card-gacha-voice:${card.id}`, src: materials.gachaVoiceUrl, title: card.gachaVoice, subtitle: card.characterName }} />
            )}
            <span>{card.gachaVoice}</span>
          </p>
        )}
      </DetailHero>

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)] lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-24">
          <AssetGallery locale={locale} assets={assets} />
        </aside>

        <section className="min-w-0 space-y-3">
          <DetailList>
            <DetailRow label={t(locale, "cards.detailRarity")} value={rarity} />
            <DetailRow label={t(locale, "cards.detailAttribute")} value={<span className="inline-flex items-center gap-2"><img className="h-5 w-5" src={assetUrl(getCardTypeIconUrl(card.cardType))} alt="" aria-hidden="true" />{attribute}</span>} />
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
                {growth.awakeSteps.length > 1 && (
                  <StepControl
                    label={t(locale, "cards.growth.training")}
                    value={build.awakeCount}
                    options={growth.awakeSteps.map((step) => step.awakeCount)}
                    onChange={setAwakeCount}
                  />
                )}
                {growth.rankSteps.length > 1 && (
                  <StepControl
                    label={t(locale, "cards.growth.awaken")}
                    value={build.rank}
                    options={growth.rankSteps.map((step) => step.rank)}
                    onChange={(rank) => setBuild((current) => ({ ...current, rank }))}
                  />
                )}
              </div>
            )}
          </CardParameters>

          <section className="paper divide-y divide-divider">
            <h2 className="px-3 py-2 text-subtitle">{t(locale, "cards.skillsTitle")}</h2>
            {data.skills.map((skill) => {
              const current = pickSkillLevel(skill, skillLevelFor(skill));
              return (
                <CardSkill key={skill.kind} locale={locale} skill={skill} current={current} kind={t(locale, `cards.skillKinds.${skill.kind}`)}>
                  {skill.levels.length > 1 && (
                    <StepControl
                      label={t(locale, "cards.growth.skillLevel")}
                      value={current.level}
                      options={skill.levels.map((entry) => entry.level)}
                      onChange={(level) => setSkillLevel(skill, level)}
                    />
                  )}
                  {skill.kind === "leader" && growth.rankSteps.length > 0 && (
                    <p className="text-caption text-muted">{t(locale, "cards.growth.leaderSkillHint")}</p>
                  )}
                </CardSkill>
              );
            })}
          </section>

          {materials && materials.groups.length > 0 && <CardMaterialsPanel locale={locale} groups={materials.groups} />}

          <div className="flex justify-start">
            <a href={localizePath(getRoutePathById("cards"), locale)} className="button button-flat">
              {t(locale, "cards.backToList")}
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
