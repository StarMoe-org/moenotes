import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, relative, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = resolve(root, "src");

const allowedStorageFiles = new Set([
  "src/lib/storage/safe-storage.ts",
  "src/lib/settings/apply-theme.ts",
  "src/lib/account/bootstrap.ts",
  "src/lib/browser/browser-notice.ts",
]);

const allowedFetchFiles = new Set([
  "src/lib/build/fetch.ts",
  "src/lib/masterdata/build-snapshot.ts",
  "src/lib/masterdata/client-version.ts",
  "src/lib/search/dynamic-index.ts",
  "src/components/cards/CardDetail.tsx",
  "src/components/characters/CharacterDetail.tsx",
  "src/components/comics/ComicsExplorer.tsx",
  "src/components/music/MusicDetail.tsx",
  "src/components/stamps/StampsExplorer.tsx",
  "src/components/support-cards/SupportCardDetail.tsx",
  "src/lib/assets/browser-client.ts",
  "src/lib/live2d/client.ts",
  "src/lib/story/player-client.ts",
  "src/lib/account/client.ts",
  "src/lib/account/game-accounts.ts",
  "src/lib/account/open-platform.ts",
  "src/lib/game-api/client.ts",
  "src/lib/chart-data/client.ts",
  "src/lib/game-ui/client.ts",
  "src/lib/band-items/upgrades-client.ts",
  "src/lib/characters/voices-client.ts",
  "src/lib/collectibles/image-client.ts",
  "src/lib/recognition/client.ts",
  "src/lib/deck/runtime-source.ts",
  "src/lib/guess-music/daily-client.ts",
  "src/lib/guess-music/practice-client.ts",
  "src/lib/song-puzzle/client.ts",
]);

const allowedDomainFiles = new Set([
  "src/config/assets.ts",
  "src/config/masterdata.ts",
  "src/config/site.ts",
  "src/config/analytics.ts",
  "src/config/game-api.ts",
  "src/config/box-tutorial.ts",
]);

const allowedInternalRouteFiles = new Set([
  "src/config/routes.ts",
  "src/config/account.ts",
  "src/config/players.ts",
  "src/config/locales.ts",
  "src/config/assets.ts",
  "src/config/masterdata.ts",
  "src/config/servers.ts",
  "src/i18n/routing.ts",
  "src/lib/route/registry.ts",
  "src/lib/route/static-paths.ts",
  "src/lib/seo/metadata.ts",
  "src/lib/seo/jsonld.ts",
  "src/lib/markdown/negotiate.ts",
  "src/lib/markdown/render.ts",
  "src/components/shell/ShellBootClient.tsx",
  "src/proxy.ts",
  "src/app/layout.tsx",
  "src/app/not-found.tsx",
  "src/app/[[...segments]]/page.tsx",
  "src/app/api/v1/markdown/route.ts",
  "src/app/robots.txt/route.ts",
  "src/app/sitemap.xml/route.ts",
  "src/app/sitemaps/[locale]/route.ts",
  "src/app/api/v1/meta/version/route.ts",
]);

const allowedProtocolUrls = [
  "https://schema.org",
  "http://www.sitemaps.org",
  "http://www.w3.org/2000/svg",
  "https://github.com",
];

// pinyin-pro carries a dictionary of about 1 MB: the masterdata build computes the readings, pages receive only those.
const allowedPinyinFiles = new Set([
  "src/lib/masterdata/build-guess-music.ts",
]);

const scannedExtensions = new Set([".ts", ".tsx", ".css"]);
const errors = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = resolve(dir, name);
    const stat = statSync(file);
    if (stat.isDirectory()) {
      if (name === "dist" || name === "node_modules" || name === ".astro" || name === ".next" || name === "out") continue;
      walk(file);
      continue;
    }
    if (!scannedExtensions.has(extname(file))) continue;
    checkFile(file);
  }
}

function toRepoPath(file) {
  return relative(root, file).replace(/\\/g, "/");
}

