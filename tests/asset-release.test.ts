import { expect, test } from "bun:test";
import { assetConfig, musicDataSiteFor } from "../src/config/assets";
import { assetRelease } from "../src/config/asset-release";
import { buildPublicEnv } from "../src/config/public-env";
import { GAME_SERVERS } from "../src/config/servers";
import { releaseFileUrl, serverAssetUrl } from "../src/lib/assets/release";
import { getStoryScriptTableUrl } from "../src/lib/story/assets";
import { getAssetUrl } from "../src/lib/assets/url";
import { resolveDeckRuntime } from "../src/lib/deck/runtime-source";
import { fetchMusicReplayResource } from "../src/lib/chart-data/client";

const hash = "a".repeat(64);
const root = `https://cdn.example.test/moenotes-assets/versions/${"b".repeat(64)}/versions/${hash}`;
const fixedRoot = "https://cdn.example.test/moenotes-assets/current";
const pinnedRoot = `https://cdn.example.test/moenotes-assets/versions/${hash}`;
const tw = `game-ui/tw/${hash}/manifest.json`, jp = `game-ui/jp/${hash}/manifest.json`;

test("fixed HTTPS site roots, pinned roots, and their own regional manifests can be injected into Next", () => {
  expect(assetRelease(undefined)).toBeUndefined();
  expect(assetRelease(" ")).toBeUndefined();
  const env = buildPublicEnv({
    PUBLIC_ASSET_RELEASE_ROOT: fixedRoot,
    PUBLIC_ASSET_POOL_CDN: "https://storage-next.bdon.moe/moenotes-assets/pool",
    PUBLIC_ASSET_BROWSER_V2: "true",
    PUBLIC_MUSIC_DATA_CONTRACT: "moenotes.music-data/2",
    PUBLIC_GAME_UI_LIBRARY_TW: tw,
    PUBLIC_GAME_UI_LIBRARY_JP: `${fixedRoot}/${jp}`,
  }, { version: "test", revision: "test" });
  expect(env.PUBLIC_ASSET_RELEASE_ROOT).toBe(fixedRoot);
  expect(env.PUBLIC_ASSET_POOL_CDN).toBe("https://storage-next.bdon.moe/moenotes-assets/pool");
  expect(env.PUBLIC_ASSET_BROWSER_V2).toBe("true");
  expect(env.PUBLIC_MUSIC_DATA_CONTRACT).toBe("moenotes.music-data/2");

  const release = assetRelease(`${fixedRoot}/`, `./${tw}`, `${fixedRoot}/${jp}`)!;
  expect(release.root).toBe(fixedRoot);
  expect(release.gameUi.libraries).toEqual({ tw: `${fixedRoot}/${tw}`, en: `${fixedRoot}/${tw}`, kr: `${fixedRoot}/${tw}`, jp: `${fixedRoot}/${jp}` });
  expect(assetRelease(root)?.root).toBe(root);
  expect(assetRelease(`${pinnedRoot}/`)?.root).toBe(pinnedRoot);
  expect(assetRelease(pinnedRoot)?.gameUi.libraries).toEqual({ tw: "", jp: "", kr: "", en: "" });
  for (const invalid of [
    "https://cdn.example.test",
    "http://cdn.example.test/moenotes-assets/current",
    `http://cdn.example.test/versions/${hash}`,
    `https://user@cdn.example.test/moenotes-assets/current`,
    `https://user:pass@cdn.example.test/moenotes-assets/current`,
    `${fixedRoot}?a`, `${fixedRoot}?`, `${fixedRoot}#a`, `${fixedRoot}#`,
    `${fixedRoot}/../versions/${hash}`, `${fixedRoot}/./x`, `${fixedRoot}/.`, `${fixedRoot}/..`,
    `${fixedRoot}/index.json`, `${fixedRoot}/current.json`, "https://cdn.example.test/moenotes-assets/current.json",
    `/versions/${hash}`, "/moenotes-assets/current", "moenotes-assets/current",
    `${fixedRoot}/has space`, `${fixedRoot}/tab\there`, "https://cdn.example.test\\evil/current",
  ]) {
    expect(() => assetRelease(invalid), invalid).toThrow("PUBLIC_ASSET_RELEASE_ROOT");
  }
  for (const invalid of [jp, `${root}/${jp}`, `https://other.invalid/${tw}`, `${root}/../${tw}`, `/${tw}`, tw + "?q", "game-ui/tw/1/manifest.json"]) {
    expect(() => buildPublicEnv({ PUBLIC_ASSET_RELEASE_ROOT: root, PUBLIC_GAME_UI_LIBRARY_TW: invalid }, { version: "", revision: "" })).toThrow("PUBLIC_GAME_UI_LIBRARY_TW");
  }
});

