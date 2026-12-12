"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { displayUtcLabel } from "@/lib/schedule";

interface Props {
  locale: AppLocale;
  value: string;
  timeZone: string | null;
  className?: string;
}

export default function TimesNote({ locale, value, timeZone, className = "" }: Props) {
  const zone = displayUtcLabel(value, timeZone);
  return <p className={className}>{t(locale, timeZone ? "gameServer.localTimesIn" : "gameServer.timesIn", { zone })}</p>;
}
