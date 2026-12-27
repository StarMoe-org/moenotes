"use client";

import { useMemo } from "react";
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
import { localizePath } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import {
  getCharacterSpriteUrl,
  getCharacterThumbnailUrl,
  getCharacterFaceIconUrl,
  getCharacterBoardIconUrl,
} from "@/lib/cards/assets";
import {
  type CardViewModel,
} from "@/lib/cards/data";
import {
  type CharacterProgressionData,
  type CharacterViewModel,
} from "@/lib/characters/data";
import { CharacterSectionTabs, CostumesPanel, RankRewardsPanel, useCharacterSection } from "@/components/characters/CharacterSections";
import CharacterVoicesSection from "@/components/characters/CharacterVoices";
import { BondPartnersPanel, CharacterMissionsPanel, RelatedPanels } from "@/components/characters/CharacterExtraSections";
import type { CharacterExtrasData } from "@/lib/characters/relations";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  characterId: number;
  initialData: ServerFacetedValue<DetailData>;
  progressionData: ServerFacetedValue<CharacterProgressionData> | null;
  extrasData: ServerFacetedValue<CharacterExtrasData>;
  servers: GameServer[];
}

interface DetailData {
  character: CharacterViewModel | null;
  cards: CardViewModel[];
}

export default function CharacterDetail({ locale, initialData, progressionData, extrasData, servers }: Props) {
  const server = useContentServer(locale, servers);
  const data = useMemo(() => moveReleaseUrls(valueForServer(initialData, server), entityServer(initialData, server)), [initialData, server]);
  const progression = useMemo(
    () => progressionData?.servers.includes(server) ? valueForServer(progressionData, server) : null,
    [progressionData, server],
  );
  const extras = useMemo(() => moveReleaseUrls(valueForServer(extrasData, server), entityServer(extrasData, server)), [extrasData, server]);
  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={initialData.servers}>
      <CharacterDetailView locale={locale} data={data} progression={progression} extras={extras} />
    </ServerScope>
  );
}

