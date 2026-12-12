import OpenPlatformPanel from "@/components/account/OpenPlatformPanel";
import PageHeader from "@/components/shell/PageHeader";
import type { AppLocale } from "@/config/locales";
import { openPlatformDocsUrl } from "@/config/site";
import { t } from "@/i18n";

export default function OpenPlatformPage({ locale }: { locale: AppLocale }) {
  const docsLink = (
    <a className="button button-flat" href={openPlatformDocsUrl}>
      {t(locale, "openPlatform.docs.title")}
    </a>
  );
  return (
    <PageHeader locale={locale} titleKey="openPlatform.title" titleBadge={docsLink}>
      <OpenPlatformPanel locale={locale} />
    </PageHeader>
  );
}
