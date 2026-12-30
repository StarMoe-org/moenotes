/** Set in next.config.ts: the package.json version and the commit the site was built from ("" when unknown). */
declare namespace NodeJS {
  interface ProcessEnv {
    PUBLIC_ASSET_API?: string;
    PUBLIC_ASSET_RELEASE_ROOT?: string;
    PUBLIC_ASSET_POOL_CDN?: string;
    PUBLIC_ASSET_LOCALE_PATHS?: string;
    PUBLIC_ASSET_BROWSER_V2?: string;
    NEXT_PUBLIC_ASSET_BROWSER_V2?: string;
    PUBLIC_RECOGNITION_SITE?: string;
    PUBLIC_GAME_UI_LIBRARY_TW?: string;
    PUBLIC_GAME_UI_LIBRARY_JP?: string;
    PUBLIC_GAME_UI_LIBRARY_KR?: string;
    PUBLIC_GAME_UI_LIBRARY_EN?: string;
    PUBLIC_CHART_SITE?: string;
    PUBLIC_CHART_PACKS?: string;
    PUBLIC_STORY_SITE?: string;
    PUBLIC_STORY_SITE_JP?: string;
    PUBLIC_MUSIC_DATA_SITE?: string;
    PUBLIC_MUSIC_DATA_SITE_JP?: string;
    PUBLIC_MUSIC_PLAYER_SITE?: string;
    PUBLIC_MUSIC_DATA_CONTRACT?: "auto" | "legacy" | string;
    PUBLIC_SLIDE_PUZZLE_SITE?: string;
    PUBLIC_DECK_RECOMMEND_ENGINE?: string;
    PUBLIC_CUBISM_CORE?: string;
    PUBLIC_CUBISM_MOTIONSYNC_CORE?: string;
    PUBLIC_SPINE_RUNTIME?: string;
    PUBLIC_GAME_API?: string;
    PUBLIC_TURNSTILE_SITE_KEY?: string;
    PUBLIC_MOENOTES_VERSION?: string;
    PUBLIC_MOENOTES_REVISION?: string;
  }
}
