"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getAssetUrl } from "@/lib/assets/url";
import { getBandSmallIconUrl } from "@/lib/cards/assets";
import { formatMasterDay } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import type { StoryChapterSummary } from "@/lib/story/chapters";
import { storyChapterPath } from "@/lib/story/paths";
import type { StoryChapterSection } from "@/lib/story/sections";
import BannerImage from "@/components/shared/BannerImage";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import { Icon } from "@/components/shared/icons";

export default function ChapterCard({ chapter, locale, section }: { chapter: StoryChapterSummary; locale: AppLocale; section: StoryChapterSection }) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const assetUrl = useAssetUrl();
  const art = chapter.banner || chapter.image
    ? getAssetUrl({ path: `Story/${chapter.banner ? "Banner" : "Image"}/Chapter/${chapter.banner || chapter.image}.png`, type: "raw", locale })
    : "";
  const bandLabel = chapter.bandName || (section === "event" && chapter.bandId === 0 ? t(locale, "story.ui.mixedBand") : "");
  const bandIcon = chapter.bandId > 0 ? assetUrl(getBandSmallIconUrl(chapter.bandId)) : "";
  const start = section === "event" ? formatMasterDay(chapter.startAt, locale, timeZone) : "";
  const end = section === "event" && chapter.endAt ? formatMasterDay(chapter.endAt, locale, timeZone) : "";
  const dates = start && end
    ? t(locale, "schedule.range", { start, end })
    : start
      ? t(locale, "schedule.from", { start })
      : "";

  return (
    <a
      href={localizePath(storyChapterPath(section, chapter.chapterId), locale)}
      className="list-card group flex min-w-0 flex-col overflow-hidden text-left"
      data-list-item-id={chapter.chapterId}
    >
      <div className="relative border-b border-divider">
        <BannerImage src={art} alt="" fallback={chapter.name} />
        {section === "event" && (
          <div className="pointer-events-none absolute right-2 top-2">
            <ScheduleBadge locale={locale} startAt={chapter.startAt} endAt={chapter.endAt} now={now} countdown={false} />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col p-2">
        <div className="mb-2 flex min-w-0 items-center gap-2">
          {chapter.eventId !== null && (
            <span className="shrink-0 text-caption tabular-nums text-muted">#{chapter.eventId}</span>
          )}
          {bandIcon ? (
            <span className="inline-flex min-w-0 items-center gap-1" title={bandLabel}>
              <img src={bandIcon} alt="" className="h-5 w-auto shrink-0 object-contain" loading="lazy" />
              <span className="min-w-0 truncate text-caption text-muted">{bandLabel}</span>
            </span>
          ) : bandLabel ? (
            <span className="min-w-0 truncate text-caption text-muted">{bandLabel}</span>
          ) : null}
        </div>
        <h2 className="line-clamp-2 text-label text-ink group-hover:text-primary">{chapter.name}</h2>
        {chapter.description && <p className="mt-1 line-clamp-1 text-caption text-muted">{chapter.description}</p>}
        {dates && (
          <p className="mt-2 flex items-center gap-1.5 text-caption tabular-nums text-muted">
            <Icon name="calendar" className="h-3.5 w-3.5 shrink-0" />
            {dates}
          </p>
        )}
      </div>
    </a>
  );
}
