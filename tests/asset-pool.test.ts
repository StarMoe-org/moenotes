import { expect, test } from "bun:test";
import { assetPoolRoot } from "../src/config/asset-release";
import { assetConfig, isPoolResource, isReleaseResource } from "../src/config/assets";
import { PUBLIC_ENV_KEYS, buildPublicEnv } from "../src/config/public-env";

const poolRoot = "https://cdn-pool.example.test/moenotes-assets/pool";
const releaseRoot = `https://cdn.example.test/moenotes-assets/versions/${"b".repeat(64)}`;
const hash = "a".repeat(64);
const probes = [
  `${poolRoot}/story-pool/assets/${hash}.json.gz`,
  `${poolRoot}/story-pool/models/adv_live2d_test_01.json`,
  `${poolRoot}/music/zh-cn/build.json`,
  `${poolRoot}-evil/assets/${hash}.json.gz`,
  `https://outside.example.test/moenotes-assets/pool/assets/${hash}.json.gz`,
  `${releaseRoot}/music/zh-tw/build.json`,
  "not a url",
];

function runPoolScenario(env: Record<string, string>) {
  const result = Bun.spawnSync([process.execPath, "--no-env-file", "-e", `
    import { assetConfig, isPoolResource, isReleaseResource } from './src/config/assets.ts';
    const probes = ${JSON.stringify(probes)};
    console.log(JSON.stringify({
      releaseRoot: assetConfig.releaseRoot ?? null,
      poolCdn: assetConfig.poolCdn,
      storyPoolCdn: assetConfig.storyPoolCdn,
      musicPoolCdn: assetConfig.musicPoolCdn,
      pool: probes.map((url) => isPoolResource(url)),
      release: probes.map((url) => isReleaseResource(url)),
    }));
  `], {
    env: {
      ...process.env,
      PUBLIC_ASSET_RELEASE_ROOT: "",
      PUBLIC_ASSET_POOL_CDN: "",
      ...env,
    },
  });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return JSON.parse(result.stdout.toString()) as {
    releaseRoot: string | null;
    poolCdn: string;
    storyPoolCdn: string;
    musicPoolCdn: string;
    pool: boolean[];
    release: boolean[];
  };
}

test("assetPoolRoot validates and normalizes independent HTTPS pool roots fail-closed", () => {
  expect(assetPoolRoot(undefined)).toBeUndefined();
  expect(assetPoolRoot("")).toBeUndefined();
  expect(assetPoolRoot("   \t\n ")).toBeUndefined();
  expect(assetPoolRoot(`  ${poolRoot}///  `)).toBe(poolRoot);
  expect(assetPoolRoot("https://assets.bdon.moe")).toBe("https://assets.bdon.moe");
  expect(assetPoolRoot("https://assets.bdon.moe/")).toBe("https://assets.bdon.moe");

  for (const invalid of [
    "http://cdn-pool.example.test/pool",
    "ftp://cdn-pool.example.test/pool",
    "/moenotes-assets/pool",
    "https://",
    "https:///pool",
    "https:////pool",
    "https://user:pass@cdn-pool.example.test/pool",
    "https://user@cdn-pool.example.test/pool",
    `${poolRoot}/a@b`,
    `${poolRoot}?token=1`,
    `${poolRoot}?`,
    `${poolRoot}#frag`,
    `${poolRoot}#`,
    `https://cdn-pool.example.test\\evil/pool`,
    `${poolRoot}\\sub`,
    `${poolRoot}/has space`,
    `${poolRoot}/tab\there`,
    `${poolRoot}/./inside`,
    `${poolRoot}/../inside`,
    `${poolRoot}/a/../b`,
    `${poolRoot}/.`,
    `${poolRoot}/..`,
    "https://cdn-pool.example.test:99999/pool",
  ]) {
    expect(() => assetPoolRoot(invalid), invalid).toThrow("PUBLIC_ASSET_POOL_CDN");
  }
});

