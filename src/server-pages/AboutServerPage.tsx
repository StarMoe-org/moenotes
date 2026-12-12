import PageHeader from "@/components/shell/PageHeader";
import type { AppLocale } from "@/config/locales";
import { LICENSE_URLS, siteConfig } from "@/config/site";
import { t } from "@/i18n";

const licenses = [
  { key: "openSource", href: siteConfig.repository },
  { key: "assets", href: LICENSE_URLS.cc },
];

export default function AboutServerPage({ locale }: { locale: AppLocale }) {
  const { discord } = siteConfig.community;

  return (
    <PageHeader locale={locale} titleKey="seo.about.title">
      <article className="paper max-w-4xl divide-y divide-divider text-sm leading-6 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-4 p-4 sm:px-6">
          <a href={siteConfig.developerUrl} target="_blank" rel="noopener noreferrer">
            <img src="/assets/StarMoe.svg" width={120} height={33} alt={siteConfig.author} />
          </a>
          <p className="min-w-0 flex-[1_1_20rem]">{t(locale, "about.introduction")}</p>
        </div>

        {licenses.map(({ key, href }) => (
          <section key={key} className="p-4 sm:px-6">
            <h2 className="text-subtitle">{t(locale, `about.${key}Title`)}</h2>
            <p className="my-2" dangerouslySetInnerHTML={{ __html: t(locale, `about.${key}Desc`) }} />
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
              {t(locale, `about.${key}Link`)}
            </a>
          </section>
        ))}

        <section className="p-4 sm:px-6">
          <h2 className="text-subtitle">{t(locale, "about.communityTitle")}</h2>
          <p className="mt-2">{t(locale, "about.communityDesc", { name: discord.name })}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <a href={discord.url} target="_blank" rel="noopener noreferrer" className="button button-primary">
              {t(locale, "about.discordLink")}
            </a>
            <a href={siteConfig.repository} target="_blank" rel="noopener noreferrer" className="button button-flat">
              {t(locale, "about.githubLink")}
            </a>
          </div>
        </section>
      </article>
    </PageHeader>
  );
}
