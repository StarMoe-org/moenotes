import { assetConfig } from "@/config/assets";
import type { AppLocale } from "@/config/locales";
import { ASSET_LANGUAGES as SERVER_ASSET_LANGUAGES, ASSET_LOCALE_ROUTES, GAME_SERVER_PROFILES, GAME_SERVERS, type AssetLanguage, type AssetLocale, type GameServer } from "@/config/servers";
import { masterTextFieldOrder, type MasterTextField } from "@/lib/masterdata/localize-text";

const assetLocaleByField: Readonly<Record<MasterTextField, AssetLocale>> = {
  simplifiedChinese: "zh-cn",
  traditionalChinese: "zh-tw",
  japanese: "ja-jp",
  english: "en-us",
  korean: "ko-kr",
};

export function assetLocale(locale: AppLocale): AssetLocale {
  return assetLocaleByField[masterTextFieldOrder(locale)[0]!];
}

export const ASSET_LANGUAGES: readonly AssetLanguage[] = SERVER_ASSET_LANGUAGES;

export function assetLanguage(locale: AppLocale): AssetLanguage {
  return ASSET_LOCALE_ROUTES[assetLocale(locale)].language;
}

/** Every asset-server language code in the locale's text fallback order (the order localizeMasterText reads). */
export function assetLanguageOrder(locale: AppLocale): AssetLanguage[] {
  return masterTextFieldOrder(locale).map((field) => ASSET_LOCALE_ROUTES[assetLocaleByField[field]].language);
}

/** Images have public aliases; other files use the source's region and native language. */
export function releaseFileUrl(key: string, fileName: string, locale: AppLocale): string {
  const alias = assetLocale(locale);
  const source = ASSET_LOCALE_ROUTES[alias];
  const image = assetConfig.localePaths && /\.(webp|png)$/i.test(fileName);
  const prefix = image ? `/${alias}` : `${assetConfig.releaseRoot ? regionPrefix(source.server) : ""}/${source.language}`;
  const segments = key ? [...key.split("/"), fileName] : [fileName];
  if (assetConfig.releaseRoot && segments.some(segment => !segment || segment === "." || segment === "..")) return "";
  return `${assetConfig.api}${prefix}/${segments.map(encodeURIComponent).join("/")}`;
}

/** Path prefix of a server's files: none for the default region, `/{region}` for the others. */
function regionPrefix(server: GameServer): string {
  const region = GAME_SERVER_PROFILES[server].assetRegion;
  return region === assetConfig.region ? "" : `/${encodeURIComponent(region)}`;
}

function isAssetLanguage(value: string | undefined): value is AssetLanguage {
  return ASSET_LANGUAGES.includes(value as AssetLanguage);
}

const nativeLocales = Object.keys(ASSET_LOCALE_ROUTES) as AssetLocale[];

function staticServerUrl(url: string, rest: string, server: GameServer): string {
  // "en" can be the region or TW's media alias. Only strip a region in front of a known language.
  const [first, second] = rest.split("/", 2);
  if (first && first !== assetConfig.region && serverOfAssetRegion(first) && isAssetLanguage(second)) {
    rest = rest.slice(first.length + 1);
  }
  const slash = rest.indexOf("/");
  if (slash < 0) return url;
  const code = rest.slice(0, slash);
  const suffix = rest.slice(slash);
  if (suffix.startsWith("Live/MusicScore/", 1)) {
    // Canonical score routes are published once per region without cross-locale shared fan-out.
    return server === "jp" ? `${assetConfig.api}/jp/ja${suffix}` : `${assetConfig.api}/zh-Hans${suffix}`;
  }
  const alias = nativeLocales.find((locale) => locale === code);
  const language = alias ? ASSET_LOCALE_ROUTES[alias].language : code;
  if (!isAssetLanguage(language)) return url;
  const native = nativeLocales.find((locale) => {
    const source = ASSET_LOCALE_ROUTES[locale];
    return source.server === server && source.language === language;
  }) ?? nativeLocales.find((locale) => ASSET_LOCALE_ROUTES[locale].server === server)!;
  if (alias) return `${assetConfig.api}/${native}${suffix}`;
  const shared = /^\/(?:Image\/Jacket|Cri)\//.test(suffix) || /\.(?:m4a|mp4|ogg|wav|webm)(?:[?#]|$)/i.test(suffix);
  const published = shared && server !== "jp" ? language : ASSET_LOCALE_ROUTES[native].language;
  return `${assetConfig.api}${regionPrefix(server)}/${published}${suffix}`;
}

