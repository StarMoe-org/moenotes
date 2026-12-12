import PageHeader from "@/components/shell/PageHeader";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { getBlogFeed } from "@/lib/home/blog";

export default async function BlogServerPage({ locale }: { locale: AppLocale }) {
  const feed = await getBlogFeed();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <PageHeader locale={locale} titleKey="nav.blog">
      <div className="max-w-4xl space-y-4">
        {!feed?.posts.length && (
          <p className="paper p-4 text-sm text-muted" role="status">{t(locale, feed ? "blog.empty" : "blog.unavailable")}</p>
        )}
        {feed?.posts.map((post) => (
          <article id={post.anchor} key={post.url} className="paper scroll-mt-24 p-4 [overflow-wrap:anywhere] sm:p-6">
            <h2 className="text-subtitle">
              <a className="hover:text-primary hover:underline" href={post.anchor ? `#${post.anchor}` : post.url}>{post.title}</a>
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 text-caption text-muted">
              <time dateTime={post.published}>{date.format(new Date(post.published.slice(0, 10)))}</time>
              {post.body && <a className="text-primary hover:underline" href={post.url}>{t(locale, "blog.original")}</a>}
            </div>
            {post.body && <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{post.body}</p>}
          </article>
        ))}
        {feed?.homeUrl && feed.posts.length > 0 && (
          <a className="button button-flat" href={feed.homeUrl}>{t(locale, "blog.archive")}</a>
        )}
      </div>
    </PageHeader>
  );
}
