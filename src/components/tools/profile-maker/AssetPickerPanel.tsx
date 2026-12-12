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
  onSelectAsset: (asset: ProfileAssetItem) => void;
  strings: ProfileMakerStrings;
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
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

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
      className="outlined-card flex h-full min-h-0 flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-divider px-3 py-2">
        <h2 className="text-label font-medium text-ink">{strings.assetsHeading}</h2>
        <span className="text-xs text-muted">{filteredItems.length}</span>
      </div>

      <div
        role="tablist"
        aria-label={strings.assetsHeading}
        className="tabs shrink-0 border-b border-divider"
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
              className="tab min-h-[40px] px-3 text-xs"
            >
              {strings.categories[category]}
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-b border-divider p-3">
        <div className="relative flex items-center">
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
            className="text-field pl-6 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={characterId ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              setCharacterId(raw ? Number(raw) : null);
            }}
            aria-label={strings.allCharacters}
            className="select-field w-full text-xs"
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
            className="select-field w-full text-xs"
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

      <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        {visibleItems.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            {strings.noAssetsFound}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-3">
              {visibleItems.map((asset) => (
                <button
                  key={asset.key}
                  type="button"
                  title={asset.name}
                  onClick={() => onSelectAsset(asset)}
                  style={{ contentVisibility: "auto", containIntrinsicSize: "120px" }}
                  className="interactive group flex flex-col overflow-hidden rounded-[2px] border border-divider bg-subtle p-1 text-left focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <div className="transparency-grid relative aspect-square w-full overflow-hidden rounded-[2px]">
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.name}
                      crossOrigin="anonymous"
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <span className="mt-1 line-clamp-1 text-[11px] leading-4 text-ink">
                    {asset.name}
                  </span>
                </button>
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
