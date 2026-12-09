"use client";

import { useEffect, useRef, useState } from "react";
import Dialog from "@mui/material/Dialog";
import { withMd3 } from "@/components/md3/Md3Provider";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { siteConfig } from "@/config/site";
import type { HaneokaPopup } from "@/i18n/announcements/haneoka-statement";
import { localizePath } from "@/i18n/routing";
import { useOverlayLayer } from "@/lib/overlay/use-overlay-layer";
import { getRoutePathById } from "@/lib/route/registry";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

/** Dismissing the popup, or opening the full statement, remembers it across visits. */
const SEEN_KEY = "moenotes.announcement.haneoka-statement.v1";

/** One-time site-wide popup that points readers to the Haneoka statement on the About page. */
function AnnouncementDialog({ locale, popup, lang }: { locale: AppLocale; popup: HaneokaPopup; lang: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const aboutHref = `${localizePath(getRoutePathById("community"), locale)}#about-announcement-title`;

  useEffect(() => {
    if (safeGetLocalStorage(SEEN_KEY) === "1") return;
    const timer = window.setTimeout(() => setOpen(true), 900);
    return () => window.clearTimeout(timer);
  }, []);

  // MUI focuses the paper itself; put the first focusable control in charge so the dialog outline stays off the panel.
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [open]);

  function close() {
    safeSetLocalStorage(SEEN_KEY, "1");
    setOpen(false);
  }

  const isTop = useOverlayLayer("announcement-haneoka", open, close, false);

  return (
    <Dialog
      open={open}
      onClose={(_, reason) => {
        if (reason === "escapeKeyDown" && !isTop()) return;
        close();
      }}
      maxWidth="xs"
      fullWidth
      aria-labelledby="announcement-haneoka-title"
      slotProps={{ paper: { className: "mn-overlay-panel" } }}
    >
      <div className="relative p-6 sm:p-7" lang={lang}>
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          aria-label={popup.close}
          className="md3-icon-button md3-icon-button--outlined md3-icon-button--small !absolute right-4 top-4"
        >
          <Icon name="close" className="h-5 w-5" />
        </button>
        <span className="inline-flex rounded-full bg-warning-container px-2.5 py-0.5 text-label-medium text-on-warning-container">
          {popup.kicker}
        </span>
        <h2
          id="announcement-haneoka-title"
          className="mt-3 pr-10 font-[var(--md-ref-typeface-brand)] text-headline-small leading-tight text-on-surface"
        >
          {popup.title}
        </h2>
        <p className="mt-3 text-body-medium leading-7 text-on-surface-variant">{popup.summary}</p>
        <div className="mt-4 rounded-shape-md border border-outline-variant bg-surface-container-low p-4">
          <p className="text-title-small text-on-surface">{popup.quote}</p>
        </div>
        <p className="mt-3 text-body-medium text-on-surface-variant">
          {popup.qqLabel}{popup.qqSeparator}{" "}
          <a
            href={siteConfig.community.qq.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2"
          >
            {siteConfig.community.qq.number}
          </a>
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <a href={aboutHref} onClick={close} className="md3-button md3-button--filled md3-button--small">
            {popup.readFull}
          </a>
        </div>
      </div>
    </Dialog>
  );
}

export default withMd3(AnnouncementDialog);
