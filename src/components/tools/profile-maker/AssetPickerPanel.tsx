"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/shared/icons";
import { filterProfileAssets } from "@/lib/profile-maker/catalog-client";
import type {
  ProfileAssetCatalog,
  ProfileAssetCategoryId,
  ProfileAssetItem,
  ProfileBandFilterOption,
  ProfileCharacterFilterOption,
} from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";

const ASSET_CATEGORIES: readonly ProfileAssetCategoryId[] = [
  "backgrounds",
  "member-characters",
  "member-cards",
  "support-cards",
  "character-sprites",
  "stamps",
  "degrees",
  "band-logos",
];

const INITIAL_PAGE_SIZE = 60;

export interface AssetPickerPanelProps {
  catalog: ProfileAssetCatalog;
  characters: ProfileCharacterFilterOption[];
  bands: ProfileBandFilterOption[];
  onSelectAsset: (
    asset: ProfileAssetItem,
    naturalSize?: { width: number; height: number },
  ) => void;
  strings: ProfileMakerStrings;
}

const WHITE_CHECKER_STYLE = {
  backgroundColor: "#394150",
  backgroundImage:
    "conic-gradient(#475163 25%, transparent 0 50%, #475163 0 75%, transparent 0)",
  backgroundSize: "16px 16px",
} as const;

