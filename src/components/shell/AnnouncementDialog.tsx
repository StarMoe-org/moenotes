"use client";

import { useEffect, useRef, useState } from "react";
import Dialog from "@mui/material/Dialog";
import { withMd3 } from "@/components/md3/Md3Provider";
import { Icon } from "@/components/shared/icons";
import { feedbackLinks, type FeedbackCall } from "@/i18n/announcements/feedback-call";
import { useOverlayLayer } from "@/lib/overlay/use-overlay-layer";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

/**
 * Dismissing the popup remembers it across visits. The key is the notice itself, so a later notice shows again
 * even if this one was closed.
 */
const SEEN_KEY = "moenotes.announcement.feedback-call.v1";

/** One-time site-wide popup for the current community notice. */
function AnnouncementDialog({ call, lang }: { call: FeedbackCall; lang: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { popup } = call;
  const links = feedbackLinks(call);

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

  const isTop = useOverlayLayer("announcement-feedback", open, close, false);

  return (
    <Dialog
      open={open}
      onClose={(_, reason) => {
        if (reason === "escapeKeyDown" && !isTop()) return;
        close();
      }}
      maxWidth="sm"
      fullWidth
      aria-labelledby="announcement-feedback-title"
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
        <span className="inline-flex rounded-full bg-secondary-container px-2.5 py-0.5 text-label-medium text-on-secondary-container">
          {popup.kicker}
        </span>
        <h2
          id="announcement-feedback-title"
          className="mt-3 pr-10 font-[var(--md-ref-typeface-brand)] text-headline-small leading-tight text-on-surface"
        >
          {popup.title}
        </h2>
        <div className="mt-3 space-y-3 text-body-medium leading-7 text-on-surface-variant">
          {call.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
        <div className="mt-5">
          <h3 className="text-title-small text-on-surface">{call.formsHeading}</h3>
          <ul className="mt-2 space-y-1.5">
            {links.forms.map((link) => (
              <li key={link.href}>
                <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-body-medium text-primary underline underline-offset-2">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-4">
          <h3 className="text-title-small text-on-surface">{call.communityHeading}</h3>
          <ul className="mt-2 space-y-1.5">
            {links.community.map((link) => (
              <li key={link.href}>
                <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-body-medium text-primary underline underline-offset-2">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}

export default withMd3(AnnouncementDialog);
