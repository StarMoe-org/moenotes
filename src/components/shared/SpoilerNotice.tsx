"use client";

import Button from "@mui/material/Button";
import { Icon } from "@/components/shared/icons";
import { t } from "@/i18n";
import type { AppLocale } from "@/config/locales";

interface SpoilerNoticeProps {
  locale: AppLocale;
  onBack?: () => void;
}

export function SpoilerNotice({ locale, onBack }: SpoilerNoticeProps) {
  const handleBack = () => {
    if (onBack) {
      onBack();
    } else if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
    } else if (typeof window !== "undefined") {
      window.location.href = "/";
    }
  };

  return (
    <div className="paper mx-auto my-12 max-w-xl rounded p-8 text-center">
      <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-track text-muted">
        <Icon name="lock" className="h-8 w-8" />
      </div>
      <h2 className="font-[var(--mn-font-display)] text-heading text-ink">
        {t(locale, "settings.spoiler.restrictedTitle")}
      </h2>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        {t(locale, "settings.spoiler.eulaNotice")}
      </p>
      <div className="mt-6 flex justify-center">
        <Button variant="text" onClick={handleBack}>
          {t(locale, "actions.back")}
        </Button>
      </div>
    </div>
  );
}

export default SpoilerNotice;
