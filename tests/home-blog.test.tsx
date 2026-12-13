import { describe, expect, setSystemTime, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import HomeBlog from "../src/components/home/HomeBlog";
import HomeLayoutEditor from "../src/components/home/HomeLayoutEditor";
import HomeUpdates from "../src/components/home/HomeUpdates";
import { setBuildFetchTransportForTests } from "../src/lib/build/fetch";
import { blogSource } from "../src/config/site";
import { getBlogFeed, getBlogPost, getHomeBlogFeed, normalizeBlogLocale, parseBlogFeed } from "../src/lib/home/blog";
import BlogServerPage, { BlogDetailServerPage } from "../src/server-pages/BlogServerPage";
import { defaultHomeLayout, homeModuleRows, moveHomeModule, normalizeHomeLayout, toggleHomeModule } from "../src/lib/home/layout";
import type { RewardEntrySummary } from "../src/lib/rewards/data";

function post(id: number) {
  return { title: `Post ${id}`, url: `https://blog.example/posts/${id}`, date_published: `2026-04-0${id}T08:00:00+08:00` };
}

const feed = { home_page_url: "https://blog.example/", items: [1, 3, 2, 5, 4].map(post) };

describe("home blog", () => {
  test("keeps distinct posts in publication order across time zones", () => {
    const parsed = parseBlogFeed({
      ...feed,
      items: [...feed.items, { ...post(3), title: " Recent ", date_published: "2026-04-04T23:00:00-07:00" }],
    });
    expect(parsed?.posts.map((item) => item.title)).toEqual(["Recent", "Post 5", "Post 4", "Post 2", "Post 1"]);
    expect(parsed?.homeUrl).toBe(feed.home_page_url);
    const html = renderToStaticMarkup(<HomeBlog locale="en-US" feed={parsed!} />);
    expect(html).toContain('href="/en/blog"');
    expect(html).toContain('href="https://blog.example/posts/3"');
    expect(html).toContain("Apr 4, 2026");
  });

  test("skips invalid titles, dates and links without adding placeholders", () => {
    const items = [null, {}, { ...post(1), title: " " }, { ...post(2), date_published: "2026-02-30" },
      { ...post(2), date_published: "yesterday" }, { ...post(2), url: "javascript:void(0)" },
      { ...post(3), url: "//invalid.example" }, { ...post(4), url: "https://a:b@blog.example/" }];
    for (const data of [null, {}, { items: null }]) expect(parseBlogFeed(data)).toBeNull();
    expect(parseBlogFeed({ items })?.posts).toEqual([]);
    const parsed = parseBlogFeed({ home_page_url: "data:,bad", items: [...items, { ...post(5), title: "<em>Title</em>" }] });
    expect(parsed?.homeUrl).toBeNull();
    const html = renderToStaticMarkup(<HomeBlog locale="en-US" feed={parsed!} />);
    expect(html).toContain("&lt;em&gt;Title&lt;/em&gt;");
    expect(html).toContain('href="/en/blog"');
  });

  test("shares the repository feed, renders a preview list on /blog and full markdown on /blog/:id", async () => {
    const previous = process.env.MOENOTES_BLOG_FEED_URL;
    const now = Date.now();
    const calls: string[] = [];
    const issue = (number: number) => ({
      number, title: `Article ${number}`, labels: [{ name: "published" }], created_at: post(number).date_published,
      body: "First line\n\n## Section\n\n1. One\n2. **Two**\n\n[Safe](https://bdon.moe) [Bad](javascript:alert(1))\n\n<script>not HTML</script>",
      html_url: "https://example.org/other",
    });
    let issues: unknown[] = [
      ...[2, 1, 3, 5, 4].map(issue), { ...issue(6), labels: [] }, { ...issue(7), pull_request: {} },
      null, issue(-1), { ...issue(8), title: " " }, { ...issue(9), created_at: "invalid" },
    ];
    try {
      delete process.env.MOENOTES_BLOG_FEED_URL;
      setSystemTime(now);
      setBuildFetchTransportForTests(async (input, init) => {
        calls.push(String(input), new Headers(init?.headers).get("accept") ?? "");
        return Response.json(issues);
      });
      const [blog, home] = await Promise.all([getBlogFeed("en-US"), getHomeBlogFeed("ja-JP")]);
      expect(calls).toEqual([blogSource.issues, "application/vnd.github+json"]);
      expect(blog?.posts).toHaveLength(5);
      expect(home?.posts.map((entry) => entry.title)).toEqual(["Article 5", "Article 4", "Article 3", "Article 2"]);
      const html = renderToStaticMarkup(<HomeBlog locale="ja-JP" feed={home!} />);
      expect(html).toContain('href="/ja/blog/5"');
      expect(html).not.toContain("Article 1");

      const listPage = renderToStaticMarkup(await BlogServerPage({ locale: "en-US" }));
      expect(listPage).toContain('href="/en/blog/5"');
      expect(listPage).toContain("Read more");
      expect(listPage).toContain("Article 1");
      expect(listPage).not.toContain("<ol");
      expect(listPage).not.toContain("example.org/other");

      expect((await getBlogPost(5, "en-US"))?.title).toBe("Article 5");
      expect(await getBlogPost(999, "en-US")).toBeNull();
      const detailPage = renderToStaticMarkup(await BlogDetailServerPage({ locale: "en-US", pathname: "/blog/5", paramId: "5" }));
      expect(detailPage).toContain("<h1");
      expect(detailPage).toContain("Article 5");
      expect(detailPage).toContain(`href="${blogSource.post(5)}"`);
      expect(detailPage).toContain('href="/en/blog"');
      expect(detailPage).toContain("<h3");
      expect(detailPage).toContain("<ol");
      expect(detailPage).toContain("<strong");
      expect(detailPage).toContain('href="https://bdon.moe/"');
      expect(detailPage).not.toContain('href="javascript:alert(1)"');
      expect(detailPage).toContain("&lt;script&gt;not HTML&lt;/script&gt;");

      issues = [];
      setSystemTime(now + 301_000);
      expect(await getHomeBlogFeed("en-US")).toBeNull();
      expect(renderToStaticMarkup(await BlogServerPage({ locale: "en-US" }))).toContain("No posts yet.");
      setBuildFetchTransportForTests(async () => new Response(null, { status: 503 }));
      setSystemTime(now + 602_000);
      expect(renderToStaticMarkup(await BlogServerPage({ locale: "en-US" }))).toContain("Please try again later.");
    } finally {
      setSystemTime();
      if (previous === undefined) delete process.env.MOENOTES_BLOG_FEED_URL;
      else process.env.MOENOTES_BLOG_FEED_URL = previous;
      setBuildFetchTransportForTests(undefined);
    }
  });

  test("resolves multilingual issue sections per locale, shares one fetch and applies fallback rules", async () => {
    const previous = process.env.MOENOTES_BLOG_FEED_URL;
    const now = Date.now() + 900_000;
    let fetches = 0;
    const multilingualBody = [
      "<!-- locale:zh-CN -->",
      "# 简体标题",
      "",
      "简体正文。",
      "",
      "---",
      "",
      "<!-- locale:zh-TW -->",
      "# 繁體標題",
      "",
      "繁體正文。",
      "",
      "---",
      "",
      "<!-- locale:en -->",
      "# English Title",
      "",
      "## Section I",
      "",
      "English paragraph.",
      "",
      "1. First item",
      "2. Second item",
      "",
      "**Signature**",
      "",
      "---",
      "",
      "<!-- lang:ja -->",
      "# 日本語タイトル",
      "",
      "日本語本文。",
    ].join("\n");

    const zhOnlyBody = [
      "<!-- locale:zh -->",
      "# 仅简体文章",
      "",
      "只有简体中文。",
    ].join("\n");

    try {
      delete process.env.MOENOTES_BLOG_FEED_URL;
      setSystemTime(now);
      setBuildFetchTransportForTests(async () => {
        fetches += 1;
        return Response.json([
          {
            number: 1,
            title: "Fallback Issue Title",
            labels: [{ name: "published" }],
            created_at: "2026-12-13T14:00:00Z",
            body: multilingualBody,
          },
          {
            number: 2,
            title: "Fallback Second Title",
            labels: [{ name: "published" }],
            created_at: "2026-12-12T14:00:00Z",
            body: zhOnlyBody,
          },
        ]);
      });

      expect(normalizeBlogLocale("zh")).toBe("zh-CN");
      expect(normalizeBlogLocale("ZH_TW")).toBe("zh-TW");
      expect(normalizeBlogLocale("en")).toBe("en-US");
      expect(normalizeBlogLocale("ja-JP")).toBe("ja-JP");
      expect(normalizeBlogLocale("ko")).toBe("ko-KR");
      expect(normalizeBlogLocale("unknown-xx")).toBeNull();

      const zhFeed = await getBlogFeed("zh-CN");
      const twFeed = await getBlogFeed("zh-TW");
      const enFeed = await getBlogFeed("en-US");
      const jaFeed = await getBlogFeed("ja-JP");
      const koFeed = await getBlogFeed("ko-KR");
      const frFeed = await getBlogFeed("fr-FR");

      expect(fetches).toBe(1);
      expect(zhFeed?.posts[0]?.title).toBe("简体标题");
      expect(zhFeed?.posts[0]?.body).toBe("简体正文。");
      expect(zhFeed?.posts[0]?.contentLocale).toBe("zh-CN");
      expect(twFeed?.posts[0]?.title).toBe("繁體標題");
      expect(enFeed?.posts[0]?.title).toBe("English Title");
      expect(enFeed?.posts[0]?.body).not.toContain("# English Title");
      expect(enFeed?.posts[0]?.body).not.toContain("---");
      expect(jaFeed?.posts[0]?.title).toBe("日本語タイトル");
      expect(koFeed?.posts[0]?.title).toBe("English Title");
      expect(koFeed?.posts[0]?.contentLocale).toBe("en-US");
      expect(frFeed?.posts[0]?.title).toBe("English Title");
      expect(frFeed?.posts[0]?.contentLocale).toBe("en-US");
      expect(twFeed?.posts[1]?.title).toBe("仅简体文章");
      expect(twFeed?.posts[1]?.contentLocale).toBe("zh-CN");

      const frDetailHtml = renderToStaticMarkup(await BlogDetailServerPage({ locale: "fr-FR", pathname: "/blog/1", paramId: "1" }));
      expect(frDetailHtml).toContain('lang="en-US"');
      expect(frDetailHtml).toContain("English Title");
      expect(frDetailHtml).toContain("<h3");
      expect(frDetailHtml).toContain("Section I");
      expect(frDetailHtml).toContain("<ol");
      expect(frDetailHtml).toContain("Signature");
      expect(frDetailHtml).not.toContain("简体标题");
      expect(frDetailHtml).not.toContain("<hr");
    } finally {
      setSystemTime();
      if (previous === undefined) delete process.env.MOENOTES_BLOG_FEED_URL;
      else process.env.MOENOTES_BLOG_FEED_URL = previous;
      setBuildFetchTransportForTests(undefined);
    }
  });

  test("supports a JSON Feed override, coalesces requests and tolerates unavailable or oversized feeds", async () => {
    const previous = process.env.MOENOTES_BLOG_FEED_URL;
    const calls: string[] = [];
    const items = [...feed.items];
    const now = Date.now() + 1_800_000;
    let signal: AbortSignal | null | undefined;
    try {
      setSystemTime(now);
      setBuildFetchTransportForTests(async (input, init) => {
        calls.push(String(input));
        signal = init?.signal;
        switch (new URL(String(input)).pathname) {
          case "/failed": return new Response("", { status: 502 });
          case "/invalid": return new Response("not JSON");
          case "/large": return Response.json({ ...feed, padding: " ".repeat(1024 * 1024) });
          case "/timeout": throw new DOMException("Timed out", "TimeoutError");
          default: return Response.json({ items });
        }
      });
      process.env.MOENOTES_BLOG_FEED_URL = "file:///feed.json";
      expect(await getHomeBlogFeed()).toBeNull();
      expect(calls).toHaveLength(0);
      process.env.MOENOTES_BLOG_FEED_URL = "https://blog.example/feed.json";
      const [one, two] = await Promise.all([getHomeBlogFeed(), getHomeBlogFeed()]);
      expect(one?.posts).toHaveLength(4);
      expect(two).toEqual(one);
      expect((await getBlogFeed())?.posts).toHaveLength(5);
      items.push(post(6));
      setSystemTime(now + 299_000);
      expect(await getHomeBlogFeed()).toEqual(one);
      expect(calls).toEqual(["https://blog.example/feed.json"]);
      expect(signal).toBeInstanceOf(AbortSignal);
      setSystemTime(now + 301_000);
      expect((await getHomeBlogFeed())?.posts[0]?.title).toBe("Post 6");
      expect(calls).toHaveLength(2);
      for (const path of ["failed", "invalid", "large", "timeout"]) {
        process.env.MOENOTES_BLOG_FEED_URL = `https://blog.example/${path}`;
        expect(await getHomeBlogFeed()).toBeNull();
      }
    } finally {
      setSystemTime();
      if (previous === undefined) delete process.env.MOENOTES_BLOG_FEED_URL;
      else process.env.MOENOTES_BLOG_FEED_URL = previous;
      setBuildFetchTransportForTests(undefined);
    }
  });
});

function homeMarkup(withBlog: boolean) {
  const rewards: RewardEntrySummary[] = [1, 2, 3, 4].map((id) => ({
    id, slug: `mission-${id}`, kind: "mission", title: `Reward ${id}`, bannerUrl: "", startAt: "", endAt: "", highlights: [], searchText: "",
  }));
  const value = { rewards, latestMusic: [], latestCards: [], latestSupportCards: [] };
  return renderToStaticMarkup(
    <HomeLayoutEditor locale="en-US" servers={["en"]} announcement={null} modules={{
      now: "Now", event: "Event", birthdays: "Birthdays", music: "Music", cards: "Cards", shortcuts: "Browse",
      blog: withBlog ? <HomeBlog locale="en-US" feed={parseBlogFeed(feed)!} /> : null,
      rewards: <HomeUpdates locale="en-US" home={{ servers: ["en"], value }} module="rewards" />,
    }} />,
  );
}

describe("home module layout", () => {
  test("shows three rewards beside the birthday and blog stack, and two with a link to the rest without it", () => {
    const full = homeMarkup(true);
    expect(full).toContain('data-home-module="blog"');
    expect(full).toContain("row-span-2");
    expect(full).toContain("Reward 3");
    expect(full).not.toContain("Reward 4");
    const compact = homeMarkup(false);
    expect(compact).not.toContain('data-home-module="blog"');
    expect(compact).not.toContain("row-span-2");
    expect(compact).toContain("Reward 2");
    expect(compact).not.toContain("Reward 3");
    expect(compact).toContain("View all");
  });

  test("retains old preferences, moves across an unavailable module and respects the edited order", () => {
    const layout = normalizeHomeLayout({ order: ["cards", "now", "event", "birthdays", "rewards", "music", "shortcuts"], hidden: ["cards"] });
    expect(layout.hidden).toEqual(["cards"]);
    const available = layout.order.filter((id) => id !== "blog");
    const moved = moveHomeModule(layout, "music", -1, available);
    expect(moved.order).toEqual(["cards", "now", "event", "birthdays", "music", "blog", "rewards", "shortcuts"]);
    expect(homeModuleRows(moved.order).flat()).toEqual(moved.order);
    const hidden = toggleHomeModule(defaultHomeLayout(), "blog");
    expect(homeModuleRows(hidden.order.filter((id) => !hidden.hidden.includes(id)))[1]).toEqual(["birthdays", "rewards"]);
    expect(homeModuleRows(defaultHomeLayout().order)[1]).toEqual(["birthdays", "rewards", "blog"]);
  });
});
