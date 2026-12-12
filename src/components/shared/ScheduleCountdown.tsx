"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { formatMasterDate } from "@/lib/schedule";
import { countdownParts, type CountdownParts } from "@/lib/schedule/countdown";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";

export interface ScheduleCountdownProps {
  locale: AppLocale;
  startAt: string | null | undefined;
  endAt: string | null | undefined;
  now?: number | null;
  showPermanent?: boolean;
  className?: string;
}

const toneByStatus: Record<CountdownParts["status"], string> = {
  ongoing: "text-primary",
  upcoming: "text-muted",
  permanent: "text-success-text",
  ended: "text-muted",
};

export function countdownText(locale: AppLocale, parts: CountdownParts): string {
  if (parts.status === "ended") return t(locale, "schedule.ended");
  if (parts.status === "permanent" || !parts.unit) return t(locale, "schedule.permanent");
  const prefix = parts.target === "start" ? "startsIn" : "endsIn";
  return t(locale, `schedule.${prefix}${parts.unit === "hour" ? "Hours" : "Days"}`, { count: parts.count });
}

export default function ScheduleCountdown({ locale, startAt, endAt, now: givenNow, showPermanent = false, className = "" }: ScheduleCountdownProps) {
  const ownNow = useNow();
  const timeZone = useDisplayTimeZone();
  const now = givenNow === undefined ? ownNow : givenNow;
  if (now === null) return null;
  const parts = countdownParts(startAt, endAt, now);
  if (parts.status === "permanent" && !showPermanent) return null;
  const edge = parts.target === "start" ? startAt : parts.target === "end" ? endAt : parts.status === "ended" ? endAt : null;
  const title = edge ? formatMasterDate(edge, locale, true, timeZone) : undefined;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-caption tabular-nums ${toneByStatus[parts.status]} ${className}`} title={title}>
      <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
      {countdownText(locale, parts)}
    </span>
  );
}
