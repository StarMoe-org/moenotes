import { expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import { SUPPORTED_LOCALES } from "../src/config/locales";
import { buildPublicEnv } from "../src/config/public-env";
import { GAME_SERVERS } from "../src/config/servers";
import { assetLocale, assetLanguageOrder, moveReleaseUrls, releaseFileUrl, serverAssetUrl } from "../src/lib/assets/release";
import { getImageAssetUrl } from "../src/lib/assets/url";
import { getAssetCacheKey, isManagedAssetUrl } from "../src/lib/cache/cached-fetch";
import { getStoryBackgroundUrl, getStoryScriptTableUrl } from "../src/lib/story/assets";

const root = assetConfig.api;
const locales = ["zh-cn", "zh-tw", "en-us", "ko-kr", "ja-jp"];

test("every UI language selects an available asset locale without changing player codes", () => {
  for (const locale of SUPPORTED_LOCALES) {
    const code = locale.toLowerCase();
    expect(assetLocale(locale)).toBe(locales.includes(code) ? code : "en-us");
  }
  expect(assetLanguageOrder("ja-JP")).toEqual(["ja", "en", "zh-Hans", "zh-Hant", "ko"]);
  expect(buildPublicEnv({ PUBLIC_ASSET_LOCALE_PATHS: "true" }, { version: "test", revision: "test" }).PUBLIC_ASSET_LOCALE_PATHS).toBe("true");
});

test("the old and new image URLs have isolated cache keys", () => {
  const roots = [...locales, "ja", "jp/ja", "en", "en/en", "kr/ko", "zh-Hans", "zh-Hant"];
  const keys = roots.map((path) => {
    const url = `${root}/${path}/Band/3/logo/logo.webp?v=3#preview`;
    expect(isManagedAssetUrl(url)).toBe(true);
    return getAssetCacheKey(url);
  });
  expect(new Set(keys).size).toBe(roots.length);
  expect(isManagedAssetUrl(`${root}/ja-jp-extra/x.webp`)).toBe(false);
});

test("locale route selection is idempotent with explicit server overrides and escaped keys", () => {
  const previous = assetConfig.localePaths;
  try {
    Object.assign(assetConfig, { localePaths: true });
    const key = "Image/Title/a b#1";
    const path = "Image/Title/a%20b%231/a%20b%231.webp";
    for (const [locale, code, server] of [
      ["zh-CN", "zh-cn", "tw"], ["zh-TW", "zh-tw", "tw"], ["en-US", "en-us", "en"],
      ["ko-KR", "ko-kr", "kr"], ["ja-JP", "ja-jp", "jp"], ["th-TH", "en-us", "en"],
    ] as const) {
      const url = getImageAssetUrl(key, locale);
      expect(url).toBe(`${root}/${code}/${path}`);
      expect(serverAssetUrl(url, server)).toBe(url);
      for (const target of GAME_SERVERS) {
        const moved = serverAssetUrl(`${url}?v=3#preview`, target);
        expect(moved).toEndWith(`${path}?v=3#preview`);
        expect(serverAssetUrl(moved, target)).toBe(moved);
      }
    }
    const japanese = getImageAssetUrl(key, "ja-JP");
    expect(moveReleaseUrls({ image: japanese }, "tw").image).toBe(`${root}/ja/${path}`);
    expect(serverAssetUrl(getImageAssetUrl(key, "en-US"), "kr")).toBe(`${root}/kr/en/${path}`);
    expect(serverAssetUrl(`${root}/en/en/${path}`, "en")).toBe(`${root}/en/en/${path}`);
    expect(serverAssetUrl(getStoryBackgroundUrl("adv_bkg_stage_000394")!, "jp")).toBe(
      `${root}/ja-jp/Adv/Stage/adv_bkg_stage_000394/data/adv_bkg_stage_000394/adv_bkg_stage_000394.webp`,
    );
    expect(serverAssetUrl(getStoryScriptTableUrl("sample", "Text"), "jp")).toBe(`${root}/jp/ja/Adv/Episode/sample/sample-Text/sample-Text.json`);
    expect(releaseFileUrl("Live/MusicScore/01", "01.json", "zh-CN")).toBe(`${root}/zh-Hans/Live/MusicScore/01/01.json`);
    Object.assign(assetConfig, { releaseRoot: root, api: root });
    for (const target of GAME_SERVERS) {
      const canonical = target === "jp" ? `${root}/jp/ja` : `${root}/zh-Hans`;
      expect(serverAssetUrl(releaseFileUrl("Live/MusicScore/01", "01.json", "en-US"), target)).toBe(`${canonical}/Live/MusicScore/01/01.json`);
      const moved = serverAssetUrl(`${canonical}/Live/MusicScore/01/01.json?v=1#f`, target);
      expect(moved).toBe(`${canonical}/Live/MusicScore/01/01.json?v=1#f`);
      expect(serverAssetUrl(moved, target)).toBe(moved);
    }
    Object.assign(assetConfig, { releaseRoot: undefined, api: root });
    expect(releaseFileUrl("Cri/Sound/cue", "cue.m4a", "ko-KR")).toBe(`${root}/ko/Cri/Sound/cue/cue.m4a`);
  } finally {
    Object.assign(assetConfig, { localePaths: previous });
  }
});
