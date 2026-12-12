"use client";

import { useEffect, useId, useState } from "react";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import useMediaQuery from "@mui/material/useMediaQuery";
import { Icon } from "@/components/shared/icons";
import FilterTabHandle from "@/components/shell/filter-drawer/FilterTabHandle";
import type { AppLocale } from "@/config/locales";
import { siteConfig } from "@/config/site";
import { t } from "@/i18n";
import { toggleOverlay } from "@/lib/overlay/overlay-store";
import { useOverlay } from "@/lib/overlay/use-overlay";
import type { HeaderCrumb } from "@/lib/route/header-crumbs";
import { useSidebarState } from "@/lib/sidebar/use-sidebar-state";

interface Props {
  locale: AppLocale;
  homeHref: string;
  crumbs: HeaderCrumb[];
  filterTitleKey?: string | undefined;
}

function TopAppBar({ locale, homeHref, crumbs, filterTitleKey }: Props) {
  const desktop = useMediaQuery("(min-width: 48rem)");
  const [desktopOpen, toggleDesktop] = useSidebarState();
  const { isOpen: mobileOpen, toggle: toggleMobile, close: closeMobile } = useOverlay("mobile-sidebar");
  const navOpen = desktop ? desktopOpen : mobileOpen;
  const navLabel = t(locale, navOpen ? "shell.closeSidebar" : "shell.openSidebar");
  useEffect(() => {
    if (desktop && mobileOpen) closeMobile();
  }, [desktop, mobileOpen, closeMobile]);

  return (
    <header className="mn-top-app-bar mn-shell-offset fixed left-[var(--mn-sidebar-offset)] right-0 top-0 z-[1100] flex h-[var(--app-bar-height)] items-center gap-1 bg-bar px-2 text-on-bar shadow-raised md:gap-2 md:px-4 [&_:focus-visible]:outline-on-bar [&_:focus-visible]:outline-offset-[-3px]">
      <Tooltip title={navLabel}>
        <IconButton
          aria-label={navLabel}
          aria-expanded={navOpen}
          aria-controls={desktop ? "desktop-sidebar" : mobileOpen ? "mobile-sidebar" : undefined}
          onClick={desktop ? toggleDesktop : toggleMobile}
          className="!text-on-bar"
        >
          <Icon name="menu" />
        </IconButton>
      </Tooltip>
      {crumbs.length ? (
        <Breadcrumbs locale={locale} homeHref={homeHref} crumbs={crumbs} />
      ) : (
        <a href={homeHref} className="min-w-0 flex-1 truncate px-2 text-base font-medium leading-6" aria-current="page">
          {siteConfig.shortName}
        </a>
      )}
      <FilterTabHandle locale={locale} titleKey={filterTitleKey} />
      <Tooltip title={t(locale, "shell.searchPlaceholder")}>
        <IconButton aria-label={t(locale, "shell.searchPlaceholder")} aria-haspopup="dialog" className="!text-on-bar" onClick={() => toggleOverlay("command")}>
          <Icon name="search" />
        </IconButton>
      </Tooltip>
      <Tooltip title={t(locale, "shell.openSettings")}>
        <IconButton aria-label={t(locale, "shell.openSettings")} aria-haspopup="dialog" className="!text-on-bar" onClick={() => toggleOverlay("settings")}>
          <Icon name="settings" />
        </IconButton>
      </Tooltip>
    </header>
  );
}

function Breadcrumbs({ locale, homeHref, crumbs }: Props) {
  const parent = crumbs.filter(crumb => !crumb.current && !crumb.picker).at(-1);
  return (
    <nav aria-label={t(locale, "shell.breadcrumb")} className="min-w-0 flex-1">
      <ol className="flex min-w-0 items-center text-base font-medium leading-6">
        <li className="hidden shrink-0 sm:block">
          <a href={homeHref} className="interactive flex h-10 items-center px-2">{siteConfig.shortName}</a>
        </li>
        {parent && (
          <li className="shrink-0 sm:hidden">
            <a href={parent.href} aria-label={parent.label} className="interactive grid size-10 place-items-center">
              <Icon name="arrowBack" />
            </a>
          </li>
        )}
        {crumbs.map(crumb => (
          <li key={crumb.id} className={`min-w-0 items-center ${crumb.current || crumb.picker ? "flex" : "hidden sm:flex"}`}>
            <span aria-hidden="true" className="hidden px-0.5 opacity-75 sm:inline">/</span>
            <Crumb locale={locale} crumb={crumb} />
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Crumb({ locale, crumb }: { locale: AppLocale; crumb: HeaderCrumb }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const menuId = useId();
  const open = Boolean(anchor);
  const menuLabel = crumb.picker ? t(locale, "shell.breadcrumbSelectPage") : t(locale, crumb.groupMenu ? "shell.breadcrumbExpandGroup" : "shell.breadcrumbExpandItems");

  return (
    <>
      {!crumb.picker && (
        <a
          href={crumb.href}
          aria-current={crumb.current ? "page" : undefined}
          className={`interactive flex h-10 min-w-0 max-w-56 items-center pl-2 ${crumb.options.length ? "pr-0" : "pr-2"}`}
        >
          <span className="truncate">{crumb.label}</span>
        </a>
      )}
      {crumb.options.length > 0 && (
        <>
          <ButtonBase
            aria-label={menuLabel}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            onClick={(event) => setAnchor(event.currentTarget)}
            className="interactive h-10 min-w-8 shrink-0 gap-1 !px-1.5 !text-base !font-medium !leading-6 !text-on-bar"
          >
            {crumb.picker && <span className="hidden sm:inline">{menuLabel}</span>}
            <Icon name="chevronDown" className={`h-5 w-5 ${open ? "rotate-180" : ""}`} />
          </ButtonBase>
          <Menu id={menuId} anchorEl={anchor} open={open} onClose={() => setAnchor(null)} slotProps={{ list: { "aria-label": menuLabel, dense: true } }}>
            {crumb.options.map((option) => (
              <MenuItem key={option.href} component="a" href={option.href} selected={option.current} aria-current={option.current ? "page" : undefined} onClick={() => setAnchor(null)}>
                {option.label}
              </MenuItem>
            ))}
          </Menu>
        </>
      )}
    </>
  );
}

export default TopAppBar;
