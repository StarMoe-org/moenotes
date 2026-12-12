import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";

export default function LimitedChip({ locale }: { locale: AppLocale }) {
  return (
    <span className="inline-flex items-center rounded-[2px] bg-tertiary-light px-2 py-1 text-caption text-tertiary-text">
      {t(locale, "gacha.limited")}
    </span>
  );
}
