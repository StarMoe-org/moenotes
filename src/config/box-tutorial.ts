import { STARMOE_BOX_APP } from "./account";

/**
 * Third-party downloads used by the StarMoe Box Android VM tutorial. They are kept here because the architecture
 * check forbids hardcoded domains outside `src/config`; the tutorial's copy lives in
 * `src/i18n/guides/box-tutorial`.
 */
export const BOX_TUTORIAL_DOWNLOADS = {
  andvm: "https://andvm.cn/app",
  starMoeBox: STARMOE_BOX_APP.download,
  magisk: "https://github.com/topjohnwu/Magisk/releases/download/v31.1/Magisk-v31.1.apk",
  viaPlay: "https://play.google.com/store/apps/details?id=mark.via.gp",
  via: "https://res.viayoo.com/v1/via-release-cn.apk",
} as const;
