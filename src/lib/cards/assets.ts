import { DEFAULT_LOCALE, type AppLocale } from "@/config/locales";
import { releaseFileUrl } from "@/lib/assets/release";
import { getAssetUrl } from "@/lib/assets/url";

export type CardRarity = 2 | 3 | 4 | 20;
export type CardType = 1 | 2 | 3 | 4 | 5;

const rarityNames: Record<CardRarity, "R" | "SR" | "SSR" | "BD"> = {
  2: "R",
  3: "SR",
  4: "SSR",
  20: "BD",
};

const cardTypeColors: Record<CardType, "Green" | "Red" | "Blue" | "Yellow" | "Purple"> = {
  1: "Red",
  2: "Blue",
  3: "Green",
  4: "Yellow",
  5: "Purple",
};

export function getCardThumbnailUrl(assetId: number): string {
  return getAssetUrl({ path: `MemberCard/${assetId}/member_thumbnail_atlas.png` });
}

export function getCardFullUrl(assetId: number): string {
  return getAssetUrl({ path: `MemberCard/${assetId}/member_full_atlas.png` });
}

export function getCardCharacterUrl(assetId: number): string {
  return getAssetUrl({ path: `MemberCard/${assetId}/member_character_atlas.png` });
}

export function getCardBackgroundUrl(assetId: number): string {
  return getAssetUrl({ path: `MemberCard/${assetId}/member_background_atlas.png` });
}

export function getCardSkillSpriteUrl(assetId: number): string {
  return getAssetUrl({ path: `MemberCard/${assetId}/skill_sprite_atlas.png` });
}

const CARD_ANIMATION_PARTS = ["anime_part1", "anime_part2"] as const;

/**
 * The gacha show-up animation's MP4 parts, in playback order. The movie folder is keyed by the card id
 * (`MasterMemberCard._id`), not the asset id. The same files are published in every language, so their URLs use the
 * default language like the other card art; the page moves them to its server's catalog.
 */
export function getCardAnimationUrls(cardId: number): string[] {
  return CARD_ANIMATION_PARTS.map((part) => releaseFileUrl(`MemberCard/${cardId}/movie/${part}`, `${part}.mp4`, DEFAULT_LOCALE));
}

/**
 * The exported gacha movies are VP9 in MP4 (`vp09`). Safari decodes VP9 only in WebM, so it cannot play these
 * files; the card page checks this type and omits the animation asset when the browser does not support it.
 */
export const CARD_ANIMATION_TYPE = 'video/mp4; codecs="vp09.00.10.08"';

/** Whether this browser can play the card gacha movies (assumed true on the server, where the check cannot run). */
export function canPlayCardAnimation(): boolean {
  if (typeof document === "undefined") return true;
  return document.createElement("video").canPlayType(CARD_ANIMATION_TYPE) !== "";
}

export function getCharacterThumbnailUrl(characterId: number | string): string {
  return getAssetUrl({ path: `Character/Image/${characterId}/character_thumbnail.png` });
}

export function getCharacterSpriteUrl(characterId: number): string {
  return getAssetUrl({ path: `Character/Image/${characterId}/character_sprite.png` });
}

export function getCharacterFaceIconUrl(characterId: number): string {
  return getAssetUrl({ path: `Character/Image/${characterId}/character_face_icon.png` });
}

export function getCharacterBoardIconUrl(characterId: number): string {
  return getAssetUrl({ path: `Character/Image/${characterId}/board_icon.png` });
}

// Some band logos are lettered per language.
export function getBandLogoUrl(bandId: number | string, locale: AppLocale): string {
  return getAssetUrl({ path: `Band/${bandId}/band_logo.png`, locale });
}

export function getBandLogoWhiteUrl(bandId: number, locale: AppLocale): string {
  return getAssetUrl({ path: `Band/${bandId}/band_logo_white.png`, locale });
}

export function getBandSmallIconUrl(bandId: number): string {
  if (!(bandId > 0)) return "";
  return getAssetUrl({ path: `Band/${bandId}/band_small_Icon.png` });
}

export function getBandSmallIconWhiteUrl(bandId: number): string {
  return getAssetUrl({ path: `Band/${bandId}/band_small_icon_white.png` });
}

export function getBandRoomBackgroundUrl(bandId: number): string {
  return getAssetUrl({ path: `Band/${bandId}/band_room_background.png` });
}

export function getBandStageBackgroundUrl(bandId: number): string {
  return getAssetUrl({ path: `Band/${bandId}/band_stage_background.png` });
}

export function getBandStudioBackgroundUrl(bandId: number): string {
  return getAssetUrl({ path: `Band/${bandId}/band_studio_background.png` });
}

export function getCardFrameUrl(rarity: CardRarity): string {
  return `/assets/FrameMemberThum_${rarityNames[rarity]}.png`;
}

export function getCardSquareFrameUrl(rarity: CardRarity): string {
  return `/assets/FrameSquare_${rarityNames[rarity]}.png`;
}

export function getRarityIconUrl(rarity: CardRarity): string {
  return `/assets/RarityIcon_${rarityNames[rarity]}.png`;
}

/** The awaken (`cardRank`) icon: rank n lights n of the star's five segments. */
export function getCardRankIconUrl(rank: number): string {
  return `/assets/CardRank${Math.min(Math.max(Math.round(rank), 0), 5)}.png`;
}

export function getCardTypeIconUrl(cardType: CardType): string {
  return `/assets/CardType-${cardTypeColors[cardType]}.png`;
}

export function getSkillIconUrl(assetName: string): string {
  return getAssetUrl({ path: `Character/Skill/${assetName}.png` });
}

