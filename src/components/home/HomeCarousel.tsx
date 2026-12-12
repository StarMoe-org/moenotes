"use client";

import { useEffect, useRef, useState } from "react";
import BannerImage from "@/components/shared/BannerImage";
import { Icon } from "@/components/shared/icons";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getImageAssetUrl } from "@/lib/assets/url";
import type { HomeLink, HomeSlide } from "@/lib/home/data";
import { entityLinkPath } from "@/lib/route/entity-link";
import { getRoutePathById } from "@/lib/route/registry";
import { formatScheduleRange, scheduleStatus } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import { valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useContentServerScope } from "@/lib/servers/use-content-server";
import { SPOILER_REFERENCE_NOW } from "@/lib/settings/spoiler-reference";

interface Props {
  locale: AppLocale;
  home: ServerFacetedValue<{ slides: HomeSlide[] }>;
}

export function homeLinkHref(link: HomeLink, locale: AppLocale): string {
  return localizePath(entityLinkPath(link), locale);
}

export default function HomeCarousel({ locale, home }: Props) {
  const { server } = useContentServerScope();
  const { slides } = valueForServer(home, server);
  return <Carousel key={server} locale={locale} slides={slides} />;
}

function Carousel({ locale, slides }: { locale: AppLocale; slides: HomeSlide[] }) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const [selectedId, setSelectedId] = useState<HomeSlide["id"]>();
  const thumbnails = useRef<HTMLUListElement>(null);
  const visible = slides.filter((slide) => {
    const status = scheduleStatus(slide.startAt, slide.endAt, now ?? SPOILER_REFERENCE_NOW);
    return status === "ongoing" || status === "permanent";
  });
  const index = Math.max(0, visible.findIndex((slide) => slide.id === selectedId));
  const active = visible[index];
  const count = visible.length;

  useEffect(() => {
    const strip = thumbnails.current;
    const item = strip?.children[index];
    if (!strip || !item) return;
    const bounds = strip.getBoundingClientRect();
    const { left, right } = item.getBoundingClientRect();
    if (left < bounds.left) strip.scrollLeft += left - bounds.left;
    if (right > bounds.right) strip.scrollLeft += right - bounds.right;
  }, [index, count]);

  if (!active) {
    return (
      <div className="paper flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <span>{t(locale, "home.noCurrentTitle")}</span>
        <a href={localizePath(getRoutePathById("gacha"), locale)} className="button button-flat">{t(locale, "home.viewAllGacha")}</a>
      </div>
    );
  }

  const move = (step: number) => setSelectedId(visible[(index + step + count) % count]?.id);
  const kind = t(locale, `home.kinds.${active.kind}`);
  const title = active.title || kind;
  const schedule = formatScheduleRange(active.startAt, active.endAt, locale, timeZone);
  const href = active.link ? homeLinkHref(active.link, locale) : null;
  const slide = (
    <>
      <BannerImage eager src={getImageAssetUrl(active.imagePath, locale)} alt="" fallback={title} />
      <div className="flex min-w-0 flex-col gap-1 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-caption text-primary">
          {active.title && kind}
          <ScheduleBadge locale={locale} startAt={active.startAt} endAt={active.endAt} now={now} />
        </div>
        <h3 className="line-clamp-2 text-subtitle text-ink group-hover:text-primary">{title}</h3>
        {schedule && <p className="text-caption tabular-nums text-muted">{schedule}</p>}
      </div>
    </>
  );

  return (
    <section className="paper overflow-hidden" aria-label={t(locale, "home.carousel")}>
      <div aria-live="polite" aria-atomic="true">
        <span className="sr-only">{t(locale, "home.slidePosition", { index: index + 1, total: count })}</span>
        {href ? <a href={href} className="group block focus-visible:-outline-offset-2">{slide}</a> : slide}
      </div>
      {count > 1 && (
        <div className="flex items-center gap-1 border-t border-divider p-1">
          <button type="button" aria-label={t(locale, "home.previous")} onClick={() => move(-1)} className="icon-button shrink-0">
            <Icon name="chevronLeft" />
          </button>
          <ul ref={thumbnails} className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {visible.map((slide, slideIndex) => {
              const slideTitle = slide.title || t(locale, `home.kinds.${slide.kind}`);
              return (
                <li key={slide.id} className="w-24 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedId(slide.id)}
                    aria-label={t(locale, "home.showSlide", { title: slideTitle })}
                    aria-current={slideIndex === index ? "true" : undefined}
                    className="block w-full border-2 border-transparent focus-visible:-outline-offset-4 aria-[current=true]:border-primary"
                  >
                    <BannerImage src={getImageAssetUrl(slide.imagePath, locale)} alt="" fallback={slideTitle} />
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" aria-label={t(locale, "home.next")} onClick={() => move(1)} className="icon-button shrink-0">
            <Icon name="chevronRight" />
          </button>
        </div>
      )}
    </section>
  );
}
