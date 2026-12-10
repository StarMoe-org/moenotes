"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "@/components/shared/icons";
import { feedbackLinks, type FeedbackCall } from "@/i18n/announcements/feedback-call";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

/** Closing the home banner remembers it. Separate from the popup, so closing one does not hide the other. */
const SEEN_KEY = "moenotes.announcement.feedback-call.banner.v1";

/** This tab's close does not fire a storage event, so the banner sends its own. */
const DISMISSED_EVENT = "moenotes:feedback-banner-dismissed";

function subscribeDismissed(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SEEN_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(DISMISSED_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(DISMISSED_EVENT, onChange);
  };
}

function rememberDismissed(): void {
  safeSetLocalStorage(SEEN_KEY, "1");
  window.dispatchEvent(new Event(DISMISSED_EVENT));
}

/** Open on the server; the browser snapshot reads whether this browser already closed it. */
function useBannerOpen(): boolean {
  return useSyncExternalStore(subscribeDismissed, () => safeGetLocalStorage(SEEN_KEY) !== "1", () => true);
}

/** The home-page banner for the current community notice. Dismissing it is remembered on this browser. */
export default function HomeAnnouncement({ call, lang }: { call: FeedbackCall; lang: string }) {
  const open = useBannerOpen();
  const links = feedbackLinks(call);
  if (!open) return null;

  function dismiss() {
    rememberDismissed();
  }

  return (
    <section className="mb-8 rounded-shape-lg border border-outline-variant bg-surface-container-low p-5 sm:p-6" lang={lang} aria-labelledby="home-announcement-title">
      <div className="flex items-start justify-between gap-3">
        <span className="inline-flex rounded-full bg-secondary-container px-2.5 py-0.5 text-label-medium text-on-secondary-container">
          {call.kicker}
        </span>
        <button type="button" onClick={dismiss} aria-label={call.dismiss} className="md3-icon-button md3-icon-button--outlined md3-icon-button--small -mr-1 -mt-1">
          <Icon name="close" className="h-5 w-5" />
        </button>
      </div>
      <h2 id="home-announcement-title" className="mt-3 font-[var(--md-ref-typeface-brand)] text-title-large text-on-surface">
        {call.title}
      </h2>
      <div className="mt-3 space-y-3 text-body-medium leading-7 text-on-surface-variant">
        {call.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </div>
      <ul className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {links.forms.map((link, index) => (
          <li key={link.href}>
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className={index === 0 ? "md3-button md3-button--filled md3-button--small" : "md3-button md3-button--outlined md3-button--small"}
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
      <ul className="mt-3 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:gap-x-4">
        {links.community.map((link) => (
          <li key={link.href}>
            <a href={link.href} target="_blank" rel="noopener noreferrer" className="text-body-medium text-primary underline underline-offset-2">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
