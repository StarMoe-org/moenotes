import BackgroundsExplorer from "@/components/backgrounds/BackgroundsExplorer";
import BandItemsExplorer from "@/components/band-items/BandItemsExplorer";
import CalendarView from "@/components/calendar/CalendarView";
import CardsExplorer from "@/components/cards/CardsExplorer";
import CharactersExplorer from "@/components/characters/CharactersExplorer";
import ComicsExplorer from "@/components/comics/ComicsExplorer";
import EventsExplorer from "@/components/events/EventsExplorer";
import ExchangeExplorer from "@/components/exchange/ExchangeExplorer";
import GachaExplorer from "@/components/gacha/GachaExplorer";
import HelpExplorer from "@/components/help/HelpExplorer";
import ItemsExplorer from "@/components/items/ItemsExplorer";
import MissionsExplorer from "@/components/missions/MissionsExplorer";
import MusicExplorer from "@/components/music/MusicExplorer";
import RealLivesView from "@/components/real-lives/RealLivesView";
import RewardsExplorer from "@/components/rewards/RewardsExplorer";
import RouteGlyph from "@/components/shared/RouteGlyph";
import PageHeader from "@/components/shell/PageHeader";
import ShopExplorer from "@/components/shop/ShopExplorer";
import SkillsExplorer from "@/components/skills/SkillsExplorer";
import StampsExplorer from "@/components/stamps/StampsExplorer";
import StoryExplorer from "@/components/story/StoryExplorer";
import { isReleaseFacetPublicAcrossServers, isReleaseFacetReleasedAcrossServers, isStoryReleasedAcrossServers, isStoryReleasedAt } from "@/lib/story/release";
import { getBuildReleasedCharacterIds } from "@/lib/characters/release";
import { valueForServer, type ServerFaceted, type ServerFacetedValue } from "@/lib/servers/facets";
import { inStorySection, type StorySection } from "@/lib/story/sections";
import SupportCardsExplorer from "@/components/support-cards/SupportCardsExplorer";
import TgwCardView from "@/components/tgw-card/TgwCardView";
import TitlesExplorer from "@/components/titles/TitlesExplorer";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { siteConfig } from "@/config/site";
import { t } from "@/i18n";
import { getLegalTexts } from "@/i18n/legal";
import { localizePath } from "@/i18n/routing";
import { calendarDayAt, monthKey, monthOf } from "@/lib/calendar/model";
import { deckEngine } from "@/config/assets";
import { getBuildArenaCatalogs } from "@/lib/masterdata/build-arena";
import { getBuildCalendar } from "@/lib/masterdata/build-calendar";
import { getBuildCardSkillNames } from "@/lib/masterdata/build-card-skill-names";
import { getBuildCatalogCounts, getBuildCatalogCovers } from "@/lib/masterdata/build-catalog";
import {
  getBuildBackgrounds,
  getBuildBandItems,
  getBuildBandNames,
  getBuildCards,
  getBuildCharacters,
  getBuildComics,
  getBuildDegrees,
  getBuildEvents,
  getBuildExchange,
  getBuildGachas,
  getBuildItems,
  getBuildMusic,
  getBuildRewardEntries,
  getBuildStamps,
  getBuildStories,
  getBuildStoryReaderLookup,
  getBuildSupportCards,
} from "@/lib/masterdata/build-data";
import { getBuildHelp } from "@/lib/masterdata/build-help";
import { getBuildLimitedMissionGroups, getBuildRegularMissions } from "@/lib/masterdata/build-missions";
import { getBuildMusicCategories } from "@/lib/masterdata/build-music";
import { getBuildProgressionReferences } from "@/lib/masterdata/build-progression";
import { getBuildRealLives } from "@/lib/masterdata/build-real-lives";
import { getBuildServers } from "@/lib/masterdata/build-servers";
import { getBuildShops } from "@/lib/masterdata/build-shop";
import { getBuildSkillDictionaries } from "@/lib/masterdata/build-skill-dictionary";
import { getBuildTgwCard } from "@/lib/masterdata/build-vip";
import { getNavChildren } from "@/lib/route/registry";
import { MASTER_TIME_ZONE } from "@/lib/schedule";
import type { AppRoute } from "@/types/route";

function releasedFacets<T extends { startAt: string }>(entries: ServerFaceted<T>[], now: number): ServerFaceted<T>[] {
  return entries.filter((entry) => isReleaseFacetReleasedAcrossServers(entry, now));
}

/** Catalogs whose entries may be permanent (titles, gachas, passes): an entry no region dates stays listed. */
function publicFacets<T extends { startAt: string }>(entries: ServerFaceted<T>[], now: number): ServerFaceted<T>[] {
  return entries.filter((entry) => isReleaseFacetPublicAcrossServers(entry, now));
}

