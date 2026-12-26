import { DEFAULT_LOCALE } from "@/config/locales";
import { getBlogFeed } from "@/lib/home/blog";
import type { RouteStaticParamConfig } from "@/types/route";

/**
 * One detail page per blog post the feed publishes. The feed carries every post for every locale (the
 * locale only picks a translation), so the default locale's list names every id.
 */
export async function getBlogDetailParams(): Promise<RouteStaticParamConfig[]> {
  const feed = await getBlogFeed(DEFAULT_LOCALE);
  const ids = new Set<number>();
  for (const post of feed?.posts ?? []) {
    if (post.id !== undefined && Number.isSafeInteger(post.id) && post.id > 0) ids.add(post.id);
  }
  return [...ids].sort((a, b) => a - b).map((id) => ({ params: { id: String(id) } }));
}