test("PUBLIC_ASSET_POOL_CDN is a public env key and validates through buildPublicEnv", () => {
  expect(PUBLIC_ENV_KEYS).toContain("PUBLIC_ASSET_POOL_CDN");
  const env = buildPublicEnv({ PUBLIC_ASSET_POOL_CDN: `${poolRoot}/` }, { version: "test", revision: "test" });
  expect(env.PUBLIC_ASSET_POOL_CDN).toBe(`${poolRoot}/`);
  expect(buildPublicEnv({}, { version: "test", revision: "test" }).PUBLIC_ASSET_POOL_CDN).toBeUndefined();
  expect(() => buildPublicEnv({ PUBLIC_ASSET_POOL_CDN: "http://cdn-pool.example.test/pool" }, { version: "test", revision: "test" }))
    .toThrow("PUBLIC_ASSET_POOL_CDN");
});

test("unconfigured pool preserves legacy config and release resource behavior byte-for-byte", () => {
  const cfg = runPoolScenario({});
  expect(cfg).toEqual({
    releaseRoot: null,
    poolCdn: "",
    storyPoolCdn: "",
    musicPoolCdn: "",
    pool: [false, false, false, false, false, false, false],
    release: [true, true, true, true, true, true, true],
  });
  const releaseOnly = runPoolScenario({ PUBLIC_ASSET_RELEASE_ROOT: releaseRoot });
  expect(releaseOnly.poolCdn).toBe("");
  expect(releaseOnly.storyPoolCdn).toBe("");
  expect(releaseOnly.musicPoolCdn).toBe("");
  expect(releaseOnly.pool.every((ok) => !ok)).toBe(true);
  expect(releaseOnly.release).toEqual([false, false, false, false, false, true, false]);
});

test("poolCdn, storyPoolCdn and musicPoolCdn derive from pool root and join release whitelist when release is set", () => {
  const expectedPool = [true, true, true, false, false, false, false];

  const poolOnly = runPoolScenario({ PUBLIC_ASSET_POOL_CDN: `${poolRoot}/` });
  expect(poolOnly.poolCdn).toBe(`${poolRoot}/`);
  expect(poolOnly.storyPoolCdn).toBe(`${poolRoot}/story-pool/`);
  expect(poolOnly.musicPoolCdn).toBe(`${poolRoot}/music/`);
  expect(poolOnly.releaseRoot).toBeNull();
  expect(poolOnly.pool).toEqual(expectedPool);
  expect(poolOnly.release).toEqual([true, true, true, true, true, true, true]);

  const both = runPoolScenario({ PUBLIC_ASSET_POOL_CDN: poolRoot, PUBLIC_ASSET_RELEASE_ROOT: `${releaseRoot}/` });
  expect(both.poolCdn).toBe(`${poolRoot}/`);
  expect(both.storyPoolCdn).toBe(`${poolRoot}/story-pool/`);
  expect(both.musicPoolCdn).toBe(`${poolRoot}/music/`);
  expect(both.releaseRoot).toBe(releaseRoot);
  expect(both.pool).toEqual(expectedPool);
  expect(both.release).toEqual([true, true, true, false, false, true, false]);
});

test("an invalid PUBLIC_ASSET_POOL_CDN fails closed at module load in a fresh process", () => {
  const result = Bun.spawnSync([process.execPath, "--no-env-file", "-e", "import './src/config/assets.ts';"], {
    env: { ...process.env, PUBLIC_ASSET_POOL_CDN: "https://user@cdn-pool.example.test/pool" },
  });
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain("PUBLIC_ASSET_POOL_CDN");
});

test("isPoolResource and isReleaseResource read the current assetConfig poolCdn safely", () => {
  const previous = { poolCdn: assetConfig.poolCdn, releaseRoot: assetConfig.releaseRoot };
  try {
    Object.assign(assetConfig, { poolCdn: `${poolRoot}/`, releaseRoot });
    expect(isPoolResource(`${poolRoot}/music/a.json`)).toBe(true);
    expect(isPoolResource("not a url")).toBe(false);
    expect(isReleaseResource(`${poolRoot}/story-pool/assets/${hash}.json.gz`)).toBe(true);
    expect(isReleaseResource(`${releaseRoot}/music/build.json`)).toBe(true);
    expect(isReleaseResource("not a url")).toBe(false);
  } finally {
    Object.assign(assetConfig, previous);
  }
});

