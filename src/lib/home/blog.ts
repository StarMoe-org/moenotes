import { buildEnv } from "@/config/build-env";
import { DEFAULT_LOCALE, FALLBACK_LOCALE, PATH_PREFIX_LOCALE, SUPPORTED_LOCALES, type AppLocale } from "@/config/locales";
import { blogSource } from "@/config/site";
import { buildFetch } from "@/lib/build/fetch";

export interface BlogPost {
  id?: number;
  title: string;
  url: string;
  published: string;
  body: string;
  contentLocale?: AppLocale;
}

export interface BlogFeed {
  homeUrl: string | null;
  posts: BlogPost[];
}

interface LocalizedSection {
  title?: string;
  body: string;
}

interface RawBlogPost {
  id?: number;
  title: string;
  url: string;
  published: string;
  body: string;
  translations?: Partial<Record<AppLocale, LocalizedSection>>;
  localeOrder?: AppLocale[];
}

interface RawBlogFeed {
  homeUrl: string | null;
  posts: RawBlogPost[];
}

const POST_LIMIT = 4;
const MAX_FEED_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 3000;
const LOCALE_MARKER = /^\s*<!--\s*(?:locale|lang)\s*:\s*([a-zA-Z0-9_-]+)\s*-->\s*$/i;
const TRAILING_RULE = /^(?:---+|\*\*\*+|___+)\s*$/;
const H1_HEADING = /^#\s+(.+?)\s*#*\s*$/;

const LOCALE_LOOKUP = new Map<string, AppLocale>([
  ["zh", "zh-CN"],
  ["zh-hans", "zh-CN"],
  ["zh-sg", "zh-CN"],
  ["zh-hant", "zh-TW"],
  ["zh-hk", "zh-TW"],
  ["zh-mo", "zh-TW"],
  ...SUPPORTED_LOCALES.map((locale) => [locale.toLowerCase(), locale] as const),
  ...Object.entries(PATH_PREFIX_LOCALE).map(([prefix, locale]) => [prefix.toLowerCase(), locale] as const),
]);

function webUrl(value: unknown): string | null {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

function publicationDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const date = value.trim();
  if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/i.test(date) || !Number.isFinite(Date.parse(date))) return null;
  const day = date.slice(0, 10);
  return new Date(day).toISOString().startsWith(day) ? date : null;
}

export function normalizeBlogLocale(raw: string): AppLocale | null {
  return LOCALE_LOOKUP.get(raw.trim().toLowerCase().replace(/_/g, "-")) ?? null;
}

function localeFallbackOrder(locale: AppLocale): AppLocale[] {
  if (locale === "zh-CN") return ["zh-CN", "zh-TW", FALLBACK_LOCALE];
  if (locale === "zh-TW") return ["zh-TW", "zh-CN", FALLBACK_LOCALE];
  if (locale === FALLBACK_LOCALE) return [FALLBACK_LOCALE, DEFAULT_LOCALE];
  return [locale, FALLBACK_LOCALE, DEFAULT_LOCALE];
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim() === "") start += 1;
  while (end > start && lines[end - 1]!.trim() === "") end -= 1;
  return lines.slice(start, end);
}

function cleanSectionLines(lines: string[]): LocalizedSection {
  const trimmed = trimBlankLines(lines);
  while (trimmed.length > 0 && TRAILING_RULE.test(trimmed[trimmed.length - 1]!.trim())) {
    trimmed.pop();
    while (trimmed.length > 0 && trimmed[trimmed.length - 1]!.trim() === "") trimmed.pop();
  }
  const first = trimmed[0]?.match(H1_HEADING);
  if (first?.[1]) {
    const body = trimBlankLines(trimmed.slice(1)).join("\n");
    return { title: first[1].trim(), body };
  }
  return { body: trimmed.join("\n") };
}

function parseLocalizedSections(rawBody: string): { translations: Partial<Record<AppLocale, LocalizedSection>>; localeOrder: AppLocale[] } | null {
  const lines = rawBody.split(/\r?\n/);
  const buckets: Array<{ locale: AppLocale; lines: string[] }> = [];
  let active: { locale: AppLocale; lines: string[] } | null = null;
  let inFence = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      if (active) active.lines.push(line);
      continue;
    }
    const marker = !inFence ? line.match(LOCALE_MARKER) : null;
    if (marker?.[1]) {
      const locale = normalizeBlogLocale(marker[1]);
      if (locale) {
        active = { locale, lines: [] };
        buckets.push(active);
        continue;
      }
    }
    if (active) active.lines.push(line);
  }

  if (buckets.length === 0) return null;

  const translations: Partial<Record<AppLocale, LocalizedSection>> = {};
  const localeOrder: AppLocale[] = [];
  for (const bucket of buckets) {
    const section = cleanSectionLines(bucket.lines);
    if (!section.title && !section.body) continue;
    if (!translations[bucket.locale]) localeOrder.push(bucket.locale);
    translations[bucket.locale] = section;
  }
  return localeOrder.length > 0 ? { translations, localeOrder } : null;
}

function buildRawPost(post: { id?: number; title: string; url: string; published: string; body: string }): RawBlogPost {
  const localized = parseLocalizedSections(post.body);
  return localized ? { ...post, ...localized } : post;
}

