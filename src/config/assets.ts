import deckRuntime from "../../public/deck/search-8f4fa79412af/runtime.json";
import { buildEnvOrigin } from "./build-env";
import { gameUiSources } from "./game-ui";

const assetApi = (process.env.PUBLIC_ASSET_API || "https://assets.bdon.moe").replace(/\/+$/, "");
const recognitionSite = (process.env.PUBLIC_RECOGNITION_SITE || "https://storage.bdon.moe/moenotes").replace(/\/+$/, "");
const nativeUi = gameUiSources({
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
  /**
   * moenotes-assets service: published files by asset path (/{region}/{language}/{key}/{label}.{ext}, see
   * src/lib/assets/release.ts and docs/release-assets.md) and the bundle browser API.
   */
  api: assetApi,
  /** Opt in only after the asset origin has the five locale routes. */
  localePaths: process.env.PUBLIC_ASSET_LOCALE_PATHS === "true",
  /**
   * Build-time origin of the same service, e.g. its k3s Service address (`MOENOTES_ASSET_INTERNAL`). The build
   * and the deploy server fetch through it; pages still link to `api`. See docs/deployment.md.
   */
  internal: buildEnvOrigin("MOENOTES_ASSET_INTERNAL"),
  /**
   * ournotes-player chart site (charts/<musicId>_<difficulty>.json + assets/<sha256>.<ext>), published by
   * moenotes-assets at /chart-site/; see docs/chart-preview.md.
   */
  chartSite: (process.env.PUBLIC_CHART_SITE || "https://assets.bdon.moe/chart-site").replace(/\/+$/, ""),
  /**
   * The playable live (docs/live-play.md): `site` is the NotesSL web build, `assets` the game's asset files it reads,
   * laid out as on the game's CDN, which itself answers no other site.
   */
  livePlayer: {
    site: (process.env.PUBLIC_LIVE_PLAYER_SITE || "https://storage.bdon.moe/moenotes/live-player").replace(/\/+$/, ""),
    assets: (process.env.PUBLIC_LIVE_PLAYER_ASSETS || "https://storage.bdon.moe/moenotes/live-assets").replace(/\/+$/, ""),
  },
  /**
   * The story site (stories.json + stories/<advId>.json + models/ + assets/), built by the story-site workflow of
   * StarMoe-org/nnnotes into the storage bucket; see docs/story-player.md.
   */
  storySite: (process.env.PUBLIC_STORY_SITE || "https://storage.bdon.moe/moenotes").replace(/\/+$/, ""),
  /**
   * The music data site the chart data tool reads at runtime: `{musicDataSite}/music-data.json` (nnnotes `music-data`,
   * with the ournotes-deck statistics), published into the storage bucket by StarMoe-org/nnnotes workflows like the
   * story site. A new file needs no rebuild of this site.
   */
  musicDataSite: (process.env.PUBLIC_MUSIC_DATA_SITE || "https://storage.bdon.moe/moenotes/music-data").replace(/\/+$/, ""),
  /**
   * The JP music data site, published separately from `musicDataSite` (which the tw, kr and en servers share) by the
   * same workflows: `{musicDataSiteJp}/music-data.json` and `build.json`.
   */
  musicDataSiteJp: (process.env.PUBLIC_MUSIC_DATA_SITE_JP || "https://storage.bdon.moe/moenotes/jp/music-data").replace(/\/+$/, ""),
  // The verified solver ships with the site. Regional snapshots update separately.
  deck: {
    workerUrl: "/deck/deck-worker.js",
    localEngineRoot: "/deck/ournotes",
    engineRoot,
    masterOverlayUrl: "/api/v1/meta/deck-master",
    chartsOverlayUrl: "/api/v1/meta/deck-charts",
    recommendEngine: process.env.NODE_ENV === "development" && process.env.PUBLIC_DECK_RECOMMEND_ENGINE !== undefined
      ? (String(process.env.PUBLIC_DECK_RECOMMEND_ENGINE) || null)
      : `${engineRoot}/runtime.json`,
  },
  /** Published prefab sources; TW/KR/EN reuse the international client UI. */
  gameUiLibraries: nativeUi.libraries,
  gameUiLibraryRegions: nativeUi.regions,
  /**
   * Screenshot recognition, shared by every server. The Worker and its modules are served from this site
   * (`public/recognition/`). The recognition site holds `recognition/current.json`, a pointer to the current bundle
   * manifest by SHA-256 and size, and the content-addressed `assets/<sha256>.<ext>` files it lists: the gallery,
   * OpenCV and ONNX Runtime WASM, the field model and the card artwork. A new bundle needs no rebuild of this site.
   * See docs/card-box.md.
   */
  recognition: {
    site: recognitionSite,
    pointerUrl: `${recognitionSite}/recognition/current.json`,
    workerUrl: "/recognition/recognition-worker.js",
  },
  /** Shared song-page modules; published at the storage site's root, beside the music-data directory. */
  musicPlayerSite: (process.env.PUBLIC_MUSIC_PLAYER_SITE || process.env.PUBLIC_STORY_SITE || "https://storage.bdon.moe/moenotes").replace(/\/+$/, ""),
  /**
   * Offline solution repository and index for the song sliding puzzle minigame.
   * Hosted on R2 storage (matching musicDataSite / storySite) with local and upstream GitHub fallbacks.
   */
  slidePuzzle: {
    site: (process.env.PUBLIC_SLIDE_PUZZLE_SITE || "https://storage.bdon.moe/moenotes/slidepuzzle/dist").replace(/\/+$/, ""),
    localSite: "/slidepuzzle",
    fallbackSite: "https://raw.githubusercontent.com/luoxiadesu/moenotes_slidepuzzle/master/dist",
  },
  /**
   * The JP story site, built separately (JP Live2D model ids overlap the international ones): `jp/` of the same bucket.
   * The story player lists both; an episode both have plays from `storySite`. Set `PUBLIC_STORY_SITE_JP` to the
   * `storySite` root to list one site only.
   */
  storySiteJp: (process.env.PUBLIC_STORY_SITE_JP || "https://storage.bdon.moe/moenotes/jp").replace(/\/+$/, ""),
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
  /**
   * The asset service's default region (its `region` setting), whose files are also served without the region
   * segment. It is the primary server's region (src/config/servers.ts); other servers' files carry `/{region}`.
   */
  region: "tw",
} as const;
