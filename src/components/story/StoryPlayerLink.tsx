"use client";

import { useEffect, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { hasSiteStory } from "@/lib/story/player-client";
import { getStoryPlayerHref } from "@/lib/story/player-data";

export default function StoryPlayerLink({ locale, advId, variant = "button" }: { locale: AppLocale; advId: number; variant?: "button" | "compact" }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setAvailable(false);
    void hasSiteStory(advId, controller.signal).then((found) => {
      if (!controller.signal.aborted) setAvailable(found);
    });
    return () => controller.abort();
  }, [advId]);
  if (!available) return null;
  const className = variant === "compact"
    ? "button button-primary button-small"
    : "button button-primary mt-2 w-fit";
  return (
    <a href={getStoryPlayerHref(locale, advId)} className={className}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" /></svg>
      {t(locale, "storyPlayer.openInPlayer")}
    </a>
  );
}
