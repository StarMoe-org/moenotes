import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import "@/styles/sirius-loader.css";

export function SiriusIcon({ className = "h-4 w-4" }: { className?: string; spacious?: boolean }) {
  return (
    <svg className={`spinner ${className}`} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle className="spinner-track" cx="24" cy="24" r="20" />
      <circle className="spinner-arc" cx="24" cy="24" r="20" />
    </svg>
  );
}

export default function SiriusLoader({ locale, label, compact = false, className = "" }: {
  locale: AppLocale;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const text = label ?? t(locale, "loader.loading");
  return (
    <span className={`loader ${compact ? "loader-compact" : "loader-block"} ${className}`} role="status" aria-label={text}>
      <SiriusIcon className={compact ? "h-6 w-6" : "h-12 w-12"} />
      {compact || label ? <span className="loader-label" aria-hidden="true">{text.replace(/(?:\.{3}|…)+$/, "")}</span> : null}
    </span>
  );
}
