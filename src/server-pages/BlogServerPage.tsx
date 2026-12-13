import BlogContent, { blogExcerpt } from "@/components/blog/BlogContent";
import BlogPostList, { type BlogListItem } from "@/components/blog/BlogPostList";
import PageHeader from "@/components/shell/PageHeader";
import { HTML_LANG, type AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { getBlogFeed } from "@/lib/home/blog";

export default async function BlogServerPage({ locale }: { locale: AppLocale }) {
  const feed = await getBlogFeed(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const posts: BlogListItem[] = (feed?.posts ?? []).map((post) => {
    const lang = post.contentLocale && post.contentLocale !== locale ? HTML_LANG[post.contentLocale] : undefined;
    return {
      key: post.url,
      ...(post.anchor ? { anchor: post.anchor } : {}),
      url: post.url,
      title: post.title,
      published: post.published,
      publishedLabel: date.format(new Date(post.published.slice(0, 10))),
      excerpt: post.body ? blogExcerpt(post.body) : "",
      ...(lang ? { lang } : {}),
      content: post.body ? <BlogContent body={post.body} /> : null,
    };
  });

  return (
    <PageHeader locale={locale} titleKey="nav.blog">
      <div className="max-w-4xl space-y-4">
        {!posts.length && (
          <p className="paper p-4 text-sm text-muted" role="status">{t(locale, feed ? "blog.empty" : "blog.unavailable")}</p>
        )}
        {posts.length > 0 && (
          <BlogPostList
            posts={posts}
            labels={{
              original: t(locale, "blog.original"),
              readMore: t(locale, "blog.readMore"),
              collapse: t(locale, "blog.collapse"),
            }}
          />
        )}
        {feed?.homeUrl && posts.length > 0 && (
          <a className="button button-flat" href={feed.homeUrl} target="_blank" rel="noopener noreferrer">{t(locale, "blog.archive")}</a>
        )}
      </div>
    </PageHeader>
  );
}