function AssetTile({
  asset,
  onSelectAsset,
}: {
  asset: ProfileAssetItem;
  onSelectAsset: AssetPickerPanelProps["onSelectAsset"];
}) {
  const [fallbackStep, setFallbackStep] = useState<0 | 1 | 2>(0);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setFallbackStep(0);
  }, [asset.key, asset.thumbnailUrl, asset.imageUrl]);

  const primarySrc = asset.thumbnailUrl || asset.imageUrl;
  const hasSeparateFullImage =
    Boolean(asset.imageUrl) && asset.imageUrl !== primarySrc;
  const imgSrc =
    fallbackStep === 0
      ? primarySrc
      : fallbackStep === 1 && hasSeparateFullImage
        ? asset.imageUrl
        : "";

  const isWhiteVariant = asset.variant === "white";
  const sameAsFullImage = imgSrc === asset.imageUrl;

  const handleClick = () => {
    const img = imgRef.current;
    if (
      sameAsFullImage &&
      img &&
      img.complete &&
      img.naturalWidth > 0 &&
      img.naturalHeight > 0
    ) {
      onSelectAsset(asset, {
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
      return;
    }
    onSelectAsset(asset);
  };

  return (
    <button
      type="button"
      title={asset.name}
      onClick={handleClick}
      style={{ contentVisibility: "auto", containIntrinsicSize: "120px" }}
      className="interactive group flex flex-col overflow-hidden rounded-[2px] border border-divider bg-subtle p-1 text-left focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div
        className={`${
          isWhiteVariant ? "" : "transparency-grid"
        } relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-[2px]`}
        style={isWhiteVariant ? WHITE_CHECKER_STYLE : undefined}
      >
        {imgSrc ? (
          <img
            ref={imgRef}
            src={imgSrc}
            alt={asset.name}
            crossOrigin="anonymous"
            loading="lazy"
            decoding="async"
            onError={() => {
              setFallbackStep((prev) =>
                prev === 0 && hasSeparateFullImage ? 1 : 2,
              );
            }}
            className="h-full w-full object-contain"
          />
        ) : (
          <svg
            className="h-6 w-6 text-muted/60"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
          </svg>
        )}
      </div>
      <span className="mt-1 line-clamp-1 text-[11px] leading-4 text-ink">
        {asset.name}
      </span>
    </button>
  );
}

export default memo(function AssetPickerPanel({
  catalog,
  characters,
  bands,
  onSelectAsset,
  strings,
}: AssetPickerPanelProps) {
  const [activeCategory, setActiveCategory] =
    useState<ProfileAssetCategoryId>("backgrounds");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [characterId, setCharacterId] = useState<number | null>(null);
  const [bandId, setBandId] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const activeFilterCount =
    (characterId !== null ? 1 : 0) + (bandId !== null ? 1 : 0);
  const showSelectFilters = filtersOpen || activeFilterCount > 0;

  useEffect(() => {
    setVisibleCount(INITIAL_PAGE_SIZE);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [activeCategory, deferredQuery, characterId, bandId]);

  const categoryItems = catalog.categories[activeCategory] ?? [];

  const filteredItems = useMemo(
    () =>
      filterProfileAssets(categoryItems, deferredQuery, {
        characterId,
        bandId,
      }),
    [categoryItems, deferredQuery, characterId, bandId],
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );

  const hasMore = visibleCount < filteredItems.length;

  useEffect(() => {
    if (!hasMore) return;
    const root = scrollContainerRef.current;
    const target = loadMoreSentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => prev + INITIAL_PAGE_SIZE);
        }
      },
      { root, rootMargin: "240px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, visibleItems.length]);

  return (
    <section
      aria-label={strings.assetsHeading}
      className="outlined-card pm-asset-picker flex h-full min-h-0 flex-col overflow-hidden"
    >
      <div className="hidden items-center justify-between border-b border-divider px-3 py-2 lg:flex">
        <h2 className="text-label font-medium text-ink">{strings.assetsHeading}</h2>
        <span className="text-xs text-muted">{filteredItems.length}</span>
      </div>

      <div
        role="tablist"
        aria-label={strings.assetsHeading}
        className="pm-category-tabs grid shrink-0 grid-cols-4 gap-1 border-b border-divider bg-subtle/40 p-1 lg:p-1.5"
      >
        {ASSET_CATEGORIES.map((category) => {
          const isSelected = activeCategory === category;
          return (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveCategory(category)}
              className={`min-h-[34px] truncate rounded-[2px] border px-1 py-0.5 text-center text-[11px] font-medium transition-colors lg:min-h-[32px] lg:px-1.5 lg:py-1 lg:text-xs ${
                isSelected
                  ? "border-primary bg-primary text-on-primary"
                  : "border-divider bg-paper text-muted hover:border-control hover:text-ink"
              }`}
              title={strings.categories[category]}
            >
              {strings.categories[category]}
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 border-b border-divider p-2 lg:gap-2 lg:p-3">
        <div className="flex items-center gap-1.5">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Icon
              name="search"
              className="pointer-events-none absolute left-0 h-4 w-4 text-muted"
              strokeWidth={1.75}
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={strings.searchPlaceholder}
              aria-label={strings.searchPlaceholder}
              className="text-field h-8 pl-6 text-base sm:h-9 sm:text-sm"
            />
          </div>

          <button
            type="button"
            aria-expanded={showSelectFilters}
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={`button button-outline button-small shrink-0 gap-1 px-2 text-xs lg:hidden ${
              activeFilterCount > 0
                ? "border-primary/50 bg-primary-light text-primary-text"
                : ""
            }`}
          >
            <Icon name="tune" className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{strings.filtersToggle}</span>
            {activeFilterCount > 0 && <span>{`(${activeFilterCount})`}</span>}
          </button>

          <span className="shrink-0 px-0.5 text-[11px] text-muted lg:hidden">
            {filteredItems.length}
          </span>
        </div>

        <div
          className={`${
            showSelectFilters ? "grid" : "hidden"
          } grid-cols-2 gap-2 lg:grid`}
        >
          <select
            value={characterId ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              setCharacterId(raw ? Number(raw) : null);
            }}
            aria-label={strings.allCharacters}
            className="select-field h-8 w-full text-base sm:h-9 sm:text-xs"
          >
            <option value="">{strings.allCharacters}</option>
            {characters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>

          <select
            value={bandId ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              setBandId(raw ? Number(raw) : null);
            }}
            aria-label={strings.allBands}
            className="select-field h-8 w-full text-base sm:h-9 sm:text-xs"
          >
            <option value="">{strings.allBands}</option>
            {bands.map((band) => (
              <option key={band.id} value={band.id}>
                {band.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="pm-asset-picker-scroll min-h-0 flex-1 overflow-y-auto p-2 lg:p-3"
      >
        {visibleItems.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            {strings.noAssetsFound}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2 md:grid-cols-5 min-[560px]:max-lg:landscape:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
              {visibleItems.map((asset) => (
                <AssetTile
                  key={asset.key}
                  asset={asset}
                  onSelectAsset={onSelectAsset}
                />
              ))}
            </div>

            {hasMore && (
              <div ref={loadMoreSentinelRef} className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + INITIAL_PAGE_SIZE)}
                  className="button button-outline button-small"
                >
                  {strings.loadMoreAssets}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
});
