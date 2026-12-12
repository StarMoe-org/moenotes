import AccountPanel from "@/components/account/AccountPanel";
import OpenPlatformDocsRedirect from "@/components/account/OpenPlatformDocsRedirect";
import OpenPlatformPage from "@/components/account/OpenPlatformPage";
import PlayerPageView from "@/components/account/PlayerPageView";
import GuideView from "@/components/chart-data/GuideView";
import PageHeader from "@/components/shell/PageHeader";
import type { AppLocale } from "@/config/locales";
import { openPlatformDocsUrl } from "@/config/site";
import { t } from "@/i18n";
import { getBoxTutorial } from "@/i18n/guides/box-tutorial";
import { localizePath } from "@/i18n/routing";
import { getAvatarBands } from "@/lib/account/avatar-options";
import { resolveDocsUrl } from "@/lib/account/docs-url";
import { playerRanksOf } from "@/lib/account/player-profile";
import { getProfileCards } from "@/lib/account/profile-cards";
import { getBuildProgressionReferences } from "@/lib/masterdata/build-progression";
import { getRoutePathById } from "@/lib/route/registry";

export async function AccountServerPage({ locale }: { locale: AppLocale }) {
  const [bands, cards, progression] = await Promise.all([getAvatarBands(locale), getProfileCards(locale), getBuildProgressionReferences()]);
  const boxLink = (
    <a href={localizePath(getRoutePathById("card-box"), locale)} className="button button-flat">
      {t(locale, "deckWorkspace.boxTitle")}
    </a>
  );
  return (
    <PageHeader locale={locale} titleKey="account.title" titleBadge={boxLink}>
      <AccountPanel locale={locale} bands={bands} cards={cards} playerRanks={playerRanksOf(progression)} />
    </PageHeader>
  );
}

export function OpenPlatformServerPage({ locale }: { locale: AppLocale }) {
  return <OpenPlatformPage locale={locale} />;
}

export function BoxGuideServerPage({ locale }: { locale: AppLocale }) {
  return (
    <PageHeader locale={locale} titleKey="deckWorkspace.boxGuide.title">
      <div className="mn-cd">
        <div className="mn-cd-main">
          <GuideView guide={getBoxTutorial(locale)} />
        </div>
      </div>
    </PageHeader>
  );
}

export function OpenPlatformDocsServerPage({ locale }: { locale: AppLocale }) {
  const target = resolveDocsUrl(openPlatformDocsUrl, locale);
  const consolePath = localizePath(getRoutePathById("open-platform"), locale);
  return (
    <PageHeader locale={locale} titleKey="openPlatform.docs.title">
      <section
        className="paper max-w-3xl p-4"
        data-docs-migration=""
        data-docs-base={target ? openPlatformDocsUrl : undefined}
        data-docs-locale={locale}
      >
        <p className="text-sm">{t(locale, target ? "openPlatform.docsMoved" : "openPlatform.docsPending")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {target && (
            <a data-docs-target="" className="button button-primary" href={target}>
              {t(locale, "openPlatform.docs.title")}
            </a>
          )}
          <a className="button button-flat" href={consolePath}>{t(locale, "openPlatform.developer")}</a>
        </div>
      </section>
      <OpenPlatformDocsRedirect base={target ? openPlatformDocsUrl : undefined} locale={locale} />
    </PageHeader>
  );
}

export async function PlayerServerPage({ locale }: { locale: AppLocale }) {
  const [cards, progression] = await Promise.all([getProfileCards(locale), getBuildProgressionReferences()]);
  return (
    <PageHeader locale={locale} titleKey="player.title">
      <PlayerPageView locale={locale} cards={cards} playerRanks={playerRanksOf(progression)} />
    </PageHeader>
  );
}
