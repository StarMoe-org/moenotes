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

function strictHttpsDirectoryRoot(value: string, errorMessage: string): string {
  const root = value.trim().replace(/\/+$/, "");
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
    throw new Error(errorMessage);
  }
  return root;
}

/** The shared immutable pool root, normalized without a trailing slash (independent of PUBLIC_ASSET_RELEASE_ROOT). */
export function assetPoolRoot(configured?: string): string | undefined {
  const value = configured?.trim();
  if (!value) return undefined;
  return strictHttpsDirectoryRoot(
    value,
    "PUBLIC_ASSET_POOL_CDN must be an HTTPS URL without credentials, query, fragment, or path traversal",
  );
}

/** Fixed HTTPS site root (e.g. .../moenotes-assets/current or a pinned .../versions/<sha256> directory). */
export function assetRelease(configured?: string, tw?: string, jp?: string) {
  const value = configured?.trim();
  if (!value) return undefined;
  const root = strictHttpsDirectoryRoot(
    value,
    "PUBLIC_ASSET_RELEASE_ROOT must be an HTTPS site directory root without credentials, query, fragment, or path traversal",
  );
  const pathname = new URL(root).pathname;
  if (pathname === "" || pathname === "/" || root.toLowerCase().endsWith(".json")) {
    throw new Error("PUBLIC_ASSET_RELEASE_ROOT must be an HTTPS site directory root (not a bare origin or .json file URL)");
  }
  return {
    root,
    gameUi: gameUiSources({}, { tw: manifestUrl(root, "tw", tw), jp: manifestUrl(root, "jp", jp) }),
  };
}