function releasedCalendar<T extends { entries: Array<{ id: string; startAt: string }> }>(data: ServerFacetedValue<T>, now: number): ServerFacetedValue<T> {
  const datesByEntry = new Map<string, Map<GameServer, string>>();
  for (const server of data.servers) {
    for (const entry of valueForServer(data, server).entries) {
      const dates = datesByEntry.get(entry.id) ?? new Map<GameServer, string>();
      dates.set(server, entry.startAt);
      datesByEntry.set(entry.id, dates);
    }
  }
  const publicIds = new Set([...datesByEntry].flatMap(([id, dates]) =>
    dates.size > 0 && [...dates.values()].every((date) => isStoryReleasedAt(date, now)) ? [id] : [],
  ));
  const filter = (value: Partial<T>): Partial<T> => {
    const entries = value.entries;
    return Array.isArray(entries) ? { ...value, entries: entries.filter((entry) => publicIds.has(entry.id)) } as Partial<T> : value;
  };
  const serverVariants = Object.fromEntries(Object.entries(data.serverVariants ?? {}).map(([server, value]) => [server, filter(value)])) as ServerFacetedValue<T>["serverVariants"];
  return {
    value: filter(data.value) as T,
    servers: data.servers,
    ...(serverVariants && Object.keys(serverVariants).length > 0 ? { serverVariants } : {}),
  };
}

export async function CardsServerPage({ locale }: { locale: AppLocale }) {
  const [allCards, servers, skillNames] = await Promise.all([
    getBuildCards(locale),
    getBuildServers(),
    getBuildCardSkillNames(locale),
  ]);
  const cards = releasedFacets(allCards, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.cards">
      <CardsExplorer
        locale={locale}
        initialCards={cards}
        servers={servers}
        skillNames={skillNames}
      />
    </PageHeader>
  );
}

export async function SkillsServerPage({ locale }: { locale: AppLocale }) {
  const [allCards, bandNames, servers, skillDictionaries] = await Promise.all([
    getBuildCards(locale),
    getBuildBandNames(locale),
    getBuildServers(),
    getBuildSkillDictionaries(locale),
  ]);
  const cards = releasedFacets(allCards, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.skills">
      <SkillsExplorer
        locale={locale}
        servers={servers}
        initialCards={cards}
        bands={bandNames}
        skillDictionaries={skillDictionaries}
      />
    </PageHeader>
  );
}

export async function SupportCardsServerPage({ locale }: { locale: AppLocale }) {
  const [allCards, servers, skillNames] = await Promise.all([
    getBuildSupportCards(locale),
    getBuildServers(),
    getBuildCardSkillNames(locale),
  ]);
  const cards = releasedFacets(allCards, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.supportCards">
      <SupportCardsExplorer servers={servers} locale={locale} initialSupportCards={cards} skillNames={skillNames} />
    </PageHeader>
  );
}

export async function MusicServerPage({ locale }: { locale: AppLocale }) {
  const [allSongs, categories, servers] = await Promise.all([
    getBuildMusic(locale),
    getBuildMusicCategories(locale),
    getBuildServers(),
  ]);
  const songs = releasedFacets(allSongs, Date.now());
  const categoryNames: Array<[number, string]> = categories.map((category) => [category.id, category.name]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.music">
      <MusicExplorer servers={servers} locale={locale} initialSongs={songs} categories={categoryNames} />
    </PageHeader>
  );
}

export async function CharactersServerPage({ locale }: { locale: AppLocale }) {
  const [allCharacters, servers] = await Promise.all([getBuildCharacters(locale), getBuildServers()]);
  const releasedCharacterIds = await getBuildReleasedCharacterIds(locale);
  const characters = {
    ...allCharacters,
    characters: allCharacters.characters.filter((character) => releasedCharacterIds.has(character.id)),
  };
  const releasedBandIds = new Set(characters.characters.map((character) => character.bandId));
  characters.bands = characters.bands.filter((band) => releasedBandIds.has(band.id));
  return (
    <PageHeader locale={locale} titleKey="nav.items.characters" showFilter>
      <CharactersExplorer servers={servers} locale={locale} initialCharacters={characters} />
    </PageHeader>
  );
}

