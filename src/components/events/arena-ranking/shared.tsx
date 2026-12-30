"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { ArenaLoadErrorKind } from "@/components/events/arena-ranking/use-arena-load";

const COLLECT_STATUSES = new Set(["unknown", "disabled", "pending", "collecting", "finalizing", "archiving", "archived", "missed"]);
const EVENT_STATUSES = new Set(["feature", "nowOn", "aggregation", "result", "end"]);

export function collectStatusKey(status: string | undefined): string {
  return status && COLLECT_STATUSES.has(status) ? status : "unknown";
}

export function eventStatusKey(status: string | undefined): string | null {
  return status && EVENT_STATUSES.has(status) ? status : null;
}

const dotTone: Record<string, string> = {
  collecting: "bg-success-text",
  finalizing: "bg-primary",
  archiving: "bg-primary",
  archived: "bg-muted",
  pending: "bg-category1",
};

export function ArenaStatusDot({ status }: { status: string | undefined }) {
  return <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone[status ?? ""] ?? "bg-divider"}`} aria-hidden="true" />;
}

export function ArenaNotice({ locale, kind, onRetry, compact = false }: {
  locale: AppLocale;
  kind: ArenaLoadErrorKind;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const notCollected = kind === "notCollected";
  const titleKey = notCollected
    ? "arenaRanking.errors.notCollected"
    : kind === "pending"
      ? "arenaRanking.errors.pending"
      : `music.ranking.errors.${kind}`;
  const hintKey = notCollected
    ? "arenaRanking.errors.notCollectedHint"
    : kind === "pending"
      ? "arenaRanking.errors.pendingHint"
      : `music.ranking.errors.${kind}Hint`;
  const title = t(locale, titleKey);
  const hint = t(locale, hintKey);
  return (
    <div className={compact ? "px-2 py-4 text-center" : "paper p-4 text-center"} role="status">
      <p className={compact ? "text-label text-ink" : "text-subtitle text-ink"}>{title}</p>
      <p className="mx-auto mt-2 max-w-lg text-caption leading-6 text-muted">{hint}</p>
      {onRetry && !notCollected && (
        <div className="mt-4 flex justify-center">
          <button type="button" onClick={onRetry} className="button button-secondary button-small">
            {t(locale, "music.ranking.retry")}
          </button>
        </div>
      )}
    </div>
  );
}
