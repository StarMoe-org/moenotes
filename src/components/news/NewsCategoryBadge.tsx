import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { NewsCategory } from "@/lib/game-api/announcements";

const toneByCategory: Record<NewsCategory, string> = {
  maintenance: "bg-primary-light text-primary-text",
  bug: "bg-error-light text-error-text",
  campaign: "bg-category1-light text-muted",
  update: "bg-success-light text-success-text",
  gacha: "bg-tertiary-light text-tertiary-text",
  other: "bg-track text-muted",
};

export default function NewsCategoryBadge({ locale, category }: { locale: AppLocale; category: NewsCategory }) {
  return (
    <span className={`inline-flex items-center rounded-[2px] px-2 py-0.5 text-caption ${toneByCategory[category]}`}>
      {t(locale, `news.category.${category}`)}
    </span>
  );
}
