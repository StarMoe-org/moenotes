import { notFound } from "next/navigation";
import BlogContent from "@/components/blog/BlogContent";
import { Icon } from "@/components/shared/icons";
import BreadcrumbSync from "@/components/shell/BreadcrumbSync";
import PageHeader from "@/components/shell/PageHeader";
import { HTML_LANG, type AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { blogExcerpt, getBlogFeed, getBlogPost } from "@/lib/home/blog";
import { buildDynamicPath, getRoutePathById } from "@/lib/route/registry";

function postHref(id: number | undefined, fallbackUrl: string, locale: AppLocale): { href: string; external: boolean } {
  if (id === undefined) return { href: fallbackUrl, external: true };
  return {
    href: localizePath(buildDynamicPath(getRoutePathById("blog-detail"), { id: String(id) }), locale),
    external: false,
  };
}

export default async function BlogServerPage({ locale }: { locale: AppLocale }) {
  const feed = await getBlogFeed(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const posts = feed?.posts ?? [];

  return (
    <PageHeader locale={locale} titleKey="nav.blog">
      <div className="max-w-4xl space-y-4">
        {!posts.length && (
          <p className="paper p-4 text-sm text-muted" role="status">{t(locale, feed ? "blog.empty" : "blog.unavailable")}</p>
        )}
        {posts.map((post) => {
          const lang = post.contentLocale && post.contentLocale !== locale ? HTML_LANG[post.contentLocale] : undefined;
          const target = postHref(post.id, post.url, locale);
          const excerpt = post.body ? blogExcerpt(post.body) : "";
          const linkAttrs = target.external ? { target: "_blank" as const, rel: "noopener noreferrer" } : {};

          return (
            <article key={post.url} lang={lang} className="paper p-4 [overflow-wrap:anywhere] sm:p-6">
              <h2 className="text-subtitle">
                <a className="hover:text-primary hover:underline" href={target.href} {...linkAttrs}>
                  {post.title}
                </a>
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 text-caption text-muted">
                <time dateTime={post.published}>{date.format(new Date(post.published.slice(0, 10)))}</time>
                <a className="text-primary hover:underline" href={target.href} {...linkAttrs}>
                  {target.external ? t(locale, "blog.original") : t(locale, "blog.readMore")}
                </a>
              </div>
              {excerpt && (
                <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted">{excerpt}</p>
              )}
            </article>
          );
        })}
        {feed?.homeUrl && posts.length > 0 && (
          <a className="button button-flat" href={feed.homeUrl} target="_blank" rel="noopener noreferrer">{t(locale, "blog.archive")}</a>
        )}
      </div>
    </PageHeader>
  );
}

export async function BlogDetailServerPage({
  locale,
  pathname,
  paramId,
}: {
  locale: AppLocale;
  pathname: string;
  paramId: string;
}) {
  const postId = Number(paramId);
  const post = await getBlogPost(postId, locale);
  if (!post) notFound();

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const lang = post.contentLocale && post.contentLocale !== locale ? HTML_LANG[post.contentLocale] : undefined;
  const blogListHref = localizePath(getRoutePathById("blog"), locale);

  return (
    <>
      <BreadcrumbSync locale={locale} pathname={pathname} detail={{ label: post.title }} />
      <div className="max-w-4xl space-y-4">
        <article lang={lang} className="paper p-4 [overflow-wrap:anywhere] sm:p-6">
          <h1 className="text-xl font-medium leading-7 text-ink">{post.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 text-caption text-muted">
            <time dateTime={post.published}>{date.format(new Date(post.published.slice(0, 10)))}</time>
            <a className="text-primary hover:underline" href={post.url} target="_blank" rel="noopener noreferrer">
              {t(locale, "blog.original")}
            </a>
          </div>
          {post.body && <BlogContent body={post.body} />}
        </article>
        <div>
          <a className="button button-flat" href={blogListHref}>
            <Icon name="chevronLeft" />
            <span>{t(locale, "blog.backToList")}</span>
          </a>
        </div>
      </div>
    </>
  );
}
