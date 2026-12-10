import type { ReactNode } from "react";
import AppShellClient from "@/components/shell/AppShellClient";
import BackgroundPattern from "@/components/shell/BackgroundPattern";
import BrowserNotice from "@/components/shell/BrowserNotice";
import { DEFAULT_LOCALE, HTML_LANG, type AppLocale } from "@/config/locales";
import { feedbackCallLocale, getFeedbackCall } from "@/i18n/announcements/feedback-call";
import { getBuildThemeBandsByLocale } from "@/lib/masterdata/build-data";
import { buildSidebarScrollBootstrapScript } from "@/lib/settings/apply-theme";
import type { BreadcrumbDetail } from "@/types/route";

interface AppShellProps {
  locale: AppLocale;
  pathname: string;
  breadcrumbDetail?: BreadcrumbDetail | undefined;
  children: ReactNode;
}

export default async function AppShell({ locale, pathname, breadcrumbDetail, children }: AppShellProps) {
  const sidebarScrollScript = buildSidebarScrollBootstrapScript();
  const themeBandsByLocale = await getBuildThemeBandsByLocale();
  const defaultThemeBands = themeBandsByLocale[DEFAULT_LOCALE] ?? [];
  const announcement = getFeedbackCall(locale);
  const announcementLang = HTML_LANG[feedbackCallLocale(locale)];

  return (
    <>
      <BrowserNotice locale={locale} />
      <BackgroundPattern />
      <AppShellClient
        initialLocale={locale}
        initialPathname={pathname}
        initialBreadcrumbDetail={breadcrumbDetail}
        sidebarScrollSlot={
          <script data-cfasync="false" dangerouslySetInnerHTML={{ __html: sidebarScrollScript }} />
        }
        themeBandsByLocale={themeBandsByLocale}
        defaultThemeBands={defaultThemeBands}
        announcement={announcement}
        announcementLang={announcementLang}
      >
        {children}
      </AppShellClient>
    </>
  );
}
