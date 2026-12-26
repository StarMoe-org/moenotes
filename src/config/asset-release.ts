import { gameUiSources } from "./game-ui";

function manifestUrl(root: string, region: "tw" | "jp", configured?: string): string {
  const value = configured?.trim();
  if (!value) return "";
  const path = value.startsWith(`${root}/`) ? value.slice(root.length + 1) : value.replace(/^\.\//, "");
  if (!new RegExp(`^game-ui/${region}/[a-f0-9]{64}/manifest\\.json$`).test(path)) {
    throw new Error(`PUBLIC_GAME_UI_LIBRARY_${region.toUpperCase()} must name a hashed ${region} manifest under PUBLIC_ASSET_RELEASE_ROOT`);
  }
  return `${root}/${path}`;
}

/** The shared immutable pool root, normalized without a trailing slash (independent of PUBLIC_ASSET_RELEASE_ROOT). */
export function assetPoolRoot(configured?: string): string | undefined {
  const value = configured?.trim();
  if (!value) return undefined;
  const root = value.replace(/\/+$/, "");
  const afterScheme = root.slice("https://".length);
  const parsed = URL.canParse(root) ? new URL(root) : undefined;
  if (
    !root.startsWith("https://")
    || !afterScheme
    || afterScheme.startsWith("/")
    || !parsed
    || parsed.protocol !== "https:"
    || !parsed.hostname
    || parsed.username !== ""
    || parsed.password !== ""
    || parsed.search !== ""
    || parsed.hash !== ""
    || /[@?#\\\s]/.test(root)
    || root.includes("/./")
    || root.includes("/../")
    || root.endsWith("/.")
    || root.endsWith("/..")
  ) {
    throw new Error("PUBLIC_ASSET_POOL_CDN must be an HTTPS URL without credentials, query, fragment, or path traversal");
  }
  return root;
}

/** A siteRoot is resolved by the publisher, never by following a mutable pointer in the browser. */
export function assetRelease(configured?: string, tw?: string, jp?: string) {
  const value = configured?.trim();
  if (!value) return undefined;
  const root = value.replace(/\/+$/, "");
  const pattern = /^https:\/\/[^/?#\\@\s]+\/(?:[a-zA-Z0-9._~-]+\/)*versions\/[0-9a-f]{64}$/;
  if (!pattern.test(root) || /\/\.{1,2}\//.test(root) || !URL.canParse(root)) {
    throw new Error("PUBLIC_ASSET_RELEASE_ROOT must be an HTTPS site directory ending in /versions/<sha256>");
  }
  return {
    root,
    gameUi: gameUiSources({}, { tw: manifestUrl(root, "tw", tw), jp: manifestUrl(root, "jp", jp) }),
  };
}
