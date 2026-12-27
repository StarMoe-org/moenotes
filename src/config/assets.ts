import deckRuntime from "../../public/deck/search-897d5afa6daf/runtime.json";
import { assetPoolRoot, assetRelease } from "./asset-release";
import { buildEnvOrigin } from "./build-env";
import { gameUiSources } from "./game-ui";
import type { AppLocale } from "./locales";
import type { GameServer } from "./servers";

const release = assetRelease(process.env.PUBLIC_ASSET_RELEASE_ROOT, process.env.PUBLIC_GAME_UI_LIBRARY_TW, process.env.PUBLIC_GAME_UI_LIBRARY_JP);
const poolRoot = assetPoolRoot(process.env.PUBLIC_ASSET_POOL_CDN);

function site(path: string, legacy: string): string {
  return release ? release.root + path : legacy.replace(/\/+$/, "");
}

const assetApi = site("", process.env.PUBLIC_ASSET_API || "https://assets.bdon.moe");
const recognitionSite = site("", process.env.PUBLIC_RECOGNITION_SITE || "https://storage.bdon.moe/moenotes");
const nativeUi = release?.gameUi ?? gameUiSources({
  tw: process.env.PUBLIC_GAME_UI_LIBRARY_TW,
  jp: process.env.PUBLIC_GAME_UI_LIBRARY_JP,
  kr: process.env.PUBLIC_GAME_UI_LIBRARY_KR,
  en: process.env.PUBLIC_GAME_UI_LIBRARY_EN,
}, {
  tw: "https://storage.bdon.moe/moenotes/game-ui/tw/0c7f77573ffb33957aa168cfd8816bf2d4a40ec67b87a26f188757a76e5132c2/manifest.json",
  jp: "https://storage.bdon.moe/moenotes/game-ui/jp/07ae20b788d94a6db8111f10614db08072f5edc0ac9630087aefa6e51a2e29b6/manifest.json",
});

