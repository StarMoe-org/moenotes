"use client";

import { useCallback, useMemo } from "react";
import { DEFAULT_LOCALE, type AppLocale } from "@/config/locales";
import { assetConfig } from "@/config/assets";
import type { GameServer } from "@/config/servers";
import { serverAssetUrl } from "@/lib/assets/release";
import { getImageAssetUrl } from "@/lib/assets/url";
import {
  getBandLogoUrl,
  getBandLogoWhiteUrl,
  getCardBackgroundUrl,
  getCardCharacterUrl,
  getCardFullUrl,
  getCharacterSpriteUrl,
} from "@/lib/cards/assets";
import { useContentServer } from "@/lib/servers/use-content-server";
import { getSupportCardFullUrl } from "@/lib/support-cards/assets";
import type {
  ProfileAssetCatalog,
  ProfileAssetCategoryId,
  ProfileAssetItem,
  ProfileAssetKind,
  ProfileBandFilterOption,
  ProfileCharacterFilterOption,
  ProfileImageSourceRef,
  ProfileServerCatalog,
} from "@/types/profile-maker";

const PROFILE_ASSET_CATEGORY_IDS: readonly ProfileAssetCategoryId[] = [
  "backgrounds",
  "member-characters",
  "member-cards",
  "support-cards",
  "character-sprites",
  "stamps",
  "degrees",
  "band-logos",
];

const STATIC_ASSETS_PATH_RE = /^\/assets\//;
const HTTP_URL_RE = /^https?:\/\//i;
const SAFE_LOCAL_IMAGE_URL_RE = /^(?:blob:|data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif);)/i;

function isAllowedAssetHttpUrl(url: string): boolean {
  const apiRoot = `${assetConfig.api}/`;
  return HTTP_URL_RE.test(url) && url.startsWith(apiRoot);
}

function preferredCategoriesForKind(kind: ProfileAssetKind): readonly ProfileAssetCategoryId[] {
  switch (kind) {
    case "background":
      return ["backgrounds"];
    case "member-card-character":
      return ["member-characters"];
    case "member-card-full":
    case "member-card-background":
      return ["member-cards"];
    case "support-card":
      return ["support-cards"];
    case "character-sprite":
      return ["character-sprites"];
    case "stamp":
      return ["stamps"];
    case "degree":
      return ["degrees"];
    case "band-logo":
      return ["band-logos"];
    default:
      return [];
  }
}

export function resolveCatalogForServer(
  catalog: ProfileServerCatalog,
  server: GameServer,
): ProfileAssetCatalog {
  const categories = {} as Record<ProfileAssetCategoryId, ProfileAssetItem[]>;

  for (const categoryId of PROFILE_ASSET_CATEGORY_IDS) {
    const items = catalog.categories[categoryId] ?? [];
    categories[categoryId] = items
      .filter((item) => item.servers.includes(server))
      .map(({ servers: _servers, ...item }) => ({
        ...item,
        imageUrl: item.imageUrl ? serverAssetUrl(item.imageUrl, server) : "",
        thumbnailUrl: item.thumbnailUrl ? serverAssetUrl(item.thumbnailUrl, server) : "",
      }));
  }

  return { categories };
}

const assetHaystackCache = new WeakMap<ProfileAssetItem, string>();

function getAssetHaystack(item: ProfileAssetItem): string {
  let cached = assetHaystackCache.get(item);
  if (cached === undefined) {
    cached = `${item.searchText} ${item.name} ${String(item.assetId)}`.toLocaleLowerCase();
    assetHaystackCache.set(item, cached);
  }
  return cached;
}

export function filterProfileAssets(
  items: readonly ProfileAssetItem[],
  query: string,
  options?: { characterId?: number | null; bandId?: number | null },
): ProfileAssetItem[] {
  const characterId = options?.characterId ?? null;
  const bandId = options?.bandId ?? null;
  const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);

  return items.filter((item) => {
    if (characterId !== null && (!item.characterIds || !item.characterIds.includes(characterId))) {
      return false;
    }
    if (bandId !== null && (!item.bandIds || !item.bandIds.includes(bandId))) {
      return false;
    }
    if (tokens.length === 0) return true;

    const haystack = getAssetHaystack(item);
    return tokens.every((token) => haystack.includes(token));
  });
}

