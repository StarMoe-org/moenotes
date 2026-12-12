"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "@/components/shared/icons";
import { feedbackLinks, type FeedbackCall } from "@/i18n/announcements/feedback-call";
import { safeGetLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

const SEEN_KEY = "moenotes.announcement.feedback-call.banner.v1";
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

function dismiss() {
  safeSetLocalStorage(SEEN_KEY, "1");
  window.dispatchEvent(new Event(DISMISSED_EVENT));
}

export default function HomeAnnouncement({ call, lang }: { call: FeedbackCall; lang: string }) {
  const open = useSyncExternalStore(subscribeDismissed, () => safeGetLocalStorage(SEEN_KEY) !== "1", () => true);
  if (!open) return null;
  const links = feedbackLinks(call);

  return (
    <div className="flex min-w-0 flex-1 items-start gap-2" lang={lang}>
      <details className="min-w-0 flex-1">
        <summary className="cursor-pointer py-2 text-label text-ink">{call.title}</summary>
        <div className="space-y-2 text-sm text-muted">
          {call.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {[...links.forms, ...links.community].map((link) => (
            <li key={link.href}>
              <a href={link.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-label text-primary hover:underline">
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </details>
      <button type="button" onClick={dismiss} aria-label={call.dismiss} className="icon-button">
        <Icon name="close" />
      </button>
    </div>
  );
}
