"use client";

import { useEffect, useRef, useState } from "react";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import { Icon } from "@/components/shared/icons";
import { HTML_LANG, type AppLocale } from "@/config/locales";
import { storageKeys } from "@/config/storage";
import {
  JOINT_STATEMENT_POST_NUMBER,
  getJointStatementNotice,
  isJointStatementNoticeActive,
  jointStatementNoticeLocale,
} from "@/i18n/announcements/joint-statement";
import { localizePath } from "@/i18n/routing";
import { useOverlayLayer } from "@/lib/overlay/use-overlay-layer";
import { buildDynamicPath, getRoutePathById } from "@/lib/route/registry";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

export function shouldShowJointStatementNotice(
  pathname: string,
  dismissed: boolean,
  now: number = Date.now(),
): boolean {
  return pathname === getRoutePathById("home") && !dismissed && isJointStatementNoticeActive(now);
}

export default function SiteNoticeDialog({ locale, pathname }: { locale: AppLocale; pathname: string }) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const actionRef = useRef<HTMLAnchorElement>(null);
  const notice = getJointStatementNotice(locale);
  const noticeLocale = jointStatementNoticeLocale(locale);
  const detailHref = localizePath(buildDynamicPath(getRoutePathById("blog-detail"), { id: String(JOINT_STATEMENT_POST_NUMBER) }), locale);

  useEffect(() => {
    setMounted(true);
    const dismissed = safeGetLocalStorage(storageKeys.jointStatementNoticeDismissed) === "1";
    setOpen(shouldShowJointStatementNotice(pathname, dismissed));
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => actionRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [open]);

  function close() {
    safeSetLocalStorage(storageKeys.jointStatementNoticeDismissed, "1");
    setOpen(false);
  }

  const isTop = useOverlayLayer("site-notice", open, close, false);

  if (!mounted) return null;

  return (
    <Dialog
      open={open}
      onClose={(_, reason) => {
        if (reason === "escapeKeyDown" && !isTop()) return;
        close();
      }}
      maxWidth="sm"
      fullWidth
      aria-labelledby="site-notice-title"
      className="mn-modal"
      slotProps={{ paper: { className: "mn-overlay-panel" } }}
    >
      <div className="p-5 sm:p-6" lang={HTML_LANG[noticeLocale]}>
        <div className="flex items-start gap-2">
          <h2 id="site-notice-title" className="min-w-0 flex-1 text-base font-medium leading-6 text-ink sm:text-lg sm:leading-7">
            {notice.title}
          </h2>
          <IconButton onClick={close} aria-label={notice.close} className="-mr-2 -mt-2 shrink-0">
            <Icon name="close" />
          </IconButton>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={close} className="button button-flat">
            {notice.close}
          </button>
          <a ref={actionRef} href={detailHref} onClick={close} className="button button-primary">
            {notice.viewDetails}
          </a>
        </div>
      </div>
    </Dialog>
  );
}