function checkFile(file) {
  const repoPath = toRepoPath(file);
  const source = readFileSync(file, "utf8");
  if (repoPath.startsWith("src/styles/") || repoPath.startsWith("src/components/") || repoPath.startsWith("src/server-pages/")) {
    const decoration = source.match(/\b(?:backdrop-blur[\w-]*|(?:group-)?hover:-?(?:scale|translate)-[\w-]+|glass(?:-selected)?)\b|backdrop-filter\s*:\s*blur\(/);
    if (decoration) errors.push(`${repoPath}: remove decorative effect ${decoration[0]}`);
  }
  if (repoPath.endsWith(".css")) {
    if (repoPath.startsWith("src/styles/")) checkLegacyTokens(repoPath, source);
    return;
  }

  if (!allowedPinyinFiles.has(repoPath)) {
    if (/["']pinyin-pro["']/.test(source)) {
      errors.push(`${repoPath}: pinyin-pro is build-time only; compute readings in the masterdata build.`);
    }
  }

  if (!allowedStorageFiles.has(repoPath)) {
    if (/\b(?:localStorage|sessionStorage)\b/.test(source)) {
      errors.push(`${repoPath}: direct localStorage/sessionStorage usage is forbidden; use safe-storage or settings store.`);
    }
  }

  if (!allowedFetchFiles.has(repoPath)) {
    if (/\bfetch\s*\(/.test(source)) {
      errors.push(`${repoPath}: direct fetch() usage is forbidden; use a domain client module.`);
    }
  }

  if (!allowedDomainFiles.has(repoPath)) {
    const urls = [...source.matchAll(/https?:\/\/[^\s"'`<>]+/g)].map((match) => match[0]);
    const forbiddenUrls = urls.filter((url) => !allowedProtocolUrls.some((allowed) => url.startsWith(allowed)));
    if (forbiddenUrls.length > 0) {
      errors.push(`${repoPath}: hardcoded URL/domain is forbidden outside config: ${forbiddenUrls.join(", ")}`);
    }
  }

  if (!allowedInternalRouteFiles.has(repoPath)) {
    checkInternalRouteLiterals(repoPath, source);
  }

  checkMuiImports(repoPath, source);
  checkLegacyTokens(repoPath, source);
}

const LEGACY_TOKEN = /--mn-(?:bg|paper|glass(?:-[a-z]+)?|surface(?:-strong)?|cream-deep|text(?:-muted)?|ink-soft|border|accent(?:-deep|-soft)?|rose|danger|mint(?:-deep|-soft)?|pink(?:-soft)?|cyan|amber|peach|yellow|orbit-[a-z]+|shadow(?:-stamp(?:-sm|-lg)?)?|panel-fill|overlay-shadow|radius-[a-z]+|dot-ink)\b/;
const LEGACY_CLASS = /(?:^|[\s"'`])(?:mn-paper|mn-glass|mn-card|mn-sticker|mn-stamp(?:-press(?:-lg)?)?|mn-focus|mn-system-section|mn-segmented|mn-stripes-cream|mn-texture-orbit|mn-orbit-[a-z]+)(?=[\s"'`])/;

function checkLegacyTokens(repoPath, source) {
  if (repoPath.startsWith("src/i18n/messages/") && !/\/(?:en-US|zh-CN|zh-TW|ja-JP|ko-KR)\.ts$/.test(repoPath)) return;
  const token = source.match(LEGACY_TOKEN) ?? source.match(/--md-(?:sys|ref)-[\w-]+|\b(?:with)?[Mm][Dd][13](?=[A-Z_/-]|\b)/);
  if (token) errors.push(`${repoPath}: outdated theme reference ${token[0]}. Use a descriptive name.`);
  const cls = source.match(LEGACY_CLASS);
  if (cls) errors.push(`${repoPath}: use the shared controls instead of ${cls[0].trim()}.`);
}

function checkMuiImports(repoPath, source) {
  if (/from\s+["']@mui\/material["']/.test(source)) {
    errors.push(`${repoPath}: import MUI components by path (@mui/material/Button), not from the @mui/material barrel.`);
  }
  if (/from\s+["']@mui\/icons-material/.test(source)) {
    errors.push(`${repoPath}: @mui/icons-material is not used; draw icons as line SVGs (see RouteGlyph).`);
  }
}

function checkInternalRouteLiterals(repoPath, source) {
  const literalMatches = [...source.matchAll(/(?<!@)["'](\/[a-z][a-z0-9\/-]*)["']/gi)];
  const templateMatches = [...source.matchAll(/`(\/[a-z][a-z0-9\/-]*(?:\$\{[^}]+\}[a-z0-9\/-]*)+)`/gi)];
  const forbidden = [
    ...literalMatches.map((match) => match[1]),
    ...templateMatches.map((match) => match[1]),
  ].filter((value) => !isAllowedInternalPathLiteral(value));

  if (forbidden.length > 0) {
    errors.push(`${repoPath}: hardcoded internal route path is forbidden; use route id helpers instead: ${[...new Set(forbidden)].join(", ")}`);
  }
}

function isAllowedInternalPathLiteral(value) {
  if (value.startsWith("/favicon")) return true;
  if (value.startsWith("/_astro") || value.startsWith("/_next")) return true;
  if (value.includes(".")) return true;
  return false;
}

walk(srcDir);

if (errors.length > 0) {
  console.error("[moenotes] architecture check failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log("[moenotes] architecture check passed.");