test("storyPlayerFetch caches story-pool content-addressed blobs in IndexedDB and learns kinds from story-pool model manifests", () => {
  const result = Bun.spawnSync([process.execPath, "--no-env-file", "-e", `
    import "fake-indexeddb/auto";
    globalThis.window = { indexedDB: globalThis.indexedDB, location: { href: "https://bdon.moe/" } };
    const { assetConfig } = await import('./src/config/assets.ts');
    const { getPlayerFileKey, getPlayerFileUsage } = await import('./src/lib/cache/player-files.ts');
    const { storyPlayerFetch } = await import('./src/lib/story/player-client.ts');

    const root = assetConfig.storyPoolCdn;
    const shaJson = "1".repeat(64), shaOther = "2".repeat(64);
    const manifestUrl = root + "models/adv_live2d_pool_test_01.json";
    const jsonAssetUrl = root + "assets/" + shaJson + ".json.gz";
    const otherAssetUrl = root + "assets/" + shaOther + ".json.gz";
    const counts = new Map();
    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      counts.set(url, (counts.get(url) ?? 0) + 1);
      if (url === manifestUrl) {
        return Response.json({ format: 3, id: "adv_live2d_pool_test_01", files: { "prefab.json": { asset: "assets/" + shaJson + ".json.gz", size: 7, stored: 5 } } });
      }
      if (url === jsonAssetUrl || url === otherAssetUrl) {
        return new Response("gz-bytes", { status: 200, headers: { "content-type": "application/gzip" } });
      }
      return new Response("not found", { status: 404 });
    };

    const manifest = await (await storyPlayerFetch(manifestUrl)).json();
    const firstManifestAsset = await storyPlayerFetch(jsonAssetUrl);
    const secondManifestAsset = await storyPlayerFetch(jsonAssetUrl);
    const firstUnlisted = await storyPlayerFetch(otherAssetUrl);
    const secondUnlisted = await storyPlayerFetch(otherAssetUrl);
    const usage = await getPlayerFileUsage();
    console.log(JSON.stringify({
      root,
      manifestId: manifest.id,
      manifestCacheKey: getPlayerFileKey(manifestUrl),
      jsonKey: getPlayerFileKey(jsonAssetUrl),
      keysMatch: getPlayerFileKey(jsonAssetUrl) === jsonAssetUrl,
      cacheStates: [
        firstManifestAsset.headers.get("x-moenotes-cache"), secondManifestAsset.headers.get("x-moenotes-cache"),
        firstUnlisted.headers.get("x-moenotes-cache"), secondUnlisted.headers.get("x-moenotes-cache"),
      ],
      bodies: [await secondManifestAsset.text(), await secondUnlisted.text()],
      counts: Object.fromEntries(counts),
      usage: { live2d: usage.live2d.entries, story: usage.story.entries },
    }));
    process.exit(0);
  `], {
    env: { ...process.env, PUBLIC_ASSET_RELEASE_ROOT: "", PUBLIC_ASSET_POOL_CDN: poolRoot },
  });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  const data = JSON.parse(result.stdout.toString());
  const expectedRoot = `${poolRoot}/story-pool/`;
  expect(data.root).toBe(expectedRoot);
  expect(data.manifestId).toBe("adv_live2d_pool_test_01");
  expect(data.manifestCacheKey).toBeNull();
  expect(data.jsonKey).toBe(`${expectedRoot}assets/${"1".repeat(64)}.json.gz`);
  expect(data.keysMatch).toBe(true);
  expect(data.cacheStates).toEqual(["miss", "hit", "miss", "hit"]);
  expect(data.bodies).toEqual(["gz-bytes", "gz-bytes"]);
  expect(data.counts[`${expectedRoot}assets/${"1".repeat(64)}.json.gz`]).toBe(1);
  expect(data.counts[`${expectedRoot}assets/${"2".repeat(64)}.json.gz`]).toBe(1);
  expect(data.counts[`${expectedRoot}models/adv_live2d_pool_test_01.json`]).toBe(1);
  expect(data.usage.live2d).toBe(1);
  expect(data.usage.story).toBe(1);
});
