"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { getAssetUrl } from "@/lib/assets/url";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler } from "@/lib/settings/spoiler";
import type { StoryChapterSummary } from "@/lib/story/chapters";
import { formatPlayTime, storyEpisodeLabel } from "@/lib/story/labels";
import { storyPath } from "@/lib/story/paths";
import BannerImage from "@/components/shared/BannerImage";
import SpoilerNotice from "@/components/shared/SpoilerNotice";

export default function ChapterDetail({ chapter, locale }: { chapter: StoryChapterSummary; locale: AppLocale }) {
  const assetUrl = useAssetUrl();
  const now = useNow();
  const startAt = chapter.startAt || chapter.episodes.find((episode) => episode.startAt)?.startAt || "";
  const isUnreleased = Boolean(startAt && isSpoiler(startAt, now));
  const chapterArt = chapter.banner || chapter.image
    ? getAssetUrl({ path: `Story/${chapter.banner ? "Banner" : "Image"}/Chapter/${chapter.banner || chapter.image}.png`, type: "raw", locale })
    : "";

  if (isUnreleased) return <SpoilerNotice locale={locale} />;

  return (
    <article className="paper overflow-hidden">
      <div className="flex flex-col items-center sm:flex-row">
        {chapterArt && <BannerImage className="w-full shrink-0 sm:w-2/5" src={chapterArt} alt="" fallback={chapter.name} eager />}
        <div className="flex w-full min-w-0 flex-col justify-center p-2 sm:p-4">
          <p className="text-caption text-primary">{chapter.bandName}</p>
          <h1 className="mt-2 text-balance text-heading text-ink">{chapter.name}</h1>
          {chapter.description && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted">{chapter.description}</p>}
          {chapter.characterNames.length > 0 && <p className="mt-2 text-caption text-muted">{chapter.characterNames.join(" · ")}</p>}
          <p className="mt-2 text-caption tabular-nums text-muted">{t(locale, "story.ui.episodeCount", { count: chapter.episodeCount })}</p>
        </div>
      </div>
      <div className="space-y-2 border-t border-divider p-2 sm:px-4">
        {chapter.runs.map((run) => (
          <div key={run.kind}>
            {run.kind !== "main" && <h2 className="mb-2 text-caption text-muted">{t(locale, run.kind === "another" ? "story.ui.anotherStories" : "story.ui.extraStories")}</h2>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-4">
              {run.episodes.map((episode) => {
                const banner = episode.assets.banner
                  ? getAssetUrl({ path: `Story/Banner/Episode/${episode.assets.banner}.png`, type: "raw", locale })
                  : "";
                return (
                  <a key={episode.id} href={localizePath(storyPath(episode.advId), locale)} className="interactive group flex min-w-0 items-center gap-2 border-b border-divider py-2">
                    {banner ? (
                      <img src={assetUrl(banner)} alt="" className="h-12 w-20 shrink-0 rounded-[2px] object-cover" loading="lazy" />
                    ) : (
                      <span className="placeholder-art h-12 w-20 shrink-0 rounded-[2px]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-caption text-primary">
                        {storyEpisodeLabel(locale, episode)}
                        {episode.episodeKind === "another" && episode.characterNames[0] && <span className="ml-1.5 font-medium text-muted">{episode.characterNames[0]}</span>}
                      </p>
                      <h3 className="mt-1 line-clamp-2 text-label text-ink">{episode.title}</h3>
                      {episode.playTime ? <p className="mt-1 text-caption tabular-nums text-muted">{formatPlayTime(episode.playTime)}</p> : null}
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}
