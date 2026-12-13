import type { AppLocale } from "@/config/locales";
import { GAME_SERVERS, type GameServer } from "@/config/servers";
import { assetConfig } from "@/config/assets";
import {
  getBandLogoUrl,
  getBandLogoWhiteUrl,
  getBandRoomBackgroundUrl,
  getBandSmallIconUrl,
  getBandSmallIconWhiteUrl,
  getBandStageBackgroundUrl,
  getBandStudioBackgroundUrl,
  getCardBackgroundUrl,
  getCardCharacterUrl,
  getCardFullUrl,
  getCardThumbnailUrl,
  getCharacterSpriteUrl,
  getCharacterThumbnailUrl,
} from "@/lib/cards/assets";
import { filterReleasedCharacterFacets, getBuildReleasedCharacterServers } from "@/lib/characters/release";
import {
  getBuildBackgrounds,
  getBuildCards,
  getBuildCharacters,
  getBuildDegrees,
  getBuildStamps,
  getBuildSupportCards,
} from "@/lib/masterdata/build-data";
import { restrictFacetServers, type ServerFaceted } from "@/lib/servers/facets";
import { filterReleasedFacetsByServer, isStoryReleasedAt, storyReleaseDates } from "@/lib/story/release";
import { getSupportCardFullUrl, getSupportCardThumbnailUrl } from "@/lib/support-cards/assets";
import type {
  ProfileAssetCategoryId,
  ProfileBandFilterOption,
  ProfileCharacterFilterOption,
  ProfileServerAssetItem,
  ProfileServerCatalog,
} from "@/types/profile-maker";
import { getDefaultAspectRatioForAssetKind } from "./constants";

function extractLogicalAssetPath(imageUrl: string): string {
  if (!imageUrl) return "";
  const root = `${assetConfig.api}/`;
  if (!imageUrl.startsWith(root)) return imageUrl;

  const parts = imageUrl.slice(root.length).split("/").filter(Boolean);
  if (parts.length < 3) return imageUrl;

  const decoded = parts.map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  });
  // Drop the leading locale/language prefix (`zh-Hans`, `ja-jp`, etc.).
  const rest = decoded.slice(1);
  if (rest.length < 2) return imageUrl;

  const fileName = rest[rest.length - 1] ?? "";
  const keySegments = rest.slice(0, -1);
  const lastKeySegment = keySegments[keySegments.length - 1] ?? "";
  if (lastKeySegment && fileName.toLowerCase() === `${lastKeySegment}.webp`.toLowerCase()) {
    return `${keySegments.join("/")}.png`;
  }
  return imageUrl;
}

function mergeServers(a: readonly GameServer[], b: readonly GameServer[]): GameServer[] {
  const present = new Set([...a, ...b]);
  return GAME_SERVERS.filter((server) => present.has(server));
}

function mergeNumberArrays(a?: readonly number[], b?: readonly number[]): number[] | undefined {
  if (!a?.length && !b?.length) return undefined;
  const merged = new Set<number>([...(a ?? []), ...(b ?? [])]);
  return merged.size > 0 ? [...merged] : undefined;
}

function dedupeServerItems(items: readonly ProfileServerAssetItem[]): ProfileServerAssetItem[] {
  const byKey = new Map<string, ProfileServerAssetItem>();
  for (const item of items) {
    const existing = byKey.get(item.key);
    if (!existing) {
      byKey.set(item.key, {
        ...item,
        servers: [...item.servers],
        ...(item.characterIds ? { characterIds: [...item.characterIds] } : {}),
        ...(item.bandIds ? { bandIds: [...item.bandIds] } : {}),
      });
      continue;
    }
    const mergedCharacterIds = mergeNumberArrays(existing.characterIds, item.characterIds);
    const mergedBandIds = mergeNumberArrays(existing.bandIds, item.bandIds);
    byKey.set(item.key, {
      ...existing,
      servers: mergeServers(existing.servers, item.servers),
      ...(mergedCharacterIds ? { characterIds: mergedCharacterIds } : {}),
      ...(mergedBandIds ? { bandIds: mergedBandIds } : {}),
    });
  }
  return [...byKey.values()];
}

function hasReleaseDateValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed !== "" && trimmed.toLowerCase() !== "null";
}

