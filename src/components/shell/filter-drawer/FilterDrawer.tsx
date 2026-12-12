"use client";

import { useEffect, useId, useRef } from "react";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Slide from "@mui/material/Slide";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { useQuickFilterState } from "@/lib/filter/quick-filter-store";
import { safeGetSessionStorage, safeSetSessionStorage } from "@/lib/storage/safe-storage";

export const FILTER_DRAWER_ID = "filter-drawer";

interface FilterDrawerProps {
  locale: AppLocale;
  pathname: string;
}

export default function FilterDrawer({ locale, pathname }: FilterDrawerProps) {
  const { filterContent, filterTitle, hasFilters, isOpen, isDocked, close } = useQuickFilterState();
  const titleId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const visible = hasFilters && isOpen;
  const scrollStorageKey = `filter_drawer_scroll:${pathname}`;

  useEffect(() => {
    if (!visible || !isDocked) return;
    const button = document.activeElement;
    trigger.current = button instanceof HTMLElement && button.getAttribute("aria-controls") === FILTER_DRAWER_ID ? button : null;
  }, [visible, isDocked]);

  useEffect(() => {
    if (!visible) return;
    const top = Number.parseInt(safeGetSessionStorage(scrollStorageKey) ?? "", 10);
    if (!Number.isFinite(top) || top <= 0) return;
    const frame = requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = top; });
    return () => cancelAnimationFrame(frame);
  }, [visible, isDocked, scrollStorageKey]);

  if (!hasFilters) return null;

  const closeSheet = () => {
    close();
    if (isDocked) {
      const button = trigger.current?.isConnected ? trigger.current : document.getElementById(`${FILTER_DRAWER_ID}-toggle`);
      button?.focus();
    }
  };

  const sheet = (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-divider pl-4 pr-2">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-subtitle text-ink">{filterTitle || t(locale, "filter.title")}</h2>
        <IconButton aria-label={t(locale, "filter.collapse")} onClick={closeSheet}>
          <Icon name="close" />
        </IconButton>
      </div>
      <div
        ref={scrollRef}
        data-filter-drawer-body="true"
        onScroll={(event) => safeSetSessionStorage(scrollStorageKey, String(event.currentTarget.scrollTop))}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
      >
        {filterContent}
      </div>
    </>
  );

  return isDocked ? (
    <Slide direction="left" in={visible} mountOnEnter unmountOnExit>
      <aside
        id={FILTER_DRAWER_ID}
        aria-labelledby={titleId}
        inert={!visible}
        className="fixed bottom-0 right-0 top-[var(--app-bar-height)] z-30 flex w-[var(--mn-filter-drawer-w)] flex-col border-l border-divider bg-paper"
      >
        {sheet}
      </aside>
    </Slide>
  ) : (
    <Drawer
      anchor="right"
      open={visible}
      onClose={close}
      slotProps={{ paper: { id: FILTER_DRAWER_ID, role: "dialog", "aria-labelledby": titleId, sx: { width: "min(var(--mn-filter-drawer-w), calc(100vw - 56px))" } } }}
    >
      {sheet}
    </Drawer>
  );
}
