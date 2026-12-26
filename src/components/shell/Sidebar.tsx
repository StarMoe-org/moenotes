"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Collapse from "@mui/material/Collapse";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import { Icon } from "@/components/shared/icons";
import RouteGlyph from "@/components/shared/RouteGlyph";
import SidebarAccount from "@/components/shell/SidebarAccount";
import type { AppLocale } from "@/config/locales";
import { storageKeys } from "@/config/storage";
import { t } from "@/i18n";
import { localizePath, normalizePathname, stripLocaleFromPathname } from "@/i18n/routing";
import { useOverlay } from "@/lib/overlay/use-overlay";
import { getNavChildren, getNavigationGroupId, getNavigationGroups, getRoutePathById, isCurrentRoute } from "@/lib/route/registry";
import { NAV_GROUP_CHEVRON_ATTRIBUTE, NAV_GROUP_LIST_PREFIX, NAV_GROUPS_STYLE_ID, parseCollapsedGroups, resolveNavGroupEntry, toggleCollapsedGroup, type NavGroupCollapsed } from "@/lib/sidebar/nav-groups";
import { useSidebarState } from "@/lib/sidebar/use-sidebar-state";
import { safeGetLocalStorage, safeGetSessionStorage, safeRemoveSessionStorage, safeSetLocalStorage, safeSetSessionStorage } from "@/lib/storage/safe-storage";
import type { AppRoute } from "@/types/route";

interface SidebarProps {
  locale: AppLocale;
  pathname: string;
  activePath?: string | undefined;
}

function Sidebar({ locale, pathname, activePath }: SidebarProps) {
  const [desktopOpen] = useSidebarState();
  const { isOpen: mobileOpen, close: closeMobile } = useOverlay("mobile-sidebar");
  const current = stripLocaleFromPathname(activePath || pathname);
  const activeGroupId = useMemo(() => getNavigationGroupId(current), [current]);
  const [collapsed, setCollapsed] = useState<NavGroupCollapsed>({});
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const entry = resolveNavGroupEntry(
      parseCollapsedGroups(safeGetLocalStorage(storageKeys.navGroups)),
      activeGroupId,
      safeGetSessionStorage(storageKeys.navActiveGroup),
    );
    setCollapsed(entry.collapsed);
    if (entry.persist) safeSetLocalStorage(storageKeys.navGroups, JSON.stringify(entry.collapsed));
    if (entry.nextPreviousGroupId) safeSetSessionStorage(storageKeys.navActiveGroup, entry.nextPreviousGroupId);
    else safeRemoveSessionStorage(storageKeys.navActiveGroup);
    setHydrated(true);
  }, [activeGroupId]);

  // Keep the pre-paint stylesheet until React has applied the saved folds.
  useEffect(() => {
    if (!hydrated) return;
    document.getElementById(NAV_GROUPS_STYLE_ID)?.remove();
    document.documentElement.removeAttribute("data-nav-groups");
  }, [hydrated]);

  const onToggle = (id: string) => {
    const next = toggleCollapsedGroup(collapsed, id);
    setCollapsed(next);
    safeSetLocalStorage(storageKeys.navGroups, JSON.stringify(next));
  };

  const nav = { locale, current, collapsed, onToggle };

  return (
    <>
      <aside
        id="desktop-sidebar"
        inert={!desktopOpen}
        className="mn-desktop-sidebar fixed inset-y-0 left-0 z-[1101] hidden w-[var(--mn-sidebar-width)] flex-col border-r border-divider bg-paper md:flex"
      >
        <DrawerNav {...nav} open={desktopOpen} />
        <SidebarAccount locale={locale} pathname={pathname} />
      </aside>
      <Drawer
        open={mobileOpen}
        onClose={closeMobile}
        anchor="left"
        slotProps={{ paper: {
          id: "mobile-sidebar",
          "aria-label": t(locale, "shell.navigation"),
          sx: { width: "min(320px, calc(100vw - 56px))", backgroundColor: "var(--paper)" },
        } }}
      >
        <DrawerNav {...nav} open={mobileOpen} onNavigate={closeMobile} />
        <SidebarAccount locale={locale} pathname={pathname} onNavigate={closeMobile} />
      </Drawer>
    </>
  );
}

interface DrawerNavProps {
  locale: AppLocale;
  current: string;
  collapsed: NavGroupCollapsed;
  onToggle: (id: string) => void;
  open: boolean;
  onNavigate?: () => void;
}

