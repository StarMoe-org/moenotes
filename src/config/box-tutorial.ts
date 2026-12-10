/**
 * Third-party downloads used by the StarMoe Box Android VM tutorial. They are kept here because the architecture
 * check forbids hardcoded domains outside `src/config`; the tutorial's copy lives in
 * `src/i18n/guides/box-tutorial`.
 */
export const BOX_TUTORIAL_DOWNLOADS = {
  andvm: "https://andvm.cn/app",
  starMoeBox: "https://github.com/StarMoe-org/StarMoe-box/releases/download/v0.1.5/app-release.apk",
  magisk: "https://github.com/topjohnwu/Magisk/releases/download/v31.1/Magisk-v31.1.apk",
  via: "https://res.viayoo.com/v1/via-release-cn.apk",
} as const;
