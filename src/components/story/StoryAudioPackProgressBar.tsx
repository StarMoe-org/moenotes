"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { formatAudioPackProgress, type StoryAudioPackProgress } from "@/lib/story/audio-pack";

export default function StoryAudioPackProgressBar({ locale, progress, onCancel, layer = "page" }: {
  locale: AppLocale;
  progress: StoryAudioPackProgress;
  onCancel: () => void;
  layer?: "page" | "modal";
}) {
  const display = progress.totalBytes > 0
    ? formatAudioPackProgress(progress.loadedBytes, progress.totalBytes)
    : null;
  const label = display
    ? t(locale, "story.ui.packDownloading", {
        loaded: display.loadedMb,
        total: display.totalMb,
        percent: display.percent,
      })
    : t(locale, "story.ui.packPreparing");
  const percent = display?.percent ?? 0;

  return (
    <div
      className={`fixed inset-x-2 bottom-[max(8px,env(safe-area-inset-bottom))] mx-auto max-w-[480px] overflow-hidden rounded-[2px] bg-paper p-3 shadow-floating ${layer === "modal" ? "z-[60]" : "z-[33]"}`}
      role="group"
      data-testid="story-pack-progress"
      aria-label={t(locale, "story.ui.autoplay")}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-label text-primary tabular-nums" role="status" aria-live="polite">{label}</span>
        <button type="button" onClick={onCancel} className="button button-flat button-small shrink-0">
          {t(locale, "actions.close")}
        </button>
      </div>
      <div
        className={`h-1.5 overflow-hidden rounded-full bg-divider ${display ? "" : "animate-pulse"}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        {...(display ? { "aria-valuenow": percent } : {})}
      >
        <div
          className="h-full bg-primary transition-[width] duration-150"
          style={{ width: `${display ? percent : 30}%` }}
        />
      </div>
    </div>
  );
}