export async function EventsServerPage({ locale }: { locale: AppLocale }) {
  const [allEvents, { characters, bands }, servers, arenaCatalogs, releasedCharacterIds] = await Promise.all([
    getBuildEvents(locale),
    getBuildCharacters(locale),
    getBuildServers(),
    getBuildArenaCatalogs(locale),
    getBuildReleasedCharacterIds(locale),
  ]);
  const events = releasedFacets(allEvents, Date.now());
  const publicBandIds = new Set(characters.filter((character) => releasedCharacterIds.has(character.id)).map((character) => character.bandId));
  const bandOptions: Array<[number, string]> = bands.filter((band) => publicBandIds.has(band.id)).map((band) => [band.id, band.name]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.eventList" showFilter>
      <EventsExplorer
        servers={servers}
        locale={locale}
        initialEvents={events}
        bands={bandOptions}
        arenaCatalogs={arenaCatalogs}
      />
    </PageHeader>
  );
}

export async function GachaServerPage({ locale }: { locale: AppLocale }) {
  const [allGachas, { characters, bands }, servers, releasedCharacterIds] = await Promise.all([
    getBuildGachas(locale),
    getBuildCharacters(locale),
    getBuildServers(),
    getBuildReleasedCharacterIds(locale),
  ]);
  const gachas = publicFacets(allGachas, Date.now());
  const publicBandIds = new Set(characters.filter((character) => releasedCharacterIds.has(character.id)).map((character) => character.bandId));
  const bandOptions: Array<[number, string]> = bands.filter((band) => publicBandIds.has(band.id)).map((band) => [band.id, band.name]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.gacha" showFilter>
      <GachaExplorer servers={servers} locale={locale} initialGachas={gachas} bands={bandOptions} />
    </PageHeader>
  );
}

export async function CalendarServerPage({ locale }: { locale: AppLocale }) {
  const [calendar, { characters }, servers, releasedCharacterIds] = await Promise.all([
    getBuildCalendar(locale),
    getBuildCharacters(locale),
    getBuildServers(),
    getBuildReleasedCharacterIds(locale),
  ]);
  const now = Date.now();
  const data = releasedCalendar(calendar.data, now);
  const birthdays = calendar.birthdays.filter((birthday) => releasedCharacterIds.has(birthday.characterId));
  const characterOptions = characters
    .filter((character) => releasedCharacterIds.has(character.id))
    .map((character) => ({ id: character.id, name: character.name }));
  const buildMonth = monthKey(monthOf(calendarDayAt(now, MASTER_TIME_ZONE)));
  return (
    <PageHeader locale={locale} titleKey="nav.items.calendar">
      <CalendarView
        locale={locale}
        data={data}
        birthdays={birthdays}
        servers={servers}
        characters={characterOptions}
        buildMonth={buildMonth}
      />
    </PageHeader>
  );
}

export async function StoryServerPage({
  locale,
  category,
  titleKey,
}: {
  locale: AppLocale;
  category: StorySection;
  titleKey: string;
}) {
  const [allStories, readerLookup, servers, characterData] = await Promise.all([
    getBuildStories(locale),
    category === "main" || category === "event"
      ? getBuildStoryReaderLookup()
      : Promise.resolve({ characters: [], texts: [] }),
    getBuildServers(),
    // Include bands without event chapters in the event filter.
    category === "event" ? getBuildCharacters(locale) : Promise.resolve(null),
  ]);
  const now = Date.now();
  const stories = allStories.filter((story) => isStoryReleasedAcrossServers(story, now) && inStorySection(category, story));
  const releasedCharacterIds = new Set(stories.flatMap((story) => story.characterIds));
  const readerCharacters = readerLookup.characters.filter((character) => releasedCharacterIds.has(character.id));
  const readerTextIds = new Set(readerCharacters.flatMap((character) => [character.nameTextID, character.shortNameTextID]));
  const readerTexts = readerLookup.texts.filter((text) => readerTextIds.has(text.id));
  const bands: Array<[number, string]> = characterData ? characterData.bands.map((band) => [band.id, band.name]) : [];
  return (
    <PageHeader locale={locale} titleKey={titleKey}>
      <StoryExplorer
        locale={locale}
        servers={servers}
        bands={bands}
        initialCategory={category}
        initialStories={stories}
        initialCharacters={readerCharacters}
        initialTexts={readerTexts}
      />
    </PageHeader>
  );
}

