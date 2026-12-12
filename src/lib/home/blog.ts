import { buildEnv } from "@/config/build-env";
import { blogSource } from "@/config/site";
import { buildFetch } from "@/lib/build/fetch";

interface BlogPost {
  title: string;
  url: string;
  published: string;
  body: string;
  anchor?: string;
}

export interface BlogFeed {
  homeUrl: string | null;
  posts: BlogPost[];
}

const POST_LIMIT = 4;
const MAX_FEED_BYTES = 1024 * 1024;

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

export function parseBlogFeed(data: unknown): BlogFeed | null {
  if (!data || typeof data !== "object" || !("items" in data) || !Array.isArray(data.items)) return null;
  const posts: BlogPost[] = [];
  for (const item of data.items) {
    const title = typeof item?.title === "string" ? item.title.trim() : "";
    const url = webUrl(item?.url);
    const published = publicationDate(item?.date_published);
    const body = typeof item?.content_text === "string" ? item.content_text.trim() : "";
    if (title && url && published) posts.push({ title, url, published, body });
  }
  return { homeUrl: "home_page_url" in data ? webUrl(data.home_page_url) : null, posts: newestFirst(posts) };
}

function newestFirst(posts: BlogPost[]): BlogPost[] {
  posts.sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const distinct = new Map<string, BlogPost>();
  for (const post of posts) if (!distinct.has(post.url)) distinct.set(post.url, post);
  return [...distinct.values()];
}

function parseIssues(data: unknown): BlogFeed | null {
  if (!Array.isArray(data)) return null;
  const posts: BlogPost[] = [];
  for (const issue of data) {
    if (!Number.isSafeInteger(issue?.number) || issue.number < 1 || issue.pull_request) continue;
    if (!Array.isArray(issue.labels) || !issue.labels.some((label: { name?: string } | null) => label?.name === "published")) continue;
    const title = typeof issue.title === "string" ? issue.title.trim() : "";
    const published = publicationDate(issue.created_at);
    if (!title || !published) continue;
    const body = typeof issue.body_text === "string" ? issue.body_text.trim() : "";
    posts.push({ title, published, body, url: blogSource.post(issue.number), anchor: `post-${issue.number}` });
  }
  return { homeUrl: blogSource.archive, posts: newestFirst(posts) };
}

async function requestFeed(url: string): Promise<BlogFeed | null> {
  const github = url === blogSource.issues;
  try {
    const response = await buildFetch(url, {
      cache: "no-store",
      headers: { accept: github ? "application/vnd.github.text+json" : "application/feed+json, application/json" },
      signal: AbortSignal.timeout(1500),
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
    return github ? parseIssues(data) : parseBlogFeed(data);
  } catch {
    return null;
  }
}

let cached: { url: string; expires: number; feed: Promise<BlogFeed | null> } | undefined;

export async function getBlogFeed(): Promise<BlogFeed | null> {
  const url = webUrl(buildEnv("MOENOTES_BLOG_FEED_URL") ?? blogSource.issues);
  if (!url) return null;
  if (cached?.url === url && cached.expires > Date.now()) return cached.feed;
  const feed = requestFeed(url);
  cached = { url, expires: Date.now() + 300_000, feed };
  const result = await feed;
  if (!result && cached.feed === feed) cached.expires = Date.now() + (url === blogSource.issues ? 90_000 : 30_000);
  return result;
}

export async function getHomeBlogFeed(): Promise<BlogFeed | null> {
  const feed = await getBlogFeed();
  return feed?.posts.length ? { ...feed, posts: feed.posts.slice(0, POST_LIMIT) } : null;
}
