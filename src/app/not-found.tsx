import { headers } from "next/headers";
import BreadcrumbSync from "@/components/shell/BreadcrumbSync";
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from "@/config/locales";
import { siteConfig } from "@/config/site";
import { t } from "@/i18n";
import { getLocaleFromPathname, localizePath, stripLocaleFromPathname } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";

export default async function NotFound() {
  const reqHeaders = await headers();
  const rawLocale = reqHeaders.get("x-moenotes-locale");
  const rawPathname = reqHeaders.get("x-moenotes-pathname") || "/";
  const locale: AppLocale =
    rawLocale && isAppLocale(rawLocale) ? rawLocale : getLocaleFromPathname(rawPathname) || DEFAULT_LOCALE;
  const canonicalPath = stripLocaleFromPathname(rawPathname);

  return (
    <>
      <BreadcrumbSync locale={locale} pathname={canonicalPath} />
      <section className="paper max-w-xl p-4 sm:p-6">
        <h1 className="text-heading"><span className="mr-2 text-primary">404</span>{t(locale, "notFound.metaTitle")}</h1>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={localizePath(getRoutePathById("home"), locale)} className="button button-primary">{t(locale, "notFound.home")}</a>
          <a href={siteConfig.contact.bugReportUrl} className="button button-flat">{t(locale, "notFound.feedback")}</a>
        </div>
      </section>
    </>
  );
}
