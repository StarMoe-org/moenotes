import { assetConfig } from "@/config/assets";
import { buildEnv } from "@/config/build-env";
import { ASSET_LOCALE_ROUTES, GAME_SERVER_PROFILES, GAME_SERVERS, PRIMARY_SERVER, isGameServer, orderServers, type AssetLocale, type GameServer } from "@/config/servers";
import { buildFetch } from "@/lib/build/fetch";
import { currentMasterDataEpochSync, getBuildManifest, getBuildMasterVersion, isMasterDataManifestFresh } from "@/lib/masterdata/build-snapshot";

/** moenotes-assets `versions/current_version.json`: the latest exported (succeeded or partial) release per region. */
interface AssetReleaseManifest {
  regions?: Record<string, { resource_version?: string; master_version?: string }>;
}

interface ServersState {
  epoch: number;
  envSignature: string;
  promise?: Promise<GameServer[]> | undefined;
}

const serversKey = Symbol.for("moenotes.masterdata.build-servers");
const globalState = globalThis as typeof globalThis & { [serversKey]?: ServersState };

function currentEnvSignature(): string {
  return `${buildEnv("MOENOTES_SERVERS") ?? ""}|${assetConfig.releaseRoot ?? buildEnv("MOENOTES_VERSION_URL") ?? ""}|${buildEnv("MOENOTES_MASTERDATA_DIR") ?? ""}`;
}

function getServersState(): ServersState {
  const existing = globalState[serversKey];
  if (existing && typeof existing === "object" && "epoch" in existing && "envSignature" in existing) {
    return existing;
  }
  const fresh: ServersState = { epoch: -1, envSignature: "" };
  globalState[serversKey] = fresh;
  return fresh;
}

/**
 * The servers this runtime shows, in switcher order. Refreshes automatically when the MasterData epoch or server
 * override environment changes.
 */
export async function getBuildServers(options?: { forceBypass?: boolean; reloadOnly?: boolean }): Promise<GameServer[]> {
  if (options?.forceBypass && !options?.reloadOnly) {
    await getBuildManifest({ forceBypass: true });
  } else if (!isMasterDataManifestFresh()) {
    await getBuildManifest();
  }
  const state = getServersState();
  const epoch = currentMasterDataEpochSync();
  const envSignature = currentEnvSignature();
  if (options?.forceBypass || options?.reloadOnly || state.epoch !== epoch || state.envSignature !== envSignature || !state.promise) {
    state.epoch = epoch;
    state.envSignature = envSignature;
    state.promise = resolveBuildServers().catch((error) => {
      state.promise = undefined;
      throw error;
    });
  }
  return state.promise;
}

function assetRegionFromKey(key: string, knownRegions: ReadonlySet<string>): string | undefined {
  if (knownRegions.has(key)) return key;
  for (const server of GAME_SERVERS) {
    const profile = GAME_SERVER_PROFILES[server];
    if (profile.masterdataRegion === key) return profile.assetRegion;
  }
  if (Object.hasOwn(ASSET_LOCALE_ROUTES, key)) return GAME_SERVER_PROFILES[ASSET_LOCALE_ROUTES[key as AssetLocale].server].assetRegion;
  return undefined;
}

/** Recover released asset regions from an inner `index.json` or `build.json` document (`servers` or `music` keys). */
function regionsFromSiteDocument(document: unknown, knownRegions: ReadonlySet<string>): string[] {
  if (!document || typeof document !== "object" || Array.isArray(document)) return [];
  const record = document as Record<string, unknown>;
  const regions = new Set<string>();
  const collectServers = (value: unknown) => {
    const keys = Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === "string")
      : value && typeof value === "object" ? Object.keys(value) : [];
    for (const key of keys) {
      const region = assetRegionFromKey(key, knownRegions);
      if (region) regions.add(region);
    }
  };
  collectServers(record.servers);
  if (regions.size === 0 && record.music && typeof record.music === "object" && !Array.isArray(record.music)) {
    for (const key of Object.keys(record.music)) {
      const region = assetRegionFromKey(key, knownRegions);
      if (region) regions.add(region);
    }
  }
  return [...regions];
}

async function recoverReleaseAssetRegions(apiRoot: string, versionUrl: string, cause: string): Promise<Set<string> | undefined> {
  const knownRegions = new Set(GAME_SERVERS.map((server) => GAME_SERVER_PROFILES[server].assetRegion));
  for (const relative of ["index.json", "build.json"]) {
    const fallbackUrl = `${apiRoot}/${relative}`;
    try {
      const response = await buildFetch(fallbackUrl, { forceBypass: true, cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) continue;
      const regions = regionsFromSiteDocument(await response.json(), knownRegions);
      if (regions.length > 0) {
        console.warn(`[servers] ${versionUrl} is unavailable (${cause}); recovered asset regions [${regions.join(", ")}] from ${fallbackUrl}`);
        return new Set(regions);
      }
    } catch {
      // Try the next fallback document.
    }
  }
  return undefined;
}

async function resolveBuildServers(): Promise<GameServer[]> {
  const override = buildEnv("MOENOTES_SERVERS");
  if (override) {
    const names = override.split(",").map((name) => name.trim()).filter(Boolean);
    const unknown = names.filter((name) => !isGameServer(name));
    if (unknown.length) throw new Error(`MOENOTES_SERVERS names unknown servers: ${unknown.join(", ")}`);
    return orderServers([PRIMARY_SERVER, ...names]);
  }

  const versionUrl = `${assetConfig.api}/versions/current_version.json`;
  const url = assetConfig.releaseRoot ? versionUrl : buildEnv("MOENOTES_VERSION_URL") ?? versionUrl;
  let released: Set<string> | undefined;
  try {
    const response = await buildFetch(url, { forceBypass: true, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    released = new Set(Object.keys((await response.json() as AssetReleaseManifest).regions ?? {}));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (assetConfig.releaseRoot) {
      released = await recoverReleaseAssetRegions(assetConfig.api, url, reason);
    }
    if (!released) {
      console.warn(`[servers] the asset release manifest ${url} could not be read (${reason}); building ${PRIMARY_SERVER} only`);
      return [PRIMARY_SERVER];
    }
  }

  const servers: GameServer[] = [];
  for (const server of GAME_SERVERS) {
    if (server !== PRIMARY_SERVER && !released.has(GAME_SERVER_PROFILES[server].assetRegion)) continue;
    if (server !== PRIMARY_SERVER && !await getBuildMasterVersion(server)) continue;
    servers.push(server);
  }
  const skipped = GAME_SERVERS.filter((server) => !servers.includes(server));
  console.info(`[servers] building ${servers.join(", ")}${skipped.length ? `; not yet exported: ${skipped.join(", ")}` : ""}`);
  return servers;
}
