import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import AssetGallery, {
  buildAssetDownloadItems,
  nextPlayablePartIndex,
  type GalleryAsset,
} from "../src/components/shared/AssetGallery";
import { buildCardGalleryAssets } from "../src/components/cards/CardDetail";
import { canPlayCardAnimation, CARD_ANIMATION_TYPE } from "../src/lib/cards/assets";
import { serverAssetUrl } from "../src/lib/assets/release";
import { assetConfig } from "../src/config/assets";
import { t } from "../src/i18n";

const api = assetConfig.api;
const CORE_LOCALES = ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"] as const;

describe("card detail gallery assets", () => {
  test("only SSR cards include the two-part gacha show-up animation", () => {
    const ssr = buildCardGalleryAssets({ id: 51, assetId: 51, rarity: 4 }, "en-US", (url) => serverAssetUrl(url, "jp"));
    expect(ssr.map((item) => item.id)).toEqual(["full", "animation", "character", "background", "thumbnail", "sprite"]);
    const animation = ssr.find((item) => item.id === "animation")!;
    expect(animation.shape).toBe("square");
    expect(animation.downloadName).toBe("card-51-animation.mp4");
    expect(animation.video).toEqual({
      parts: [
        `${api}/jp/ja/MemberCard/51/movie/anime_part1/anime_part1.mp4`,
        `${api}/jp/ja/MemberCard/51/movie/anime_part2/anime_part2.mp4`,
      ],
      poster: `${api}/jp/ja/MemberCard/51/member_full/member_full.webp`,
    });

    expect(buildCardGalleryAssets({ id: 1, assetId: 1, rarity: 2 }, "en-US", (url) => url).map((item) => item.id))
      .toEqual(["full", "character", "thumbnail", "sprite"]);
    expect(buildCardGalleryAssets({ id: 2, assetId: 2, rarity: 3 }, "en-US", (url) => url).map((item) => item.id))
      .toEqual(["full", "character", "background", "thumbnail", "sprite"]);
    expect(buildCardGalleryAssets({ id: 90, assetId: 90, rarity: 20 }, "en-US", (url) => url).map((item) => item.id))
      .toEqual(["full", "character", "background", "thumbnail", "sprite"]);
  });

  test("the card page can omit the animation when the browser cannot play its codec", () => {
    expect(buildCardGalleryAssets({ id: 51, assetId: 51, rarity: 4 }, "en-US", (url) => url, false).map((item) => item.id))
      .toEqual(["full", "character", "background", "thumbnail", "sprite"]);
  });

  test("canPlayCardAnimation probes VP9 in MP4 and assumes support without a DOM", () => {
    expect(canPlayCardAnimation()).toBe(true);
    const original = Object.getOwnPropertyDescriptor(globalThis, "document");
    const probes: string[] = [];
    const stubDocument = (answer: string) => Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: (tag: string) => ({
          canPlayType: (type: string) => {
            probes.push(`${tag} ${type}`);
            return answer;
          },
        }),
      },
    });
    try {
      stubDocument("");
      expect(canPlayCardAnimation()).toBe(false);
      stubDocument("probably");
      expect(canPlayCardAnimation()).toBe(true);
      expect(probes).toEqual([`video ${CARD_ANIMATION_TYPE}`, `video ${CARD_ANIMATION_TYPE}`]);
    } finally {
      if (original) Object.defineProperty(globalThis, "document", original);
      else delete (globalThis as { document?: unknown }).document;
    }
  });

  test("AssetGallery defaults to static artwork and loads video on demand", () => {
    const assets = buildCardGalleryAssets({ id: 51, assetId: 51, rarity: 4 }, "zh-CN", (url) => url);
    const html = renderToStaticMarkup(<AssetGallery locale="zh-CN" assets={assets} />);
    expect(html).toContain(t("zh-CN", "cards.assets.animation"));
    expect(html).toContain("member_full.webp");
    expect(html).not.toContain("<video");
    expect(html).not.toContain("anime_part1.mp4");
  });

  test("AssetGallery renders multi-part video players with preloaded inactive parts and open-original action", () => {
    const videoAsset: GalleryAsset = {
      id: "animation",
      label: t("en-US", "cards.assets.animation"),
      description: t("en-US", "cards.assets.animationDescription"),
      url: `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`,
      video: {
        parts: [
          `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`,
          `${api}/zh-Hans/MemberCard/51/movie/anime_part2/anime_part2.mp4`,
        ],
        poster: `${api}/zh-Hans/MemberCard/51/member_full/member_full.webp`,
      },
      shape: "square",
      downloadName: "card-51-animation.mp4",
    };

    const html = renderToStaticMarkup(<AssetGallery locale="en-US" assets={[videoAsset]} />);
    expect(html).toContain("anime_part1.mp4");
    expect(html).toContain("anime_part2.mp4");
    expect(html).toContain('poster="https://');
    expect(html).toContain('opacity-0');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('z-[2]');
    expect(html).not.toContain('class="hidden"');

    for (const locale of CORE_LOCALES) {
      expect(t(locale, "cards.assets.videoUnavailable")).toBeTruthy();
      expect(t(locale, "cards.assets.videoPart", { index: 1 })).toBeTruthy();
    }
  });
});

describe("gallery video helpers", () => {
  test("builds single and multi-part download file names", () => {
    expect(buildAssetDownloadItems({
      id: "animation",
      url: `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`,
      video: {
        parts: [
          `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`,
          `${api}/zh-Hans/MemberCard/51/movie/anime_part2/anime_part2.mp4`,
        ],
      },
      downloadName: "card-51-animation.mp4",
    })).toEqual([
      { url: `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`, fileName: "card-51-animation-part-1.mp4" },
      { url: `${api}/zh-Hans/MemberCard/51/movie/anime_part2/anime_part2.mp4`, fileName: "card-51-animation-part-2.mp4" },
    ]);

    expect(buildAssetDownloadItems({
      id: "animation",
      url: `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`,
      video: { parts: [`${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`] },
      downloadName: "card-51-animation.mp4",
    })).toEqual([
      { url: `${api}/zh-Hans/MemberCard/51/movie/anime_part1/anime_part1.mp4`, fileName: "card-51-animation.mp4" },
    ]);

    expect(buildAssetDownloadItems({
      id: "full",
      url: `${api}/zh-Hans/MemberCard/51/member_full/member_full.webp`,
    })).toEqual([
      { url: `${api}/zh-Hans/MemberCard/51/member_full/member_full.webp`, fileName: "member_full.webp" },
    ]);
  });

  test("skips failed parts and returns null when every part failed", () => {
    expect(nextPlayablePartIndex(0, 2, new Set())).toBe(1);
    expect(nextPlayablePartIndex(1, 2, new Set())).toBe(0);
    expect(nextPlayablePartIndex(0, 2, new Set([1]))).toBe(0);
    expect(nextPlayablePartIndex(0, 2, new Set([0, 1]))).toBeNull();
    expect(nextPlayablePartIndex(0, 0, new Set())).toBeNull();
  });
});