export function serverAssetUrl(url: string, server: GameServer): string {
  const root = `${assetConfig.api}/`;
  if (!url.startsWith(root)) return url;
  const rest = url.slice(root.length);
  if (assetConfig.releaseRoot) return staticServerUrl(url, rest, server);
  const slash = rest.indexOf("/");
  const language = rest.slice(0, slash);
  if (slash < 0) return url;
  if (Object.hasOwn(ASSET_LOCALE_ROUTES, language)) {
    const source = ASSET_LOCALE_ROUTES[language as AssetLocale];
    if (source.server === server) return url;
    if (server === "jp") return `${root}ja-jp${rest.slice(slash)}`;
    // An explicit server override must keep its own catalog, even when the UI language differs.
    return `${assetConfig.api}${regionPrefix(server)}/${source.language}${rest.slice(slash)}`;
  }
  if (!isAssetLanguage(language)) return url;

  // `en` is both a region and a language. Keep the language after the region exactly once.
  if (serverOfAssetRegion(language)) {
    const parts = rest.split("/");
    if (isAssetLanguage(parts[1])) {
      let index = 1;
      while (parts[index] === language && isAssetLanguage(parts[index + 1])) index++;
      return index === 1 ? url : `${root}${language}/${parts.slice(index).join("/")}`;
    }
  }

  const { assetLanguages } = GAME_SERVER_PROFILES[server];
  const published = assetLanguages.includes(language) ? language : assetLanguages[0]!;
  return `${assetConfig.api}${regionPrefix(server)}/${published}${rest.slice(slash)}`;
}

/** The server whose catalog an asset service region is. */
export function serverOfAssetRegion(region: string | undefined): GameServer | undefined {
  return GAME_SERVERS.find((server) => GAME_SERVER_PROFILES[server].assetRegion === region);
}

/** Whether serverAssetUrl changes nothing for `server` (the default region publishing every language). */
function isDefaultCatalog(server: GameServer): boolean {
  const profile = GAME_SERVER_PROFILES[server];
  return !assetConfig.localePaths && profile.assetRegion === assetConfig.region && ASSET_LANGUAGES.every((language) => profile.assetLanguages.includes(language));
}

/** A fetch that requests release URLs from `server`'s catalog (story tables of a server's ADV). */
export function serverReleaseFetcher(server: GameServer, fetcher: typeof fetch = globalThis.fetch): typeof fetch {
  if (isDefaultCatalog(server)) return fetcher;
  return ((input: Request | string | URL, init?: RequestInit) => fetcher(typeof input === "string" ? serverAssetUrl(input, server) : input, init)) as typeof fetch;
}

/** A copy of plain data (a parsed story script) with every release URL in it moved to `server`'s catalog. */
export function moveReleaseUrls<T>(value: T, server: GameServer): T {
  if (isDefaultCatalog(server)) return value;
  const move = (item: unknown): unknown => {
    if (typeof item === "string") return serverAssetUrl(item, server);
    if (Array.isArray(item)) return item.map(move);
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, move(entry)]));
    return item;
  };
  return move(value) as T;
}

/** Every path prefix under which the service publishes files (`{api}/{language}`, `{api}/{region}/{language}`). */
export function releaseFilePrefixes(): string[] {
  const prefixes = new Set(Object.keys(ASSET_LOCALE_ROUTES).map((locale) => `${assetConfig.api}/${locale}`));
  for (const server of GAME_SERVERS) {
    for (const language of GAME_SERVER_PROFILES[server].assetLanguages) prefixes.add(`${assetConfig.api}${regionPrefix(server)}/${language}`);
  }
  return [...prefixes];
}

export class ReleaseRequestError extends Error {
  constructor(readonly status: number, url: string) {
    super(`Release request failed (HTTP ${status}): ${url}`);
  }
}

/** Server errors and rate limits are retried. */
async function fetchRelease(url: string, fetcher: typeof fetch): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    let response: Response | undefined;
    try {
      response = await fetcher(url);
    } catch (error) {
      if (attempt >= 4) throw error;
    }
    if (response?.ok) return response;
    if (response && ((response.status < 500 && response.status !== 429) || attempt >= 4)) {
      throw new ReleaseRequestError(response.status, url);
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 500));
  }
}

/** Published JSON (story tables). */
export async function fetchReleaseJson<T>(url: string, fetcher: typeof fetch): Promise<T> {
  return (await fetchRelease(url, fetcher)).json() as Promise<T>;
}

/** Published file bytes (music charts, PNG jackets). */
export async function fetchReleaseBytes(url: string, fetcher: typeof fetch): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await fetchRelease(url, fetcher)).arrayBuffer());
}