test("a fresh process ignores legacy overrides and keeps the whole double-version prefix", () => {
  const result = Bun.spawnSync([process.execPath, "--no-env-file", "-e", `
    import { assetConfig } from './src/config/assets.ts';
    import { toBuildUrl } from './src/lib/build/fetch.ts';
    import { assetBrowserUrl, fetchAssetBrowser } from './src/lib/assets/browser-client.ts';
    const requests = [];
    globalThis.fetch = async url => {
      requests.push(url);
      return Response.json({ format: 'moenotes.browser/1', sources: [] });
    };
    await fetchAssetBrowser(assetBrowserUrl('regions'), new AbortController().signal);
    console.log(JSON.stringify({ ...assetConfig, requests, build: toBuildUrl(assetConfig.api + '/versions/current_version.json') }));
  `], { env: {
    PUBLIC_ASSET_RELEASE_ROOT: `${root}/`, PUBLIC_ASSET_API: "https://old.test", MOENOTES_ASSET_INTERNAL: "http://old.internal",
    PUBLIC_STORY_SITE: "https://old.test", PUBLIC_STORY_SITE_JP: "https://old.test", PUBLIC_GAME_UI_LIBRARY_KR: "https://old.test",
    PUBLIC_CHART_SITE: "https://old.test", PUBLIC_MUSIC_DATA_SITE: "https://old.test", PUBLIC_MUSIC_DATA_SITE_JP: "https://old.test",
    PUBLIC_MUSIC_PLAYER_SITE: "https://old.test", PUBLIC_RECOGNITION_SITE: "https://old.test", PUBLIC_SLIDE_PUZZLE_SITE: "https://old.test",
  } });
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
  const cfg = JSON.parse(result.stdout.toString());
  expect(cfg).toMatchObject({ releaseRoot: root, api: root, localePaths: true, chartSite: `${root}/chart-site`, storySite: root,
    storySiteJp: `${root}/jp`, musicPlayerSite: root, musicDataSite: `${root}/music/zh-cn`, musicDataSiteJp: `${root}/music/ja-jp`,
    slidePuzzle: { site: `${root}/slidepuzzle/dist` }, recognition: { site: root, pointerUrl: `${root}/recognition/current.json` },
    build: `${root}/versions/current_version.json`, gameUiLibraries: { tw: "", kr: "", en: "", jp: "" } });
  expect(cfg.internal).toBeUndefined();
  expect(cfg.requests).toEqual([`${root}/browser/index.json`]);
});

test("music replay references cannot leave the selected immutable release", async () => {
  const previous = { ...assetConfig };
  const original = globalThis.fetch;
  const requests: string[] = [];
  try {
    Object.assign(assetConfig, { releaseRoot: root, musicDataSite: `${root}/music/zh-cn` });
    globalThis.fetch = (async (url: string) => { requests.push(url); throw new Error("unexpected request"); }) as typeof fetch;
    await expect(fetchMusicReplayResource(`${root}/../other/engine.js`)).rejects.toThrow("outside the configured release");
    const result = await resolveDeckRuntime("kr", { fetch: async (url) => {
      requests.push(url);
      return Response.json({ replay: { format: "nnnotes.replay-manifest/1", manifestUrl: "https://old.example/manifest.json", sha256: hash } });
    } });
    expect(result).toMatchObject({ status: "failed", code: "format" });
    expect(requests).toEqual([`${root}/music/zh-cn/build.json`]);
  } finally {
    Object.assign(assetConfig, previous);
    globalThis.fetch = original;
  }
});

test("images use public aliases; scores and media share an alias within, never across, a catalog", () => {
  const previous = { ...assetConfig };
  try {
    Object.assign(assetConfig, { api: root, releaseRoot: root, localePaths: true });
    for (const [locale, server, alias, prefix] of [
      ["zh-CN", "tw", "zh-cn", "zh-Hans"], ["zh-TW", "tw", "zh-tw", "zh-Hant"], ["en-US", "en", "en-us", "en/en"],
      ["ko-KR", "kr", "ko-kr", "kr/ko"], ["ja-JP", "jp", "ja-jp", "jp/ja"], ["fr-FR", "en", "en-us", "en/en"],
    ] as const) {
      const image = releaseFileUrl("Image/Title/#1", "a b.webp", locale);
      const script = getStoryScriptTableUrl("s", "Text", locale);
      const audio = releaseFileUrl("Cri/Sound/cue", "cue.m4a", locale);
      expect(image).toBe(`${root}/${alias}/Image/Title/%231/a%20b.webp`);
      expect(script).toStartWith(`${root}/${prefix}/Adv/`);
      expect(audio).toBe(`${root}/${prefix}/Cri/Sound/cue/cue.m4a`);
      expect(musicDataSiteFor(server, locale)).toBe(`${root}/music/${alias}`);
      for (const target of GAME_SERVERS) for (const url of [script, audio, image]) {
        const moved = serverAssetUrl(`${url}?v=1#file`, target);
        expect(serverAssetUrl(moved, target)).toBe(moved);
        expect(moved).toEndWith("?v=1#file");
      }
    }
    const english = getStoryScriptTableUrl("s", "Text", "en-US");
    expect(serverAssetUrl(english, "jp")).toStartWith(`${root}/jp/ja/Adv/`);
    expect(serverAssetUrl(english, "kr")).toStartWith(`${root}/kr/ko/Adv/`);
    expect(serverAssetUrl(english, "tw")).toStartWith(`${root}/zh-Hans/Adv/`);
    expect(serverAssetUrl(releaseFileUrl("Art", "a.webp", "en-US"), "kr")).toBe(`${root}/ko-kr/Art/a.webp`);
    expect(serverAssetUrl(releaseFileUrl("Live/MusicScore/S", "S.json", "zh-CN"), "en")).toBe(`${root}/zh-Hans/Live/MusicScore/S/S.json`);
    expect(serverAssetUrl(releaseFileUrl("Live/MusicScore/S", "S.json", "en-US"), "kr")).toBe(`${root}/zh-Hans/Live/MusicScore/S/S.json`);
    expect(serverAssetUrl(releaseFileUrl("Live/MusicScore/S", "S.json", "en-US"), "jp")).toBe(`${root}/jp/ja/Live/MusicScore/S/S.json`);
    expect(serverAssetUrl(releaseFileUrl("Live/MusicScore/S", "S.json", "zh-TW"), "tw")).toBe(`${root}/zh-Hans/Live/MusicScore/S/S.json`);
    expect(serverAssetUrl(releaseFileUrl("Cri/Sound/A", "A.m4a", "ja-JP"), "kr")).toBe(`${root}/kr/ja/Cri/Sound/A/A.m4a`);
    expect(getAssetUrl({ type: "json", locale: "en-US", path: "x" })).toBe(`${root}/en/en/x.json`);
  } finally {
    Object.assign(assetConfig, previous);
  }
});

