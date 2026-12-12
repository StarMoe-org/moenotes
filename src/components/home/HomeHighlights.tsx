"use client";

import { useMemo } from "react";
import type { AppLocale } from "@/config/locales";
import EventBanner from "@/components/events/EventBanner";
import BannerImage from "@/components/shared/BannerImage";
import CharacterFace from "@/components/shared/CharacterFace";
import ScheduleCountdown from "@/components/shared/ScheduleCountdown";
import SectionHeading, { SectionLink } from "@/components/shared/SectionHeading";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getCardThumbnailUrl, getCharacterFaceIconUrl } from "@/lib/cards/assets";
import { getImageAssetUrl } from "@/lib/assets/url";
import { eventPath } from "@/lib/events/links";
import { BIRTHDAY_LOOKAHEAD_DAYS, birthdayCardFor, birthdayGachaFor, currentHomeEvent, upcomingBirthdays, type HomeBirthday, type HomeData, type HomeEvent, type UpcomingBirthday } from "@/lib/home/data";
import { entityLinkPath } from "@/lib/route/entity-link";
import { getRoutePathById } from "@/lib/route/registry";
import { browserTimeZone, formatScheduleRange } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";
import { SPOILER_REFERENCE_NOW } from "@/lib/settings/spoiler-reference";
import { valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useAssetUrl, useContentServerScope } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  home: ServerFacetedValue<Pick<HomeData, "events" | "birthdays">>;
  module: "event" | "birthdays";
}

export default function HomeHighlights({ locale, home, module }: Props) {
  const { server } = useContentServerScope();
  const { events, birthdays } = valueForServer(home, server);
  return module === "event" ? <CurrentEvent locale={locale} events={events} /> : <Birthdays locale={locale} birthdays={birthdays} />;
}

function CurrentEvent({ locale, events }: { locale: AppLocale; events: HomeEvent[] }) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const { showSpoiler } = useSpoiler();
  const reference = now ?? SPOILER_REFERENCE_NOW;
  const event = useMemo(() => {
    const visible = showSpoiler ? events : events.filter((entry) => !isSpoiler(entry.startAt, reference));
    return currentHomeEvent(visible, reference);
  }, [events, showSpoiler, reference]);
  const assetUrl = useAssetUrl();

  return (
    <section aria-labelledby="home-event">
      <SectionHeading id="home-event" title={t(locale, "home.currentEvent")}>
        <SectionLink href={localizePath(getRoutePathById("event-list"), locale)} label={t(locale, "home.viewAll")} />
      </SectionHeading>
      {event ? (
        <a href={localizePath(eventPath(event.id), locale)} className="list-card group block min-w-0 overflow-hidden">
          <EventBanner event={event} alt="" eager />
          <div className="flex min-w-0 flex-col gap-1 px-4 py-3">
            <ScheduleCountdown locale={locale} startAt={event.startAt} endAt={event.endAt} now={now} />
            <h3 className="line-clamp-2 text-subtitle text-ink group-hover:text-primary">{event.name}</h3>
            <p className="text-caption tabular-nums text-muted">{formatScheduleRange(event.startAt, event.endAt, locale, timeZone)}</p>
            {event.characters.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {event.characters.slice(0, 10).map((character) => (
                  <img key={character.id} src={assetUrl(getCharacterFaceIconUrl(character.id))} alt={character.name} title={character.name} loading="lazy" className="h-9 w-9 rounded-full object-cover" />
                ))}
              </div>
            )}
          </div>
        </a>
      ) : (
        <p className="paper px-4 py-3 text-sm text-muted">{t(locale, "home.noEvent")}</p>
      )}
    </section>
  );
}

function Birthdays({ locale, birthdays }: { locale: AppLocale; birthdays: HomeBirthday[] }) {
  const now = useNow();
  const displayZone = useDisplayTimeZone();
  const timeZone = displayZone ?? browserTimeZone() ?? "UTC";
  const upcoming = useMemo(() => (now === null ? [] : upcomingBirthdays(birthdays, now, timeZone)), [birthdays, now, timeZone]);
  return (
    <section aria-labelledby="home-birthdays">
      <SectionHeading id="home-birthdays" title={t(locale, "home.birthdays")}>
        <SectionLink href={localizePath(getRoutePathById("calendar"), locale)} label={t(locale, "home.openCalendar")} />
      </SectionHeading>
      {now === null ? (
        <div className="h-16" aria-hidden="true" />
      ) : upcoming.length === 0 ? (
        <p className="paper px-4 py-3 text-sm text-muted">{t(locale, "home.noBirthdays", { days: BIRTHDAY_LOOKAHEAD_DAYS })}</p>
      ) : (
        <ul className="paper divide-y divide-divider">
          {upcoming.map((entry) => <BirthdayRow key={entry.birthday.characterId} locale={locale} entry={entry} now={now} />)}
        </ul>
      )}
    </section>
  );
}

function BirthdayRow({ locale, entry, now }: { locale: AppLocale; entry: UpcomingBirthday; now: number }) {
  const assetUrl = useAssetUrl();
  const { birthday, daysLeft, at } = entry;
  const card = birthdayCardFor(birthday, at);
  const gacha = birthdayGachaFor(birthday, at, now);
  const dateLabel = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone: "UTC" }).format(Date.UTC(2000, birthday.month - 1, birthday.day));
  const characterHref = localizePath(entityLinkPath({ routeId: "characters", detailId: birthday.characterId }), locale);
  return (
    <li className="min-w-0 p-3">
      <a href={characterHref} className="group flex min-w-0 items-center gap-3">
        <CharacterFace
          characterId={birthday.characterId}
          name={birthday.name}
          noFaceIcon={birthday.isNonPlayable}
          className="h-12 w-12 shrink-0 rounded-full"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-label text-ink group-hover:text-primary">{birthday.name}</span>
          <span className="block truncate text-caption text-muted">{dateLabel} · {birthday.bandName}</span>
        </span>
        <span className={`shrink-0 text-caption tabular-nums ${daysLeft === 0 ? "text-primary" : "text-muted"}`}>
          {daysLeft === 0 ? t(locale, "home.birthdayToday") : t(locale, "home.birthdayIn", { count: daysLeft })}
        </span>
      </a>
      {(card || gacha || birthday.birthdayStoryAdvId) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-primary">
          {card && (
            <a href={localizePath(entityLinkPath({ routeId: "cards", detailId: card.id }), locale)} className="flex min-h-9 items-center gap-2 hover:underline" title={card.title}>
              <img src={assetUrl(getCardThumbnailUrl(card.assetId))} alt="" loading="lazy" className="h-8 w-8 shrink-0 object-cover" />
              {t(locale, "home.birthdayCard")}
            </a>
          )}
          {gacha && (
            <a href={localizePath(entityLinkPath({ routeId: "gacha", detailId: gacha.id }), locale)} className="flex min-h-9 items-center gap-2 hover:underline" title={gacha.name}>
              <div className="w-16 shrink-0"><BannerImage src={getImageAssetUrl(gacha.bannerPath, locale)} alt="" fallback="" /></div>
              {t(locale, "home.birthdayGacha")}
            </a>
          )}
          {birthday.birthdayStoryAdvId ? (
            <a href={localizePath(entityLinkPath({ routeId: "story", detailId: birthday.birthdayStoryAdvId }), locale)} className="flex min-h-9 items-center hover:underline">
              {t(locale, "home.birthdayStory")}
            </a>
          ) : null}
        </div>
      )}
    </li>
  );
}
