"use client";

import { useMemo } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import ServerScope from "@/components/shared/ServerScope";
import DetailHero from "@/components/shared/DetailHero";
import EntityPager from "@/components/shared/EntityPager";
import { HelpCarousels, HelpRichText } from "@/components/help/HelpParts";
import { helpTopicPath } from "@/lib/help/paths";
import type { HelpTopicDetail } from "@/lib/masterdata/build-help";
import { getRoutePathById } from "@/lib/route/registry";
import { valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useContentServer } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  servers: GameServer[];
  detail: ServerFacetedValue<HelpTopicDetail> | null;
}

export default function HelpDetail({ locale, servers, detail }: Props) {
  const server = useContentServer(locale, servers);
  const shown = useMemo(() => (detail ? valueForServer(detail, server) : null), [detail, server]);
  if (!detail || !shown) {
    return (
      <div className="space-y-4">
        <DetailHero title={t(locale, "seo.helpDetail.title")} />
        <p className="paper p-4 text-sm text-muted" role="status">{t(locale, "help.empty")}</p>
      </div>
    );
  }
  const { topic, category, siblings } = shown;
  const index = siblings.findIndex((entry) => entry.id === topic.id);
  const previous = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 ? siblings[index + 1] : undefined;
  const categoryHref = `${localizePath(getRoutePathById("help"), locale)}?category=${topic.categoryId}`;

  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={detail.servers}>
      <article className="max-w-4xl space-y-4">
        <DetailHero
          title={topic.title}
          eyebrow={<a href={categoryHref} className="text-primary hover:underline">{topic.categoryTitle}</a>}
        />
        <div className="paper p-4 sm:px-6">
          <HelpRichText value={topic.body} className="text-sm leading-6" />
          {category && category.carousels.length > 0 && (
            <section className="mt-4 border-t border-divider pt-4">
              <h2 className="mb-2 text-subtitle">{t(locale, "help.guides")}</h2>
              <HelpCarousels locale={locale} carousels={category.carousels} />
            </section>
          )}
        </div>
        <EntityPager
          locale={locale}
          listRouteId="help"
          {...(previous ? { previous: { href: helpTopicPath(previous.id), title: previous.title } } : {})}
          {...(next ? { next: { href: helpTopicPath(next.id), title: next.title } } : {})}
        />
      </article>
    </ServerScope>
  );
}