function findCatalogMatch(
  source: ProfileImageSourceRef,
  catalog: ProfileAssetCatalog,
): ProfileAssetItem | null {
  const targetId = String(source.assetId);
  const targetVariant = source.variant ?? "";
  const targetPath = source.assetPath.trim();

  const preferred = preferredCategoriesForKind(source.assetKind);
  const searchOrder: ProfileAssetCategoryId[] = [
    ...preferred,
    ...PROFILE_ASSET_CATEGORY_IDS.filter((id) => !preferred.includes(id)),
  ];

  let fallbackMatch: ProfileAssetItem | null = null;
  for (const categoryId of searchOrder) {
    const items = catalog.categories[categoryId] ?? [];
    for (const item of items) {
      if (item.assetKind !== source.assetKind) continue;
      if (String(item.assetId) !== targetId) continue;
      if ((item.variant ?? "") !== targetVariant) continue;

      if (targetPath && item.assetPath === targetPath) {
        return item;
      }
      if (!fallbackMatch) {
        fallbackMatch = item;
      }
    }
  }

  return fallbackMatch;
}

function synthesizeFallbackUrl(source: ProfileImageSourceRef): string {
  const numericId = typeof source.assetId === "number" ? source.assetId : Number(source.assetId);
  if (!Number.isFinite(numericId) || numericId <= 0) return "";

  switch (source.assetKind) {
    case "member-card-full":
      return getCardFullUrl(numericId);
    case "member-card-character":
      return getCardCharacterUrl(numericId);
    case "member-card-background":
      return getCardBackgroundUrl(numericId);
    case "support-card":
      return getSupportCardFullUrl(numericId);
    case "character-sprite":
      return getCharacterSpriteUrl(numericId);
    case "band-logo":
      return source.variant === "white"
        ? getBandLogoWhiteUrl(numericId, DEFAULT_LOCALE)
        : getBandLogoUrl(numericId, DEFAULT_LOCALE);
    default:
      return "";
  }
}

export function resolveLayerImageUrl(
  source: ProfileImageSourceRef,
  server: GameServer,
  catalog?: ProfileAssetCatalog,
): string | null {
  const rawPath = source.assetPath.trim();

  if (source.assetKind === "custom-local") {
    if (!rawPath) return null;
    if (
      SAFE_LOCAL_IMAGE_URL_RE.test(rawPath) ||
      isAllowedAssetHttpUrl(rawPath) ||
      STATIC_ASSETS_PATH_RE.test(rawPath)
    ) {
      return rawPath;
    }
    return null;
  }

  if (SAFE_LOCAL_IMAGE_URL_RE.test(rawPath) || STATIC_ASSETS_PATH_RE.test(rawPath)) {
    return rawPath;
  }

  if (catalog) {
    const matched = findCatalogMatch(source, catalog);
    if (matched?.imageUrl) {
      return serverAssetUrl(matched.imageUrl, server);
    }
  }

  if (rawPath) {
    if (isAllowedAssetHttpUrl(rawPath)) {
      return serverAssetUrl(rawPath, server);
    }
    if (HTTP_URL_RE.test(rawPath)) {
      return null;
    }
    const resolved = getImageAssetUrl(rawPath, DEFAULT_LOCALE);
    return resolved ? serverAssetUrl(resolved, server) : null;
  }

  const synthesized = synthesizeFallbackUrl(source);
  return synthesized ? serverAssetUrl(synthesized, server) : null;
}

export function useProfileCatalog(
  catalog: ProfileServerCatalog,
  servers: readonly GameServer[],
  locale: AppLocale,
): {
  server: GameServer;
  resolvedCatalog: ProfileAssetCatalog;
  characters: ProfileCharacterFilterOption[];
  bands: ProfileBandFilterOption[];
  resolveSourceUrl: (source: ProfileImageSourceRef) => string | null;
} {
  const server = useContentServer(locale, servers);

  const resolvedCatalog = useMemo(
    () => resolveCatalogForServer(catalog, server),
    [catalog, server],
  );

  const characters = useMemo(
    () => catalog.characters.filter((character) => character.servers.includes(server)),
    [catalog.characters, server],
  );

  const bands = useMemo(
    () => catalog.bands.filter((band) => band.servers.includes(server)),
    [catalog.bands, server],
  );

  const resolveSourceUrl = useCallback(
    (source: ProfileImageSourceRef) => resolveLayerImageUrl(source, server, resolvedCatalog),
    [server, resolvedCatalog],
  );

  return {
    server,
    resolvedCatalog,
    characters,
    bands,
    resolveSourceUrl,
  };
}