export const deckEngine = deckRuntime;
const engineRoot = `/deck/${deckEngine.model.version}`;
export const assetConfig = {
  releaseRoot: release?.root,
  poolCdn: poolRoot ? `${poolRoot}/` : "",
  storyPoolCdn: poolRoot ? `${poolRoot}/story-pool/` : "",
  musicPoolCdn: poolRoot ? `${poolRoot}/music/` : "",
  api: assetApi,
  localePaths: !!release || process.env.PUBLIC_ASSET_LOCALE_PATHS === "true",
  // An old cluster origin would discard the immutable siteRoot prefix.
  internal: release ? undefined : buildEnvOrigin("MOENOTES_ASSET_INTERNAL"),
  chartSite: site("/chart-site", process.env.PUBLIC_CHART_SITE || "https://assets.bdon.moe/chart-site"),
  storySite: site("", process.env.PUBLIC_STORY_SITE || "https://storage.bdon.moe/moenotes"),
  storySiteJp: site("/jp", process.env.PUBLIC_STORY_SITE_JP || "https://storage.bdon.moe/moenotes/jp"),
  musicDataSite: site("/music/zh-cn", process.env.PUBLIC_MUSIC_DATA_SITE || "https://storage.bdon.moe/moenotes/music-data"),
  musicDataSiteJp: site("/music/ja-jp", process.env.PUBLIC_MUSIC_DATA_SITE_JP || "https://storage.bdon.moe/moenotes/jp/music-data"),
  musicPlayerSite: site("", process.env.PUBLIC_MUSIC_PLAYER_SITE || process.env.PUBLIC_STORY_SITE || "https://storage.bdon.moe/moenotes"),
  // The verified solver ships with the site. Regional snapshots update separately.
  deck: {
    workerUrl: "/deck/deck-worker.js",
    localEngineRoot: "/deck/ournotes",
    engineRoot,
    masterOverlayUrl: "/api/v1/meta/deck-master",
    chartsOverlayUrl: "/api/v1/meta/deck-charts",
    recommendEngine: !release && process.env.NODE_ENV === "development" && process.env.PUBLIC_DECK_RECOMMEND_ENGINE !== undefined
      ? (String(process.env.PUBLIC_DECK_RECOMMEND_ENGINE) || null)
      : `${engineRoot}/runtime.json`,
  },
  /** Published prefab sources; TW/KR/EN reuse the international client UI. */
  gameUiLibraries: nativeUi.libraries,
  gameUiLibraryRegions: nativeUi.regions,
  /** The recognition Worker ships with the site; the bundle and its pointer come from the release. */
  recognition: {
    site: recognitionSite,
    pointerUrl: `${recognitionSite}/recognition/current.json`,
    workerUrl: "/recognition/recognition-worker.js",
  },
  slidePuzzle: {
    // Primary static release location (`moenotes-assets` publishes slidepuzzle/dist there). Keep a single source
    // when releaseRoot is set so a missing build never falls back into a second origin's 404 chain.
    site: site("/slidepuzzle/dist", process.env.PUBLIC_SLIDE_PUZZLE_SITE || "https://storage.bdon.moe/moenotes/slidepuzzle/dist"),
    localSite: release ? "" : "/slidepuzzle",
    fallbackSite: release ? "" : "https://raw.githubusercontent.com/luoxiadesu/moenotes_slidepuzzle/master/dist",
  },
  /**
   * Live2D Cubism Core for Web, which the Live2D viewer loads before a model (ournotes-player does not bundle it; Live2D's
   * own license applies). Override with `PUBLIC_CUBISM_CORE` to serve a copy; see docs/live2d-viewer.md.
   */
  cubismCore: process.env.PUBLIC_CUBISM_CORE || "https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js",
  /**
   * Files of the story player which ournotes-player does not bundle either (each under its maker's license).
   * The CRI Core of Live2D's MotionSync plugin (`live2dcubismmotionsynccore.min.js` 5.0.4, the voices' lip sync on
   * models with a MotionSync controller) is Redistributable Code of the Live2D Proprietary Software License Agreement,
   * served as is from the storage bucket; `PUBLIC_CUBISM_MOTIONSYNC_CORE` points it elsewhere. A Spine 4.2 spine-core
   * build defining the global `spine` (the characters of home spot talks) is optional; unset, stories play without it.
   * See docs/story-player.md.
   */
  motionSyncCore:
    process.env.PUBLIC_CUBISM_MOTIONSYNC_CORE
    || "https://storage.bdon.moe/moenotes/vendor/cubism-motionsync-core-5.0.4/live2dcubismmotionsynccore.min.js",
  /** The license the MotionSync Core comes under, linked from the story player's help dialog. */
  motionSyncLicense: "https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html",
  spineRuntime: process.env.PUBLIC_SPINE_RUNTIME || "",
  /** Files of this region omit the leading /{region} segment. */
  region: "tw",
} as const;

/** Whether `url` is a parseable absolute URL under the configured pool root. */
export function isPoolResource(url: string): boolean {
  if (!assetConfig.poolCdn) return false;
  try {
    return new URL(url).href.startsWith(new URL(assetConfig.poolCdn).href);
  } catch {
    return false;
  }
}

/** A manifest published under a release must not send the player back to an older bucket (or the shared pool). */
export function isReleaseResource(url: string): boolean {
  const root = assetConfig.releaseRoot;
  if (!root) return true;
  try {
    return new URL(url).href.startsWith(new URL(`${root}/`).href) || (Boolean(assetConfig.poolCdn) && isPoolResource(url));
  } catch {
    return false;
  }
}

/** The legacy chart data tool has one international site. Static releases have a dataset per native locale. */
export function musicDataSiteFor(server: GameServer, locale?: AppLocale): string {
  if (!assetConfig.releaseRoot) return assetConfig.musicDataSite;
  const language = { tw: locale === "zh-TW" ? "zh-tw" : "zh-cn", jp: "ja-jp", en: "en-us", kr: "ko-kr" }[server];
  return `${assetConfig.releaseRoot}/music/${language}`;
}