const blogPath = getRoutePathById("blog");
function DrawerNav({ locale, current, collapsed, onToggle, open, onNavigate }: DrawerNavProps) {
  const groups = useMemo(() => getNavigationGroups(), []);
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (!el) return;
    const saved = Number.parseInt(safeGetSessionStorage(storageKeys.sidebarScroll) ?? "", 10);
    const restore = requestAnimationFrame(() => { if (Number.isFinite(saved)) el.scrollTop = saved; });
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        if (el.clientHeight) safeSetSessionStorage(storageKeys.sidebarScroll, String(el.scrollTop));
        frame = 0;
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(restore);
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
    };
  }, [open]);

  return (
    <nav ref={scrollRef} data-sidebar-nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2" aria-label={t(locale, "shell.navigation")}>
      <div className="flex items-center">
        <NavItem href={localizePath("/", locale)} active={current === "/"} onNavigate={onNavigate} icon={<RouteGlyph icon="home" className="size-6" />}>
          {t(locale, "nav.home")}
        </NavItem>
        {onNavigate && (
          <IconButton aria-label={t(locale, "shell.closeSidebar")} onClick={onNavigate} className="!size-12">
            <Icon name="close" />
          </IconButton>
        )}
      </div>
      <NavItem href={localizePath(blogPath, locale)} active={current === blogPath || current.startsWith(`${blogPath}/`)} onNavigate={onNavigate} icon={<RouteGlyph icon="newspaper" routeId="blog" className="size-6" />}>
        {t(locale, "nav.blog")}
      </NavItem>
      {groups.map((group) => (
        <NavGroup
          key={group.id}
          group={group}
          locale={locale}
          current={current}
          collapsed={Boolean(collapsed[group.id])}
          onToggle={() => onToggle(group.id)}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  );
}

interface NavGroupProps {
  group: AppRoute;
  locale: AppLocale;
  current: string;
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: (() => void) | undefined;
}

function NavGroup({ group, locale, current, collapsed, onToggle, onNavigate }: NavGroupProps) {
  const children = getNavChildren(group);
  const headerActive = current === normalizePathname(group.path);
  const listId = `${onNavigate ? "mobile-" : ""}${NAV_GROUP_LIST_PREFIX}${group.id}`;
  // Nested routes such as /music/guess should mark only the most specific destination.
  const activeItemId = children.filter((item) => isCurrentRoute(current, item.path))
    .sort((a, b) => b.path.length - a.path.length)[0]?.id;
  const label = t(locale, group.labelKey);

  return (
    <div className="mt-2 border-t border-divider pt-2">
      <div className="flex items-center">
        <a
          href={localizePath(group.path, locale)}
          onClick={onNavigate}
          aria-current={headerActive ? "page" : undefined}
          className={`interactive flex h-12 min-w-0 flex-1 items-center pl-4 pr-2 text-label focus-visible:-outline-offset-2 ${
            headerActive ? "bg-hover text-primary" : "text-muted"
          }`}
        >
          <span className="truncate">{label}</span>
        </a>
        {children.length > 0 && (
          <IconButton
            aria-expanded={!collapsed}
            aria-controls={listId}
            aria-label={label}
            onClick={onToggle}
            {...{ [NAV_GROUP_CHEVRON_ATTRIBUTE]: group.id }}
          >
            <Icon name="chevronDown" className={`h-5 w-5 motion-safe:transition-transform ${collapsed ? "" : "rotate-180"}`} />
          </IconButton>
        )}
      </div>
      {children.length > 0 && (
        <Collapse id={listId} in={!collapsed} timeout="auto" inert={collapsed}>
          {children.map((item) => (
            <NavItem
              key={item.id}
              href={localizePath(item.path, locale)}
              active={item.id === activeItemId}
              onNavigate={onNavigate}
              icon={<RouteGlyph icon={item.nav && item.nav.icon ? item.nav.icon : "sparkles"} routeId={item.id} className="size-6" />}
            >
              {t(locale, item.labelKey)}
            </NavItem>
          ))}
        </Collapse>
      )}
    </div>
  );
}

interface NavItemProps {
  href: string;
  active: boolean;
  onNavigate?: (() => void) | undefined;
  icon: ReactNode;
  children: ReactNode;
}

function NavItem({ href, active, onNavigate, icon, children }: NavItemProps) {
  return (
    <a
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`interactive flex min-h-12 min-w-0 flex-1 items-center gap-8 px-4 py-2 text-sm focus-visible:-outline-offset-2 ${
        active ? "bg-hover font-medium text-primary" : "text-ink"
      }`}
    >
      <span className={active ? "shrink-0" : "shrink-0 text-muted"}>{icon}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </a>
  );
}

export default Sidebar;