export async function ItemsServerPage({ locale }: { locale: AppLocale }) {
  const [items, servers] = await Promise.all([getBuildItems(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.items" showFilter>
      <ItemsExplorer servers={servers} locale={locale} initialItems={items} />
    </PageHeader>
  );
}

export async function BandItemsServerPage({ locale }: { locale: AppLocale }) {
  const [bandItems, bandNames, servers] = await Promise.all([
    getBuildBandItems(locale),
    getBuildBandNames(locale),
    getBuildServers(),
  ]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.bandItems" showFilter>
      <BandItemsExplorer servers={servers} locale={locale} initialItems={bandItems} initialBandNames={bandNames} />
    </PageHeader>
  );
}

export async function StampsServerPage({ locale }: { locale: AppLocale }) {
  const [allStamps, bandNames, servers] = await Promise.all([
    getBuildStamps(locale),
    getBuildBandNames(locale),
    getBuildServers(),
  ]);
  const stamps = releasedFacets(allStamps, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.stamps" showFilter>
      <StampsExplorer servers={servers} locale={locale} initialStamps={stamps} initialBandNames={bandNames} />
    </PageHeader>
  );
}

export async function ComicsServerPage({ locale }: { locale: AppLocale }) {
  const [allComics, bandNames, servers] = await Promise.all([
    getBuildComics(locale),
    getBuildBandNames(locale),
    getBuildServers(),
  ]);
  const comics = releasedFacets(allComics, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.comics" showFilter>
      <ComicsExplorer servers={servers} locale={locale} initialComics={comics} initialBandNames={bandNames} />
    </PageHeader>
  );
}

export async function TitlesServerPage({ locale }: { locale: AppLocale }) {
  const [allTitles, { characters, bands }, servers, releasedCharacterIds] = await Promise.all([
    getBuildDegrees(locale),
    getBuildCharacters(locale),
    getBuildServers(),
    getBuildReleasedCharacterIds(locale),
  ]);
  const titles = publicFacets(allTitles, Date.now());
  const publicCharacters = characters.filter((character) => releasedCharacterIds.has(character.id));
  const publicBandIds = new Set(publicCharacters.map((character) => character.bandId));
  const bandOptions: Array<[number, string]> = bands.filter((band) => publicBandIds.has(band.id)).map((band) => [band.id, band.name]);
  const characterOptions = publicCharacters.map((character) => ({ id: character.id, name: character.name, bandId: character.bandId }));
  return (
    <PageHeader locale={locale} titleKey="nav.items.titles" showFilter>
      <TitlesExplorer servers={servers} locale={locale} initialTitles={titles} bands={bandOptions} characters={characterOptions} />
    </PageHeader>
  );
}

export async function BackgroundsServerPage({ locale }: { locale: AppLocale }) {
  const [backgrounds, servers] = await Promise.all([getBuildBackgrounds(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.backgrounds" showFilter>
      <BackgroundsExplorer servers={servers} locale={locale} initialBackgrounds={backgrounds} />
    </PageHeader>
  );
}

export async function ExchangeServerPage({ locale }: { locale: AppLocale }) {
  const [categories, servers] = await Promise.all([getBuildExchange(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.exchange">
      <ExchangeExplorer servers={servers} locale={locale} initialCategories={categories} />
    </PageHeader>
  );
}

export async function RewardsServerPage({ locale }: { locale: AppLocale }) {
  const [allEntries, servers] = await Promise.all([getBuildRewardEntries(locale), getBuildServers()]);
  const entries = publicFacets(allEntries, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.rewards" showFilter>
      <RewardsExplorer servers={servers} locale={locale} initialEntries={entries} />
    </PageHeader>
  );
}

export async function ShopServerPage({ locale }: { locale: AppLocale }) {
  const [allShops, servers] = await Promise.all([getBuildShops(locale), getBuildServers()]);
  const shops = releasedFacets(allShops, Date.now());
  return (
    <PageHeader locale={locale} titleKey="nav.items.shop">
      <ShopExplorer servers={servers} locale={locale} initialShops={shops} />
    </PageHeader>
  );
}

export async function MissionsServerPage({ locale }: { locale: AppLocale }) {
  const [categories, limitedGroups, servers] = await Promise.all([
    getBuildRegularMissions(locale),
    getBuildLimitedMissionGroups(locale),
    getBuildServers(),
  ]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.missions">
      <MissionsExplorer servers={servers} locale={locale} categories={categories} limitedGroups={limitedGroups} />
    </PageHeader>
  );
}

export async function TgwCardServerPage({ locale }: { locale: AppLocale }) {
  const [card, servers] = await Promise.all([getBuildTgwCard(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.tgwCard">
      <TgwCardView servers={servers} locale={locale} card={card} />
    </PageHeader>
  );
}

export async function RealLivesServerPage({ locale }: { locale: AppLocale }) {
  const [lives, servers] = await Promise.all([getBuildRealLives(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.realLives">
      <RealLivesView servers={servers} locale={locale} lives={lives} />
    </PageHeader>
  );
}

export async function HelpServerPage({ locale }: { locale: AppLocale }) {
  const [help, servers, progressionByServer] = await Promise.all([
    getBuildHelp(locale),
    getBuildServers(),
    getBuildProgressionReferences(),
  ]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.help">
      <HelpExplorer
        locale={locale}
        servers={servers}
        categories={help.categories}
        topics={help.topics}
        tips={help.tips}
        faq={help.faq}
        progressionByServer={progressionByServer}
      />
    </PageHeader>
  );
}

export async function GroupLandingServerPage({
  locale,
  group,
  isGroupLanding,
}: {
  locale: AppLocale;
  group: AppRoute;
  isGroupLanding: boolean;
}) {
  if (!isGroupLanding) {
    return <PageHeader locale={locale} titleKey={group.labelKey} />;
  }
  const children = getNavChildren(group);
  const [counts, covers] = await Promise.all([getBuildCatalogCounts(locale), getBuildCatalogCovers(locale)]);

  return (
    <PageHeader locale={locale} titleKey={group.labelKey}>
      <ul className="paper grid grid-cols-1 gap-x-4 px-4 md:grid-cols-2 xl:grid-cols-3">
        {children.map((item) => {
          const cover = covers[item.id];
          const count = counts[item.id];
          return (
            <li key={item.id} className="min-w-0 border-b border-divider last:border-0">
              <a href={localizePath(item.path, locale)} className="interactive flex h-full min-h-14 items-center gap-4 py-2 hover:text-primary">
                {cover ? (
                  <img
                    src={cover.url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className={`h-14 w-24 shrink-0 rounded bg-subtle ${cover.fit === "contain" ? "object-contain" : "object-cover object-[50%_25%]"}`}
                  />
                ) : (
                  <RouteGlyph icon={item.nav && item.nav.icon ? item.nav.icon : "sparkles"} routeId={item.id} className="mx-2 size-6 shrink-0 text-primary" />
                )}
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <h2 className="text-subtitle">{t(locale, item.labelKey)}</h2>
                  {count !== undefined && (
                    <p className="text-caption tabular-nums text-muted">
                      {t(locale, "filter.total", { total: count.toLocaleString(locale) })}
                    </p>
                  )}
                </div>
              </a>
            </li>
          );
        })}
      </ul>
    </PageHeader>
  );
}

export function LegalServerPage({
  locale,
  document,
}: {
  locale: AppLocale;
  document: "license" | "terms" | "privacy";
}) {
  const texts = getLegalTexts(locale);
  const doc = texts.documents[document];
  const updated = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(Date.parse(`${texts.updated}T00:00:00Z`));
  const repo = siteConfig.repository ?? "";
  const parts = (text: string) => text.split("{repo}");

  return (
    <PageHeader locale={locale} titleKey={`seo.${document}.title`}>
      <article className="paper max-w-4xl px-4 text-sm leading-6 [overflow-wrap:anywhere] sm:px-6">
        <p className="flex flex-wrap gap-x-4 gap-y-2 border-b border-divider py-4 text-caption text-muted">
          <time dateTime={texts.updated}>{texts.updatedLabel.replace("{date}", updated)}</time>
          <span>{texts.draftNotice}</span>
        </p>
        <div className="divide-y divide-divider">
          {doc.sections.map((section) => (
            <section key={section.title} className="space-y-2 py-4">
              <h2 className="text-subtitle">{section.title}</h2>
              {section.paragraphs?.map((paragraph, pIdx) => (
                <p key={pIdx}>
                  {parts(paragraph).map((chunk, index) => (
                    <span key={index}>
                      {index > 0 && repo && (
                        <a
                          href={repo}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all text-primary underline underline-offset-2"
                        >
                          {repo}
                        </a>
                      )}
                      {chunk}
                    </span>
                  ))}
                </p>
              ))}
              {section.items && (
                <ul className="list-disc space-y-1 pl-6">
                  {section.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        {document === "license" && (
          <p className="border-t border-divider py-4 text-caption text-muted">
            <a href={`${deckEngine.model.source}/tree/${deckEngine.model.commit}`} className="text-primary underline">
              {t(locale, "deckWorkspace.solver.engineAttribution", { name: deckEngine.model.name, commit: deckEngine.model.version })}
            </a>
            {" · "}
            <a href={`${deckEngine.model.source}/blob/${deckEngine.model.commit}/LICENSE-MIT`} className="text-primary underline">MIT</a>
            {" / "}
            <a href={`${deckEngine.model.source}/blob/${deckEngine.model.commit}/LICENSE-APACHE`} className="text-primary underline">Apache-2.0</a>
          </p>
        )}
      </article>
    </PageHeader>
  );
}
