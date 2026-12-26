"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import ScrollToTop from "@/components/shared/ScrollToTop";
import AudioDock from "@/components/shell/AudioDock";
import CommandPalette from "@/components/shell/CommandPalette";
import Footer from "@/components/shell/Footer";
import KeyboardShortcutsHelp from "@/components/shell/KeyboardShortcutsHelp";
import OverlayHost from "@/components/shell/OverlayHost";
import PageUpdateNotice from "@/components/shell/PageUpdateNotice";
import SettingsDrawer from "@/components/shell/SettingsDrawer";
import ShellBootClient from "@/components/shell/ShellBootClient";
import Sidebar from "@/components/shell/Sidebar";
import SiteNoticeDialog from "@/components/shell/SiteNoticeDialog";
import TopAppBar from "@/components/shell/TopAppBar";
import FilterDrawerHost from "@/components/shell/filter-drawer/FilterDrawerHost";
import type { AppLocale } from "@/config/locales";
import { getLocaleFromPathname, localizePath, stripLocaleFromPathname } from "@/i18n/routing";
import type { ThemeBandColor } from "@/lib/masterdata/build-settings";
import { getActiveBreadcrumb, subscribeActiveBreadcrumb } from "@/lib/route/breadcrumb-store";
import { buildHeaderCrumbs } from "@/lib/route/header-crumbs";
import { findRouteMatch } from "@/lib/route/registry";
import type { BreadcrumbDetail } from "@/types/route";

interface AppShellClientProps {
  initialLocale: AppLocale;
  initialPathname: string;
  initialBreadcrumbDetail?: BreadcrumbDetail | undefined;
  sidebarScrollSlot: ReactNode;
  themeBandsByLocale: Partial<Record<AppLocale, readonly ThemeBandColor[]>>;
  defaultThemeBands: readonly ThemeBandColor[];
  children: ReactNode;
}

const serverBreadcrumbSnapshot = { key: "", detail: undefined };

export default function AppShellClient({
  initialLocale,
  initialPathname,
  initialBreadcrumbDetail,
  sidebarScrollSlot,
  themeBandsByLocale,
  defaultThemeBands,
  children,
}: AppShellClientProps) {
  const liveRawPathname = usePathname();
  const locale = liveRawPathname ? getLocaleFromPathname(liveRawPathname) : initialLocale;
  const pathname = liveRawPathname ? stripLocaleFromPathname(liveRawPathname) : initialPathname;
  const activeCrumb = useSyncExternalStore(
    subscribeActiveBreadcrumb,
    getActiveBreadcrumb,
    () => serverBreadcrumbSnapshot,
  );

  const key = `${locale}:${pathname}`;
  const breadcrumbDetail =
    activeCrumb.key === key
      ? activeCrumb.detail
      : locale === initialLocale && pathname === initialPathname
        ? initialBreadcrumbDetail
        : undefined;

  const crumbs = buildHeaderCrumbs(pathname, locale, breadcrumbDetail);
  const activePath = breadcrumbDetail?.ancestors?.at(-1)?.path;
  const themeBands = themeBandsByLocale[locale] ?? defaultThemeBands;
  const routeMatch = findRouteMatch(pathname);
  const isFullBleedWorkspace = routeMatch?.item.id === "profile-maker";

  return (
    <>
      <ShellBootClient locale={locale} />
      <SiteNoticeDialog locale={locale} pathname={pathname} />
      <PageUpdateNotice locale={locale} />
      <TopAppBar locale={locale} homeHref={localizePath("/", locale)} crumbs={crumbs} filterTitleKey={routeMatch?.item.filterTitleKey} />
      <Sidebar locale={locale} pathname={pathname} activePath={activePath} />
      {sidebarScrollSlot}
      <FilterDrawerHost locale={locale} pathname={pathname} />
      <main
        id="content"
        className="mn-shell-offset ml-[var(--mn-sidebar-offset)] mr-[var(--mn-filter-offset)] min-h-screen pt-[var(--app-bar-height)]"
      >
        <div
          className={
            isFullBleedWorkspace
              ? "w-full px-2 pb-2 pt-2 md:px-3 md:pt-2.5"
              : "mx-auto max-w-7xl px-4 pb-8 pt-4 md:px-6 md:pt-6"
          }
        >
          {children}
        </div>
      </main>
      <Footer locale={locale} />
      <CommandPalette locale={locale} />
      <SettingsDrawer locale={locale} pathname={pathname} bands={[...themeBands]} />
      <KeyboardShortcutsHelp locale={locale} />
      <OverlayHost locale={locale} />
      <ScrollToTop locale={locale} />
      <AudioDock locale={locale} />
    </>
  );
}