function filterPublicDegreesByServer<T extends { startAt: string }>(
  degrees: readonly ServerFaceted<T>[],
  now: number,
): ServerFaceted<T>[] {
  if (!Number.isFinite(now)) return [];
  return degrees.flatMap((degree) => {
    const dates = storyReleaseDates(degree);
    const allowedServers = degree.servers.filter((server) => {
      const startAt = dates[server];
      return !hasReleaseDateValue(startAt) || isStoryReleasedAt(startAt, now);
    });
    const safe = restrictFacetServers(degree, allowedServers);
    return safe ? [safe] : [];
  });
}

export async function getBuildProfileCatalog(locale: AppLocale): Promise<ProfileServerCatalog> {
  const now = Date.now();
  const [
    backgrounds,
    rawCards,
    rawSupportCards,
    characterData,
    rawStamps,
    rawDegrees,
    releasedCharacterServers,
  ] = await Promise.all([
    getBuildBackgrounds(locale),
    getBuildCards(locale),
    getBuildSupportCards(locale),
    getBuildCharacters(locale),
    getBuildStamps(locale),
    getBuildDegrees(locale),
    getBuildReleasedCharacterServers(locale, now),
  ]);

  const cards = filterReleasedFacetsByServer(rawCards, now);
  const supportCards = filterReleasedFacetsByServer(rawSupportCards, now);
  const stamps = filterReleasedFacetsByServer(rawStamps, now);
  const degrees = filterPublicDegreesByServer(rawDegrees, now);
  const releasedCharacters = await filterReleasedCharacterFacets(
    characterData.characters,
    releasedCharacterServers,
  );

  const bandServers = new Map<number, Set<GameServer>>();
  for (const character of releasedCharacters) {
    const set = bandServers.get(character.bandId) ?? new Set<GameServer>();
    for (const server of character.servers) {
      set.add(server);
    }
    bandServers.set(character.bandId, set);
  }

  const releasedBands = characterData.bands
    .flatMap((band) => {
      const safe = restrictFacetServers(band, [...(bandServers.get(band.id) ?? [])]);
      return safe ? [safe] : [];
    })
    .sort((a, b) => a.id - b.id);

  const backgroundItems: ProfileServerAssetItem[] = [];
  for (const bg of backgrounds) {
    if (!bg.imageUrl) continue;
    backgroundItems.push({
      key: `background:${bg.id}`,
      assetKind: "background",
      assetId: bg.id,
      name: bg.name,
      assetPath: extractLogicalAssetPath(bg.imageUrl),
      imageUrl: bg.imageUrl,
      thumbnailUrl: bg.thumbnailUrl || bg.imageUrl,
      defaultAspectRatio: getDefaultAspectRatioForAssetKind("background"),
      preserveAspectRatio: true,
      searchText: bg.searchText,
      servers: [...bg.servers],
    });
  }

  const bandLogoItems: ProfileServerAssetItem[] = [];
  for (const band of releasedBands) {
    const roomUrl = getBandRoomBackgroundUrl(band.id);
    const stageUrl = getBandStageBackgroundUrl(band.id);
    const studioUrl = getBandStudioBackgroundUrl(band.id);

    backgroundItems.push(
      {
        key: `band-bg:${band.id}:room`,
        assetKind: "background",
        assetId: band.id,
        name: `${band.name} Room`,
        assetPath: `Band/${band.id}/band_room_background.png`,
        imageUrl: roomUrl,
        thumbnailUrl: roomUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("background"),
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} room background ${band.id}`.toLocaleLowerCase(),
        variant: "band-room",
        servers: [...band.servers],
      },
      {
        key: `band-bg:${band.id}:stage`,
        assetKind: "background",
        assetId: band.id,
        name: `${band.name} Stage`,
        assetPath: `Band/${band.id}/band_stage_background.png`,
        imageUrl: stageUrl,
        thumbnailUrl: stageUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("background"),
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} stage background ${band.id}`.toLocaleLowerCase(),
        variant: "band-stage",
        servers: [...band.servers],
      },
      {
        key: `band-bg:${band.id}:studio`,
        assetKind: "background",
        assetId: band.id,
        name: `${band.name} Studio`,
        assetPath: `Band/${band.id}/band_studio_background.png`,
        imageUrl: studioUrl,
        thumbnailUrl: studioUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("background"),
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} studio background ${band.id}`.toLocaleLowerCase(),
        variant: "band-studio",
        servers: [...band.servers],
      },
    );

    const logoUrl = getBandLogoUrl(band.id, locale);
    const logoWhiteUrl = getBandLogoWhiteUrl(band.id, locale);
    const smallIconUrl = getBandSmallIconUrl(band.id);
    const smallIconWhiteUrl = getBandSmallIconWhiteUrl(band.id);

    bandLogoItems.push(
      {
        key: `band-logo:${band.id}:logo`,
        assetKind: "band-logo",
        assetId: band.id,
        name: `${band.name} Logo`,
        assetPath: `Band/${band.id}/band_logo.png`,
        imageUrl: logoUrl,
        thumbnailUrl: logoUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("band-logo"),
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} logo ${band.id}`.toLocaleLowerCase(),
        servers: [...band.servers],
      },
      {
        key: `band-logo:${band.id}:logo-white`,
        assetKind: "band-logo",
        assetId: band.id,
        name: `${band.name} Logo (White)`,
        assetPath: `Band/${band.id}/band_logo_white.png`,
        imageUrl: logoWhiteUrl,
        thumbnailUrl: logoWhiteUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("band-logo"),
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} logo white ${band.id}`.toLocaleLowerCase(),
        variant: "white",
        servers: [...band.servers],
      },
      {
        key: `band-logo:${band.id}:small`,
        assetKind: "band-logo",
        assetId: band.id,
        name: `${band.name} Icon`,
        assetPath: `Band/${band.id}/band_small_Icon.png`,
        imageUrl: smallIconUrl,
        thumbnailUrl: smallIconUrl,
        defaultAspectRatio: 1,
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} icon small ${band.id}`.toLocaleLowerCase(),
        servers: [...band.servers],
      },
      {
        key: `band-logo:${band.id}:small-white`,
        assetKind: "band-logo",
        assetId: band.id,
        name: `${band.name} Icon (White)`,
        assetPath: `Band/${band.id}/band_small_icon_white.png`,
        imageUrl: smallIconWhiteUrl,
        thumbnailUrl: smallIconWhiteUrl,
        defaultAspectRatio: 1,
        preserveAspectRatio: true,
        bandIds: [band.id],
        searchText: `${band.name} icon small white ${band.id}`.toLocaleLowerCase(),
        variant: "white",
        servers: [...band.servers],
      },
    );
  }

  const memberCharacterItems: ProfileServerAssetItem[] = [];
  const memberCardItems: ProfileServerAssetItem[] = [];
  for (const card of cards) {
    const label = card.title ? `${card.characterName} - ${card.title}` : card.characterName;
    const thumbUrl = getCardThumbnailUrl(card.assetId);
    const characterIds = card.characterId > 0 ? [card.characterId] : undefined;
    const bandIds = card.bandId > 0 ? [card.bandId] : undefined;

    memberCharacterItems.push({
      key: `member-card-character:${card.assetId}`,
      assetKind: "member-card-character",
      assetId: card.assetId,
      name: label,
      assetPath: `MemberCard/${card.assetId}/member_character_atlas.png`,
      imageUrl: getCardCharacterUrl(card.assetId),
      thumbnailUrl: thumbUrl,
      defaultAspectRatio: getDefaultAspectRatioForAssetKind("member-card-character"),
      preserveAspectRatio: true,
      ...(characterIds ? { characterIds } : {}),
      ...(bandIds ? { bandIds } : {}),
      searchText: card.searchText,
      servers: [...card.servers],
    });

    memberCardItems.push({
      key: `member-card-full:${card.assetId}`,
      assetKind: "member-card-full",
      assetId: card.assetId,
      name: label,
      assetPath: `MemberCard/${card.assetId}/member_full_atlas.png`,
      imageUrl: getCardFullUrl(card.assetId),
      thumbnailUrl: thumbUrl,
      defaultAspectRatio: getDefaultAspectRatioForAssetKind("member-card-full"),
      preserveAspectRatio: true,
      ...(characterIds ? { characterIds } : {}),
      ...(bandIds ? { bandIds } : {}),
      searchText: card.searchText,
      servers: [...card.servers],
    });

    if (card.rarity >= 3) {
      const bgUrl = getCardBackgroundUrl(card.assetId);
      memberCardItems.push({
        key: `member-card-background:${card.assetId}`,
        assetKind: "member-card-background",
        assetId: card.assetId,
        name: `${label} (BG)`,
        assetPath: `MemberCard/${card.assetId}/member_background_atlas.png`,
        imageUrl: bgUrl,
        thumbnailUrl: bgUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("member-card-background"),
        preserveAspectRatio: true,
        ...(characterIds ? { characterIds } : {}),
        ...(bandIds ? { bandIds } : {}),
        searchText: `${card.searchText} background`,
        servers: [...card.servers],
      });
    }
  }

  const supportCardItems: ProfileServerAssetItem[] = supportCards.map((card) => {
    const label = card.title && card.title !== card.name ? `${card.name} - ${card.title}` : card.name;
    return {
      key: `support-card:${card.assetId}`,
      assetKind: "support-card",
      assetId: card.assetId,
      name: label,
      assetPath: `SupportCard/${card.assetId}/snap_full.png`,
      imageUrl: getSupportCardFullUrl(card.assetId),
      thumbnailUrl: getSupportCardThumbnailUrl(card.assetId),
      defaultAspectRatio: getDefaultAspectRatioForAssetKind("support-card"),
      preserveAspectRatio: true,
      ...(card.characterIds.length > 0 ? { characterIds: [...card.characterIds] } : {}),
      ...(card.bandId > 0 ? { bandIds: [card.bandId] } : {}),
      searchText: card.searchText,
      servers: [...card.servers],
    };
  });

  const characterSpriteItems: ProfileServerAssetItem[] = releasedCharacters.map((character) => ({
    key: `character-sprite:${character.id}`,
    assetKind: "character-sprite",
    assetId: character.id,
    name: character.name,
    assetPath: `Character/Image/${character.id}/character_sprite.png`,
    imageUrl: getCharacterSpriteUrl(character.id),
    thumbnailUrl: getCharacterThumbnailUrl(character.id),
    defaultAspectRatio: getDefaultAspectRatioForAssetKind("character-sprite"),
    preserveAspectRatio: true,
    characterIds: [character.id],
    ...(character.bandId > 0 ? { bandIds: [character.bandId] } : {}),
    searchText: character.searchText,
    servers: [...character.servers],
  }));

  const stampItems: ProfileServerAssetItem[] = stamps.flatMap((stamp) => {
    if (!stamp.imageUrl) return [];
    return [
      {
        key: `stamp:${stamp.id}`,
        assetKind: "stamp",
        assetId: stamp.id,
        name: stamp.name,
        assetPath: extractLogicalAssetPath(stamp.imageUrl),
        imageUrl: stamp.imageUrl,
        thumbnailUrl: stamp.imageUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("stamp"),
        preserveAspectRatio: true,
        ...(stamp.characterIds.length > 0 ? { characterIds: [...stamp.characterIds] } : {}),
        ...(stamp.bandIds.length > 0 ? { bandIds: [...stamp.bandIds] } : {}),
        searchText: stamp.searchText,
        servers: [...stamp.servers],
      },
    ];
  });

  const degreeItems: ProfileServerAssetItem[] = degrees.flatMap((degree) => {
    if (!degree.imageUrl) return [];
    return [
      {
        key: `degree:${degree.id}`,
        assetKind: "degree",
        assetId: degree.id,
        name: degree.name,
        assetPath: extractLogicalAssetPath(degree.imageUrl),
        imageUrl: degree.imageUrl,
        thumbnailUrl: degree.imageUrl,
        defaultAspectRatio: getDefaultAspectRatioForAssetKind("degree"),
        preserveAspectRatio: true,
        ...(degree.characterIds.length > 0 ? { characterIds: [...degree.characterIds] } : {}),
        ...(degree.bandIds.length > 0 ? { bandIds: [...degree.bandIds] } : {}),
        searchText: degree.searchText,
        servers: [...degree.servers],
      },
    ];
  });

  const categories: Record<ProfileAssetCategoryId, ProfileServerAssetItem[]> = {
    backgrounds: dedupeServerItems(backgroundItems),
    "member-characters": dedupeServerItems(memberCharacterItems),
    "member-cards": dedupeServerItems(memberCardItems),
    "support-cards": dedupeServerItems(supportCardItems),
    "character-sprites": dedupeServerItems(characterSpriteItems),
    stamps: dedupeServerItems(stampItems),
    degrees: dedupeServerItems(degreeItems),
    "band-logos": dedupeServerItems(bandLogoItems),
  };

  const characters: ProfileCharacterFilterOption[] = releasedCharacters.map((character) => ({
    id: character.id,
    name: character.name,
    bandId: character.bandId,
    color: character.mainColor,
    servers: [...character.servers],
  }));

  const bands: ProfileBandFilterOption[] = releasedBands.map((band) => ({
    id: band.id,
    name: band.name,
    color: band.color,
    servers: [...band.servers],
  }));

  return {
    categories,
    characters,
    bands,
  };
}