function CharacterDetailView({ locale, data, progression, extras }: { locale: AppLocale; data: DetailData; progression: CharacterProgressionData | null; extras: CharacterExtrasData }) {
  const assetUrl = useAssetUrl();
  const { showSpoiler, now } = useSpoilerSetting();
  const visibleCards = useMemo(() => {
    if (showSpoiler) return data.cards;
    return data.cards.filter((card) => !isSpoiler(card.startAt, now));
  }, [data.cards, showSpoiler, now]);
  const visibleExtras = useMemo(() => {
    if (showSpoiler) return extras;
    return {
      ...extras,
      supportCards: extras.supportCards.filter((card) => !isSpoiler(card.startAt, now)),
    };
  }, [extras, showSpoiler, now]);
  const [section, setSection] = useCharacterSection();

  const character = data.character;
  const characterNames = useMemo(() => new Map(extras.characters.map((entry) => [entry.id, entry.name])), [extras.characters]);

  const assets = useMemo<GalleryAsset[]>(() => {
    if (!character || character.isNonPlayable) return [];
    return [
      { id: "sprite", label: t(locale, "characters.assets.sprite"), url: assetUrl(getCharacterSpriteUrl(character.id)), transparent: true },
      { id: "thumbnail", label: t(locale, "characters.assets.thumbnail"), url: assetUrl(getCharacterThumbnailUrl(character.id)) },
      { id: "face", label: t(locale, "characters.assets.face"), url: assetUrl(getCharacterFaceIconUrl(character.id)), transparent: true, compact: true },
      { id: "board", label: t(locale, "characters.assets.board"), url: assetUrl(getCharacterBoardIconUrl(character.id)), transparent: true, compact: true },
    ];
  }, [character, locale, assetUrl]);

  if (!character) {
    return (
      <div className="py-6 text-center">
        <h1 className="text-subtitle text-ink">{t(locale, "characters.detailNotFound")}</h1>
        <p className="mx-auto mt-1 max-w-xl text-sm text-muted">{t(locale, "characters.detailNotFoundDescription")}</p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      <CharacterHero locale={locale} character={character} />

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)] lg:items-start">
        <aside className="min-w-0 lg:sticky lg:top-24">
          <AssetGallery
            locale={locale}
            assets={assets}
            fallback={
              <div
                className="paper grid aspect-[3/4] w-full select-none place-items-center bg-track text-heading text-muted"
                aria-hidden="true"
              >
                {Array.from(character.name.trim())[0]?.toUpperCase() ?? "?"}
              </div>
            }
          />
        </aside>

        <section className="min-w-0 space-y-3">
          <CharacterSectionTabs locale={locale} value={section} onChange={setSection} />
          {section === "costumes" && <CostumesPanel locale={locale} costumes={progression?.costumes ?? []} />}
          {section === "voices" && <CharacterVoicesSection locale={locale} characterId={character.id} characterNames={characterNames} cards={visibleCards} />}
          {section === "bonds" && <>
            <BondPartnersPanel locale={locale} extras={extras} />
            <RankRewardsPanel locale={locale} title={t(locale, "characters.rewards.friendshipTitle")} groups={progression?.friendshipRewards ?? []} />
          </>}
          {section === "missions" && <CharacterMissionsPanel locale={locale} characterName={character.name} extras={extras} />}
          {section === "related" && <RelatedPanels locale={locale} cards={visibleCards} extras={visibleExtras} />}
          {section === "profile" && <>
            <DetailList>
              <DetailRow label={t(locale, "characters.detailBand")} value={character.bandName} />
              <DetailRow
                label={t(locale, "characters.detailColor")}
                value={
                  <span className="inline-flex items-center gap-2">
                    <span className="size-3 border border-divider" style={{ backgroundColor: character.mainColor }} />
                    <span className="font-[var(--font-mono)] text-caption">{character.mainColor}</span>
                  </span>
                }
              />
              <DetailRow label={t(locale, "characters.detailPart")} value={character.bandPart} />
              <DetailRow label={t(locale, "characters.detailBirthday")} value={character.birthday} />
              {character.height && <DetailRow label={t(locale, "characters.detailHeight")} value={character.height} />}
              {character.school && (
                <DetailRow label={t(locale, "characters.detailSchool")} value={character.schoolClass ? `${character.school} ${character.schoolClass}` : character.school} />
              )}
              {character.hobby && <DetailRow label={t(locale, "characters.detailHobby")} value={character.hobby} />}
              {character.favoriteFood && <DetailRow label={t(locale, "characters.detailFavoriteFood")} value={character.favoriteFood} />}
              {character.constellation && <DetailRow label={t(locale, "characters.detailConstellation")} value={character.constellation} />}
              <DetailRow label={t(locale, "characters.detailVoiceActor")} value={character.voiceActor} />
            </DetailList>

            {character.description && (
              <div className="paper p-3">
                <h2 className="text-subtitle text-ink">{t(locale, "characters.profileTitle")}</h2>
                <p className="mt-1 whitespace-pre-line text-sm [overflow-wrap:anywhere] text-ink">{character.description}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-label text-ink">
                {t(locale, "characters.related.summary", { cards: visibleCards.length, supportCards: visibleExtras.supportCards.length, stories: extras.stories.length + extras.friendshipStories.length })}
              </p>
              <button type="button" onClick={() => setSection("related")} className="button button-flat button-small">
                {t(locale, "characters.related.open")}
              </button>
            </div>

            <RankRewardsPanel locale={locale} title={t(locale, "characters.rewards.rankTitle")} groups={progression?.rankRewards ?? []} />
          </>}

          <a href={localizePath(getRoutePathById("characters"), locale)} className="button button-flat">
            {t(locale, "characters.backToList")}
          </a>
        </section>
      </div>
    </div>
  );
}

function CharacterHero({ locale, character }: { locale: AppLocale; character: CharacterViewModel }) {
  return (
    <DetailHero
      title={character.name}
      subtitle={character.enName || undefined}
      strap={{ main: character.mainColor, sub: character.subColor }}
      eyebrow={<>
        <BandLogoMark locale={locale} bandId={character.bandId} />
        <span>{character.bandName}</span>
        <span className="text-caption text-muted">{character.bandPart}</span>
      </>}
    >
      {character.catchCopy && <p className="mt-1 max-w-[52ch] text-sm text-ink">{character.catchCopy}</p>}
    </DetailHero>
  );
}

