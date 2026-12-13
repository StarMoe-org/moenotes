import SectionHeading, { SectionLink } from "@/components/shared/SectionHeading";
import { HTML_LANG, type AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import type { BlogFeed } from "@/lib/home/blog";
import { buildDynamicPath, getRoutePathById } from "@/lib/route/registry";

export default function HomeBlog({ locale, feed }: { locale: AppLocale; feed: BlogFeed }) {
  const blogPath = localizePath(getRoutePathById("blog"), locale);
  const blogDetailPattern = getRoutePathById("blog-detail");
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <section aria-labelledby="home-blog">
      <SectionHeading id="home-blog" title={t(locale, "home.layout.modules.blog")}>
        <SectionLink href={blogPath} label={t(locale, "home.viewAll")} />
      </SectionHeading>
      <ul className="paper divide-y divide-divider">
        {feed.posts.map((post) => {
          const href = post.id !== undefined
            ? localizePath(buildDynamicPath(blogDetailPattern, { id: String(post.id) }), locale)
            : post.url;
          const external = post.id === undefined;
          return (
            <li key={post.url}>
              <a
                href={href}
                {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="interactive flex min-h-12 items-center gap-3 px-4 py-2 text-sm text-ink hover:text-primary"
              >
                <time dateTime={post.published} className="shrink-0 text-caption tabular-nums text-muted">
                  {date.format(new Date(post.published.slice(0, 10)))}
                </time>
                <span
                  lang={post.contentLocale && post.contentLocale !== locale ? HTML_LANG[post.contentLocale] : undefined}
                  className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]"
                >
                  {post.title}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