function runBuildServersScenario(mode: "manifest-200" | "index-fallback" | "music-fallback" | "build-fallback" | "all-404") {
  const result = Bun.spawnSync([process.execPath, "--no-env-file", "-e", `
    const mode = ${JSON.stringify(mode)};
    const releaseRoot = ${JSON.stringify(root)};
    const requested = [];
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      requested.push(url.pathname);
      if (url.pathname.endsWith("/versions/current_version.json")) {
        if (mode === "manifest-200") {
          return Response.json({ regions: { tw: { resource_version: "r1" }, jp: { resource_version: "r2" } }, pending: {} });
        }
        return new Response("missing", { status: 404 });
      }
      if (url.pathname.endsWith("/current_version.json")) {
        return Response.json({ regions: {
          "hk-tw-mo": { version: "m-tw" }, jp: { version: "m-jp" }, kr: { version: "m-kr" }, en: { version: "m-en" },
        } });
      }
      if (url.href.startsWith(releaseRoot + "/") && url.pathname.endsWith("/index.json")) {
        if (mode === "index-fallback") {
          return Response.json({ format: "moenotes.site/1", servers: { tw: "music/zh-tw", jp: "music/ja-jp" } });
        }
        if (mode === "music-fallback") {
          return Response.json({ format: "moenotes.site/1", music: { "zh-cn": "music/zh-cn", "ja-jp": "music/ja-jp" } });
        }
        return new Response("missing", { status: 404 });
      }
      if (url.href.startsWith(releaseRoot + "/") && url.pathname.endsWith("/build.json")) {
        if (mode === "build-fallback") return Response.json({ servers: ["tw", "jp"] });
        return new Response("missing", { status: 404 });
      }
      return new Response("unexpected " + url.pathname, { status: 404 });
    };
    const { getBuildServers } = await import("./src/lib/masterdata/build-servers.ts");
    const servers = await getBuildServers();
    console.log(JSON.stringify({ servers, requested }));
  `], {
    env: {
      ...process.env,
      PUBLIC_ASSET_RELEASE_ROOT: root,
      MOENOTES_SERVERS: "",
      MOENOTES_MASTERDATA_DIR: "",
      MOENOTES_FETCH_CACHE_DIR: "",
    },
  });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  const stdoutLines = result.stdout.toString().trim().split(/\r?\n/);
  return { ...JSON.parse(stdoutLines.at(-1)!), stderr: result.stderr.toString() } as {
    servers: string[]; requested: string[]; stderr: string;
  };
}

test("build servers read released regions from inner versions/current_version.json when present", () => {
  const outcome = runBuildServersScenario("manifest-200");
  expect(outcome.servers).toEqual(["tw", "jp"]);
  expect(outcome.requested).not.toContain(new URL(`${root}/index.json`).pathname);
});

test("build servers fall back to index.json servers or music and build.json when current_version.json is 404", () => {
  const fromServers = runBuildServersScenario("index-fallback");
  expect(fromServers.servers).toEqual(["tw", "jp"]);
  expect(fromServers.stderr).toContain("recovered asset regions");

  const fromMusic = runBuildServersScenario("music-fallback");
  expect(fromMusic.servers).toEqual(["tw", "jp"]);

  const fromBuild = runBuildServersScenario("build-fallback");
  expect(fromBuild.servers).toEqual(["tw", "jp"]);
  expect(fromBuild.requested).toContain(new URL(`${root}/index.json`).pathname);
  expect(fromBuild.requested).toContain(new URL(`${root}/build.json`).pathname);

  const primaryOnly = runBuildServersScenario("all-404");
  expect(primaryOnly.servers).toEqual(["tw"]);
  expect(primaryOnly.stderr).toContain("building tw only");
});