function resolvePost(post: RawBlogPost, locale: AppLocale): BlogPost {
  if (!post.translations || !post.localeOrder?.length) {
    return {
      ...(post.id !== undefined ? { id: post.id } : {}),
      title: post.title,
      url: post.url,
      published: post.published,
      body: post.body,
    };
  }
  const candidates = [...localeFallbackOrder(locale), ...post.localeOrder];
  const matched = candidates.find((candidate) => Boolean(post.translations?.[candidate])) ?? post.localeOrder[0]!;
  const section = post.translations[matched]!;
  return {
    ...(post.id !== undefined ? { id: post.id } : {}),
    title: section.title || post.title,
    url: post.url,
    published: post.published,
    body: section.body,
    contentLocale: matched,
  };
}

function resolveFeed(raw: RawBlogFeed | null, locale: AppLocale): BlogFeed | null {
  if (!raw) return null;
  return {
    homeUrl: raw.homeUrl,
    posts: raw.posts.map((post) => resolvePost(post, locale)),
  };
}

function newestFirst(posts: RawBlogPost[]): RawBlogPost[] {
  posts.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const distinct = new Map<string, RawBlogPost>();
  for (const post of posts) if (!distinct.has(post.url)) distinct.set(post.url, post);
  return [...distinct.values()];
}

function parseRawBlogFeed(data: unknown): RawBlogFeed | null {
  if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items)) return null;
  const posts: RawBlogPost[] = [];
  for (const item of data.items) {
    const title = typeof item?.title === "string" ? item.title.trim() : "";
    const url = webUrl(item?.url);
    const published = publicationDate(item?.date_published);
    const rawBody = typeof item?.content_markdown === "string"
      ? item.content_markdown
      : typeof item?.content_text === "string"
        ? item.content_text
        : "";
    const body = rawBody.trim();
    if (title && url && published) posts.push(buildRawPost({ title, url, published, body }));
  }
  return { homeUrl: "home_page_url" in data ? webUrl(data.home_page_url) : null, posts: newestFirst(posts) };
}

export function parseBlogFeed(data: unknown, locale: AppLocale = DEFAULT_LOCALE): BlogFeed | null {
  return resolveFeed(parseRawBlogFeed(data), locale);
}

function parseRawIssues(data: unknown): RawBlogFeed | null {
  if (!Array.isArray(data)) return null;
  const posts: RawBlogPost[] = [];
  for (const issue of data) {
    if (!Number.isSafeInteger(issue?.number) || issue.number < 1 || issue.pull_request) continue;
    if (!Array.isArray(issue.labels) || !issue.labels.some((label: { name?: string } | null) => label?.name === "published")) continue;
    const title = typeof issue.title === "string" ? issue.title.trim() : "";
    const published = publicationDate(issue.created_at);
    if (!title || !published) continue;
    const rawBody = typeof issue.body === "string"
      ? issue.body
      : typeof issue.body_text === "string"
        ? issue.body_text
        : "";
    posts.push(buildRawPost({
      id: issue.number,
      title,
      published,
      body: rawBody.trim(),
      url: blogSource.post(issue.number),
    }));
  }
  return { homeUrl: blogSource.archive, posts: newestFirst(posts) };
}

async function requestFeed(url: string): Promise<RawBlogFeed | null> {
  const github = url === blogSource.issues;
  try {
    const response = await buildFetch(url, {
      cache: "no-store",
      headers: { accept: github ? "application/vnd.github+json" : "application/feed+json, application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.body) return null;
    if (!response.ok || Number(response.headers.get("content-length")) > MAX_FEED_BYTES) {
      await response.body.cancel();
      return null;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let json = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FEED_BYTES) {
        await reader.cancel();
        return null;
      }
      json += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(json + decoder.decode());
    return github ? parseRawIssues(data) : parseRawBlogFeed(data);
  } catch {
    return null;
  }
}

let cached: { url: string; expires: number; feed: Promise<RawBlogFeed | null> } | undefined;

async function getRawBlogFeed(): Promise<RawBlogFeed | null> {
  const url = webUrl(buildEnv("MOENOTES_BLOG_FEED_URL") ?? blogSource.issues);
  if (!url) return null;
  if (cached?.url === url && cached.expires > Date.now()) return cached.feed;
  const feed = requestFeed(url);
  cached = { url, expires: Date.now() + 300_000, feed };
  const result = await feed;
  if (!result && cached.feed === feed) cached.expires = Date.now() + (url === blogSource.issues ? 90_000 : 30_000);
  return result;
}

export async function getBlogFeed(locale: AppLocale = DEFAULT_LOCALE): Promise<BlogFeed | null> {
  return resolveFeed(await getRawBlogFeed(), locale);
}

export async function getBlogPost(id: number, locale: AppLocale = DEFAULT_LOCALE): Promise<BlogPost | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const feed = await getBlogFeed(locale);
  return feed?.posts.find((post) => post.id === id) ?? null;
}

export async function getHomeBlogFeed(locale: AppLocale = DEFAULT_LOCALE): Promise<BlogFeed | null> {
  const feed = await getBlogFeed(locale);
  return feed?.posts.length ? { ...feed, posts: feed.posts.slice(0, POST_LIMIT) } : null;
}

export function blogExcerpt(markdown: string, maxChars: number = 220): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const parts: string[] = [];
  let length = 0;
  let inFence = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !trimmed || /^(?:---+|\*\*\*+|___+)$/.test(trimmed)) continue;
    const clean = trimmed
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s?/, "")
      .replace(/^(?:[-*+]|\d+\.)\s+/, "")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) continue;
    parts.push(clean);
    length += clean.length + 1;
    if (length >= maxChars) break;
  }

  const joined = parts.join(" ").trim();
  return joined.length > maxChars ? `${joined.slice(0, maxChars).trimEnd()}…` : joined;
}
