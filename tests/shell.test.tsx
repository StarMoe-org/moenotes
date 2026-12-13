import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import Sidebar from "../src/components/shell/Sidebar";
import CommandPalette from "../src/components/shell/CommandPalette";
import KeyboardShortcutsHelp from "../src/components/shell/KeyboardShortcutsHelp";
import SettingsDrawer from "../src/components/shell/SettingsDrawer";
import TopAppBar from "../src/components/shell/TopAppBar";
import RouteGlyph from "../src/components/shared/RouteGlyph";
import AboutServerPage from "../src/server-pages/AboutServerPage";
import { localizePath } from "../src/i18n/routing";
import { buildHeaderCrumbs } from "../src/lib/route/header-crumbs";
import { getAllRoutes, getNavChildren, getNavigationGroups } from "../src/lib/route/registry";
import { t } from "../src/i18n";
import type { AppRoute } from "../src/types/route";

describe("site navigation", () => {
  test("breadcrumbs offer sibling pages, and a group landing ends with a page picker", () => {
    const cards = buildHeaderCrumbs("/cards", "en-US");
    expect(cards.map((crumb) => crumb.id)).toEqual(["database", "cards"]);
    expect(cards[0]!.groupMenu).toBe(true);
    expect(cards[1]!.current).toBe(true);
    expect(cards[1]!.options.find((option) => option.current)?.label).toBe("Cards");

    const landing = buildHeaderCrumbs("/database", "en-US");
    expect(landing.at(-1)!.picker).toBe(true);
    expect(landing.at(-1)!.current).toBe(false);
    expect(landing.at(-1)!.options.length).toBeGreaterThan(0);
    expect(landing.at(-2)!.current).toBe(true);
    // The picker is named by its visible text, not an icon.
    expect(renderToString(<TopAppBar locale="en-US" homeHref="/en" crumbs={landing} />)).toContain(">Choose a page<");
  });

  test("the top app bar renders the trail, localized labels and the actions", () => {
    const html = renderToString(<TopAppBar locale="ja-JP" homeHref="/ja" crumbs={buildHeaderCrumbs("/cards", "ja-JP")} />);
    expect(html).toContain("mn-top-app-bar");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="パンくずリスト"');
    expect(html).toContain(`aria-label="${t("ja-JP", "shell.searchPlaceholder")}"`);
    expect(html.replace(/<[^>]*>/g, "")).not.toContain(t("ja-JP", "shell.searchPlaceholder"));
    expect(html).not.toContain("<kbd");
    expect(html).not.toContain("Ctrl K");
    expect(html).not.toContain("Select subpage");
    // Server render (no viewport): the modal drawer's state, closed — never "Close sidebar" on first paint.
    expect(html).toContain('aria-label="サイドバーを開く"');
    expect(html.match(/aria-label="パンくずリスト"/g)).toHaveLength(1);
    expect(renderToString(<TopAppBar locale="en-US" homeHref="/en" crumbs={[]} />)).not.toContain('aria-label="Breadcrumbs"');
  });

  test("the app bar uses the site name as the localized home link, not the drawer label", () => {
    for (const path of ["/", "/about"]) {
      const html = renderToString(<TopAppBar locale="zh-CN" homeHref="/" crumbs={buildHeaderCrumbs(path, "zh-CN")} />);
      expect(html).toMatch(/<a href="\/"[^>]*>Moenotes<\/a>/);
      expect(html).not.toContain(`>${t("zh-CN", "nav.home")}<`);
    }
    const sidebar = renderToString(<Sidebar locale="zh-CN" pathname="/" />);
    expect(sidebar).toContain(`>${t("zh-CN", "nav.home")}<`);
  });

  test("the blog immediately follows home and stays selected in each locale", () => {
    for (const locale of ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR", "fr-FR"] as const) {
      const pathname = localizePath("/blog", locale);
      const html = renderToString(<Sidebar locale={locale} pathname={pathname} />);
      const links = [...html.matchAll(/<a href="([^"]+)"[^>]*>/g)];
      expect(links.slice(0, 3).map(([, href]) => href)).toEqual([localizePath("/", locale), pathname, localizePath("/database", locale)]);
      expect(links.filter(([tag]) => tag.includes('aria-current="page"')).map(([, href]) => href)).toEqual([pathname]);
      expect(html).toContain(`>${t(locale, "nav.blog")}<`);
      expect(buildHeaderCrumbs(pathname, locale).map((crumb) => crumb.label)).toEqual([t(locale, "nav.blog")]);
      const detailPath = localizePath("/blog/1", locale);
      const detailSidebar = renderToString(<Sidebar locale={locale} pathname={detailPath} />);
      expect(detailSidebar).toContain(`href="${pathname}"`);
      expect(buildHeaderCrumbs("/blog/1", locale, { label: "Post 1" }).map((crumb) => crumb.label)).toEqual([t(locale, "nav.blog"), "Post 1"]);
    }
  });

  test("about goes directly from the introduction to the license sections", () => {
    const html = renderToString(<AboutServerPage locale="zh-CN" />);
    expect(html).not.toContain("about-announcement-title");
    expect(html.match(/<h2[^>]*>([^<]+)<\/h2>/g)?.map((h) => h.replace(/<[^>]+>/g, ""))).toEqual([
      t("zh-CN", "about.openSourceTitle"), t("zh-CN", "about.assetsTitle"), t("zh-CN", "about.communityTitle"),
    ]);
  });
  test("the navigation drawer marks the current page with the active indicator", () => {
    const html = renderToString(<Sidebar locale="en-US" pathname="/cards" />);
    const current = html.match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current.length).toBe(1);
    expect(current[0]).toContain('href="/en/cards"');
    expect(html).toContain('aria-label="Main navigation"');
  });

  test("the server renders every group expanded so the drawer works without JavaScript", () => {
    const html = renderToString(<Sidebar locale="en-US" pathname="/cards" />);
    expect(html).toContain('id="desktop-sidebar"');
    expect(html).not.toContain('aria-expanded="false"');
    const groups = getNavigationGroups().filter((group) => getNavChildren(group).length > 0);
    expect((html.match(/aria-expanded="true"/g) ?? []).length).toBe(groups.length);
    for (const group of groups) {
      expect(html).toContain(`aria-controls="nav-group-${group.id}"`);
      expect(html).toContain(`id="nav-group-${group.id}"`);
      // The pre-paint stylesheet points these chevrons down for the groups the reader folded.
      expect(html).toContain(`data-nav-chevron="${group.id}"`);
    }
  });

  test("every navigation destination draws its own icon", () => {
    const glyph = (route: AppRoute) => renderToString(<RouteGlyph icon={route.nav && route.nav.icon ? route.nav.icon : "sparkles"} routeId={route.id} />);
    const seen = new Map<string, string>([[renderToString(<RouteGlyph icon="home" />), "home"]]);
    for (const route of getNavigationGroups().flatMap((group) => [group, ...getNavChildren(group)])) {
      const markup = glyph(route);
      expect(`${route.id} shares its icon with ${seen.get(markup) ?? "nothing"}`).toBe(`${route.id} shares its icon with nothing`);
      seen.set(markup, route.id);
    }
  });

  test("the drawer's foot carries both account rows in the server markup", () => {
    const html = renderToString(<Sidebar locale="en-US" pathname="/cards" />);
    // The footer's height is final from the first paint, and the pre-paint script picks the row
    // (src/lib/account/bootstrap.ts): no jump when /api/me answers and no sign-in row for a signed-in reader.
    expect(html).toContain("mn-sidebar-account");
    expect(html).toContain('href="/api/auth/login?return=%2Fcards&amp;locale=en-US"');
    expect(html).toContain("Sign in");
    expect(html).toContain("mn-account-user");
    expect(html).toContain("mn-account-initial");
    expect(html).toContain("mn-account-name");
  });

  test("the app bar exposes the filter action only on routes with a filter", () => {
    const bar = (path: string) => {
      const route = getAllRoutes().find(item => item.path === path);
      return renderToString(<TopAppBar locale="en-US" homeHref="/en" crumbs={[]} filterTitleKey={route?.filterTitleKey} />);
    };
    expect(bar("/cards")).toContain('aria-label="Filter cards"');
    expect(bar("/story/event")).toContain('aria-label="Event Story"');
    for (const path of ["/", "/story/main"]) expect(bar(path)).not.toContain('-toggle"');
  });

  test("every route's filter title resolves in the core locales", () => {
    const routes = getAllRoutes().filter((route) => route.filterTitleKey);
    expect(routes.length).toBeGreaterThan(0);
    for (const locale of ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"] as const) {
      for (const route of routes) expect(t(locale, route.filterTitleKey!)).not.toBe("");
    }
  });

  test("closed overlays (settings, command palette, shortcuts) render nothing on the server", () => {
    for (const element of [
      <SettingsDrawer locale="en-US" pathname="/cards" bands={[]} />,
      <CommandPalette locale="en-US" />,
      <KeyboardShortcutsHelp locale="en-US" />,
    ]) {
      expect(() => renderToString(element)).not.toThrow();
      expect(renderToString(element)).not.toContain('role="dialog"');
    }
  });
});
