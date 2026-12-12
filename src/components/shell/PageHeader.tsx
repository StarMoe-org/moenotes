import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { CollectionFilter } from "@/components/shared/CollectionToolbar";

interface PageHeaderProps {
  locale: AppLocale;
  titleKey: string;
  hideHeader?: boolean;
  showFilter?: boolean;
  titleBadge?: ReactNode;
  children?: ReactNode;
}

export default function PageHeader({ locale, titleKey, hideHeader, showFilter, titleBadge, children }: PageHeaderProps) {
  return (
    <>
      {!hideHeader && (
        <header className="page-heading flex flex-wrap items-center gap-3">
          <h1>{t(locale, titleKey)}</h1>
          {titleBadge}
          {showFilter && <div className="ml-auto"><CollectionFilter locale={locale} /></div>}
        </header>
      )}
      {children}
    </>
  );
}
