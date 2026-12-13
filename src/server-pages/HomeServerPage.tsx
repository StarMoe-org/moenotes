import HomeAnnouncement from "@/components/home/HomeAnnouncement";
import HomeBlog from "@/components/home/HomeBlog";
import HomeCarousel from "@/components/home/HomeCarousel";
import HomeHighlights from "@/components/home/HomeHighlights";
import HomeLayoutEditor from "@/components/home/HomeLayoutEditor";
import HomeUpdates, { type HomeAvailability } from "@/components/home/HomeUpdates";
import RouteGlyph from "@/components/shared/RouteGlyph";
import SectionHeading from "@/components/shared/SectionHeading";
import { HTML_LANG, type AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { feedbackCallLocale, getFeedbackCall } from "@/i18n/announcements/feedback-call";
import { localizePath } from "@/i18n/routing";
import { getHomeBlogFeed } from "@/lib/home/blog";
import { getBuildCards, getBuildHomeData, getBuildMusic, getBuildSupportCards } from "@/lib/masterdata/build-data";
import { getBuildServers } from "@/lib/masterdata/build-servers";
import { getNavChildren, getNavigationGroups } from "@/lib/route/registry";
import { pickFacet, valueForServer } from "@/lib/servers/facets";

export default async function HomeServerPage({ locale }: { locale: AppLocale }) {
  const [data, servers, music, cards, supportCards, blog] = await Promise.all([
    getBuildHomeData(locale),
    getBuildServers(),
    getBuildMusic(locale),
    getBuildCards(locale),
    getBuildSupportCards(locale),
    getHomeBlogFeed(locale),
  ]);

  const slides = pickFacet(data, ["slides"]);
  const updates = pickFacet(data, ["rewards", "latestMusic", "latestCards", "latestSupportCards"]);
  const highlights = pickFacet(data, ["events", "birthdays"]);

  const listed = (key: "latestMusic" | "latestCards" | "latestSupportCards") =>
    new Set(data.servers.flatMap((server) => valueForServer(data, server)[key].map((entry) => entry.id)));
  const serversOf = (entries: ReadonlyArray<{ id: number; servers: GameServer[] }>, ids: Set<number>): Record<number, GameServer[]> =>
    Object.fromEntries(entries.filter((entry) => ids.has(entry.id)).map((entry) => [entry.id, entry.servers]));

  const availability: HomeAvailability = {
    music: serversOf(music, listed("latestMusic")),
    cards: serversOf(cards, listed("latestCards")),
    supportCards: serversOf(supportCards, listed("latestSupportCards")),
  };

  return (
    <>
      <h1 className="sr-only">{t(locale, "home.heading")}</h1>
      <HomeLayoutEditor
        locale={locale}
        servers={servers}
        announcement={<HomeAnnouncement call={getFeedbackCall(locale)} lang={HTML_LANG[feedbackCallLocale(locale)]} />}
        modules={{
          now: (
            <section aria-labelledby="home-now">
              <SectionHeading id="home-now" title={t(locale, "home.now")} />
              <HomeCarousel locale={locale} home={slides} />
            </section>
          ),
          event: <HomeHighlights locale={locale} home={highlights} module="event" />,
          birthdays: <HomeHighlights locale={locale} home={highlights} module="birthdays" />,
          rewards: <HomeUpdates locale={locale} home={updates} module="rewards" />,
          blog: blog && <HomeBlog locale={locale} feed={blog} />,
          music: <HomeUpdates locale={locale} home={updates} module="music" availability={availability} />,
          cards: <HomeUpdates locale={locale} home={updates} module="cards" availability={availability} />,
          shortcuts: <Shortcuts locale={locale} />,
        }}
      />
    </>
  );
}

function Shortcuts({ locale }: { locale: AppLocale }) {
  const routes = getNavigationGroups().flatMap((group) => {
    const children = getNavChildren(group);
    return children.length > 0 ? children : [group];
  });

  return (
    <nav aria-labelledby="home-shortcuts">
      <SectionHeading id="home-shortcuts" title={t(locale, "home.shortcuts")} />
      <ul className="paper grid grid-cols-2 gap-px p-1 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {routes.map((route) => (
          <li key={route.id} className="min-w-0">
            <a
              href={localizePath(route.path, locale)}
              className="interactive flex min-h-12 min-w-0 items-center gap-3 px-3 py-2 text-sm text-ink hover:text-primary"
            >
              <RouteGlyph icon={route.nav && route.nav.icon ? route.nav.icon : "sparkles"} routeId={route.id} className="h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{t(locale, route.labelKey)}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
