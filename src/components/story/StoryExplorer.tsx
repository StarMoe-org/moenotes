"use client";

import SiriusLoader from "@/components/shared/SiriusLoader";
import { useListSort } from "@/lib/filter/use-list-sort";
import { sortEntries } from "@/lib/filter/list-sort";
import { useEffect, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import { serverReleaseFetcher } from "@/lib/assets/release";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useAssetUrl, useContentServerScope, useServerList } from "@/lib/servers/use-content-server";
import BaseFilters, { BandFilter, CharacterFilter, FilterButton, FilterSection } from "@/components/shared/BaseFilters";
import CharacterAvatarStack from "@/components/shared/CharacterAvatarStack";
import CollectionToolbar from "@/components/shared/CollectionToolbar";
import CollectionViewSwitch, { useCollectionView } from "@/components/shared/CollectionViewSwitch";
import DataTable, { type DataTableColumn } from "@/components/shared/DataTable";
import { compareByStartDesc, formatMasterDate } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { storyPath } from "@/lib/story/paths";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import Modal from "@/components/shared/Modal";
import ChapterCard from "@/components/story/ChapterCard";
import StoryScriptReader from "@/components/story/StoryScriptReader";
import StoryPlayerLink from "@/components/story/StoryPlayerLink";
import { getAssetUrl } from "@/lib/assets/url";
import { fetchAndParseStory, type ParsedStoryScript } from "@/lib/story/parser";
import { groupStoryChapters, type StoryChapterSummary } from "@/lib/story/chapters";
import type { RawStoryCharacter, StoryCategory, StoryViewModel } from "@/lib/story/data";
import type { RawText } from "@/lib/cards/data";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { formatPlayTime, storyEpisodeLabel } from "@/lib/story/labels";
import { useNow } from "@/lib/schedule/use-now";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

import { inStorySection, OTHER_CATEGORIES, storyCategoryKey, type StoryChapterSection, type StorySection } from "@/lib/story/sections";

export { inStorySection, storyCategoryKey, type StorySection };

const LIST_VIEWS = ["grid", "table"] as const;
const PLAY_TIME_SORT = [{ key: "playTime", labelKey: "story.ui.playTime", initialDirection: "desc" as const }];

export default function StoryExplorer({ locale, servers, bands, initialCategory, initialStories, initialCharacters, initialTexts }: { locale: AppLocale; servers: GameServer[]; bands: Array<[number, string]>; initialCategory: StorySection; initialStories: ServerFaceted<StoryViewModel>[]; initialCharacters: RawStoryCharacter[]; initialTexts: RawText[] }) {
  const sort = useListSort(`story-${initialCategory}`, locale, "date", { numeric: PLAY_TIME_SORT });
  const { server, items: stories } = useServerList(locale, servers, initialStories);
  const [query, setQuery] = useState("");
  const [otherCategories, setOtherCategories] = useState<StoryCategory[]>([]);
  const [eventBandsFilter, setEventBandsFilter] = useState<number[]>([]);
  const [lead, setLead] = useState<number | null>(null);
  const [partner, setPartner] = useState<number | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  const [view, setView] = useCollectionView(`story-${initialCategory}`, LIST_VIEWS, "grid");
  const loading = false;
  const error = false;
  const [, setReload] = useState(0);
  const [active, setActive] = useState<StoryViewModel | null>(null);
  const rawCharacters = initialCharacters;
  const texts = initialTexts;

  const now = useNow();
  const { showSpoiler } = useSpoiler();
  const visibleStories = useMemo(() => {
    if (showSpoiler) return stories;
    return stories.filter((story) => !isSpoiler(story.startAt, now));
  }, [stories, showSpoiler, now]);

  const sectionStories = useMemo(() => visibleStories.filter((story) => inStorySection(initialCategory, story)), [visibleStories, initialCategory]);
  const hasFilters = initialCategory !== "main";
  const isFriendship = initialCategory === "friendship";
  const pairCharacters = useMemo(() => {
    if (!isFriendship) return [];
    const names = new Map<number, string>();
    for (const story of sectionStories) story.characterIds.forEach((id, index) => { if (!names.has(id)) names.set(id, story.characterNames[index] ?? ""); });
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.id - b.id);
  }, [isFriendship, sectionStories]);
  const partners = useMemo(() => {
    if (lead === null) return [];
    const ids = new Set(sectionStories.filter((story) => story.characterIds.includes(lead)).flatMap((story) => story.characterIds).filter((id) => id !== lead));
    return pairCharacters.filter((character) => ids.has(character.id));
  }, [lead, sectionStories, pairCharacters]);
  const friendshipLevels = useMemo(() => isFriendship ? [...new Set(sectionStories.map((story) => story.unlock.friendshipLevel).filter((level) => level > 0))].sort((a, b) => a - b) : [], [isFriendship, sectionStories]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return sectionStories.filter((story) => {
      if (initialCategory === "other" && otherCategories.length > 0 && !otherCategories.includes(story.category)) return false;
      if (lead !== null && !story.characterIds.includes(lead)) return false;
      if (partner !== null && !story.characterIds.includes(partner)) return false;
      if (levels.length > 0 && !levels.includes(story.unlock.friendshipLevel)) return false;
      return !needle || story.searchText.includes(needle);
    });
  }, [sectionStories, initialCategory, otherCategories, lead, partner, levels, query]);
  const sortedStories = useMemo(
    () => (sort.value === "default" && initialCategory !== "main" ? [...filtered].sort(compareByStartDesc) : sortEntries(filtered, sort.value, locale)),
    [filtered, sort.value, locale, initialCategory],
  );
  const chapters = useMemo(() => groupStoryChapters(sectionStories), [sectionStories]);
  const hasMixedEvents = useMemo(() => chapters.some((chapter) => chapter.bandId === 0), [chapters]);
  const filteredChapters = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return chapters.filter((chapter) => {
      if (needle && !chapter.searchText.includes(needle)) return false;
      if (eventBandsFilter.length > 0 && !eventBandsFilter.includes(chapter.bandId)) return false;
      return true;
    });
  }, [chapters, query, eventBandsFilter]);
  const sortedChapters = useMemo(() => {
    const entries = filteredChapters.map((chapter) => ({ ...chapter, id: chapter.chapterId }));
    return sort.value === "default" && initialCategory !== "main" ? [...entries].sort(compareByStartDesc) : sortEntries(entries, sort.value, locale);
  }, [filteredChapters, sort.value, locale, initialCategory]);
  const reset = () => { sort.onChange("default"); setQuery(""); setOtherCategories([]); setEventBandsFilter([]); setLead(null); setPartner(null); setLevels([]); };
  const resultCount = initialCategory === "event" ? filteredChapters.length : filtered.length;
  const categoryTotal = initialCategory === "event" ? chapters.length : sectionStories.length;
  const hasActive = sort.value !== "default" || Boolean(query || otherCategories.length || eventBandsFilter.length || lead !== null || partner !== null || levels.length);
  const quickFilterContent = hasFilters ? (
    <BaseFilters
      locale={locale}
      sort={sort}
      variant="plain"
      title={t(locale, storyCategoryKey(initialCategory))}
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      searchPlaceholder={t(locale, "story.ui.searchPlaceholder")}
      resultCount={resultCount}
      totalCount={categoryTotal}
      hasActiveFilters={hasActive}
      onReset={reset}
      resetLabel={t(locale, "story.ui.reset")}
      expandLabel={t(locale, "story.ui.expand")}
    >
      {initialCategory === "other" ? (
        <FilterSection title={t(locale, "story.ui.storyType")}>
          <div className="flex flex-wrap gap-2">
            <FilterButton active={otherCategories.length === 0} onClick={() => setOtherCategories([])}>
              {t(locale, "search.kinds.all")}
            </FilterButton>
            {OTHER_CATEGORIES.map((category) => (
              <FilterButton
                key={category}
                active={otherCategories.includes(category)}
                onClick={() =>
                  setOtherCategories(
                    otherCategories.includes(category)
                      ? otherCategories.filter((item) => item !== category)
                      : [...otherCategories, category]
                  )
                }
              >
                {t(locale, storyCategoryKey(category))}
              </FilterButton>
            ))}
          </div>
        </FilterSection>
      ) : isFriendship ? (
        <>
          <CharacterFilter allLabel={t(locale, "search.kinds.all")}
            title={t(locale, "story.ui.lead")}
            characters={pairCharacters}
            selectedCharacters={lead === null ? [] : [lead]}
            onToggle={(id) => { setLead(lead === id ? null : id); setPartner(null); }}
            onReset={() => { setLead(null); setPartner(null); }}
          />
          <CharacterFilter allLabel={t(locale, "search.kinds.all")}
            title={t(locale, "story.ui.partner")}
            characters={partners}
            selectedCharacters={partner === null ? [] : [partner]}
            onToggle={(id) => setPartner(partner === id ? null : id)}
            onReset={() => setPartner(null)}
          />
          {friendshipLevels.length > 0 && (
            <FilterSection title={t(locale, "story.ui.friendshipLevel")}>
              <div className="flex flex-wrap gap-2">
                <FilterButton active={levels.length === 0} onClick={() => setLevels([])}>{t(locale, "search.kinds.all")}</FilterButton>
                {friendshipLevels.map((level) => (
                  <FilterButton key={level} active={levels.includes(level)} onClick={() => setLevels(levels.includes(level) ? levels.filter((item) => item !== level) : [...levels, level])}>
                    {t(locale, "story.ui.levelValue", { level })}
                  </FilterButton>
                ))}
              </div>
            </FilterSection>
          )}
        </>
      ) : initialCategory === "event" ? (
        bands.length > 0 && (
          <BandFilter allLabel={t(locale, "search.kinds.all")}
            title={t(locale, "story.ui.band")}
            bands={bands}
            selectedBands={eventBandsFilter}
            onChange={setEventBandsFilter}
            extraOption={hasMixedEvents ? { id: 0, label: t(locale, "story.ui.mixedBand") } : undefined}
          />
        )
      ) : (
        <div />
      )}
    </BaseFilters>
  ) : null;

  useQuickFilter(
    t(locale, storyCategoryKey(initialCategory)),
    quickFilterContent,
    [initialCategory, query, otherCategories, eventBandsFilter, bands, hasMixedEvents, lead, partner, levels, pairCharacters, partners, friendshipLevels, resultCount, categoryTotal, locale, sort.value],
  );

  if (initialCategory === "main") {
    if (loading) return <SiriusLoader locale={locale} label={t(locale, "story.ui.loadingMain")} />;
    if (error) return <StoryStatus text={t(locale, "story.ui.loadMainError")} label={t(locale, "storyPlayer.retry")} action={() => setReload((v) => v + 1)} />;
    return (
      <ServerScope locale={locale} servers={servers} server={server}>
        <ChapterGrid chapters={sortedChapters} locale={locale} section="main" />
      </ServerScope>
    );
  }

  if (initialCategory === "event") {
    return (
      <ServerScope locale={locale} servers={servers} server={server}>
        <CollectionToolbar locale={locale} />
        <section className="min-w-0" aria-live="polite">
          {filteredChapters.length === 0
            ? <StoryStatus text={t(locale, "story.ui.empty")} action={reset} label={t(locale, "story.ui.reset")} />
            : <ChapterGrid chapters={sortedChapters} locale={locale} section="event" />}
        </section>
      </ServerScope>
    );
  }

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <CollectionToolbar locale={locale}>
        <CollectionViewSwitch locale={locale} views={LIST_VIEWS} value={view} onChange={setView} />
      </CollectionToolbar>
      <section className="min-w-0" aria-live="polite">
        {initialCategory === "birthday" && categoryTotal === 0 ? (
          <StoryStatus text={t(locale, "story.ui.birthdayEmpty")} />
        ) : loading ? (
          <SiriusLoader locale={locale} label={t(locale, "story.ui.loading")} />
        ) : error ? (
          <StoryStatus text={t(locale, "story.ui.loadError")} label={t(locale, "storyPlayer.retry")} action={() => setReload((v) => v + 1)} />
        ) : filtered.length === 0 ? (
          <StoryStatus text={t(locale, "story.ui.empty")} action={reset} label={t(locale, "story.ui.reset")} />
        ) : view === "table" ? (
          <StoryTable stories={sortedStories} locale={locale} onOpen={setActive} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
            {sortedStories.map((story) => (
              <StoryCard key={story.id} story={story} locale={locale} onOpen={() => setActive(story)} />
            ))}
          </div>
        )}
      </section>
      <StoryReader story={active} locale={locale} characters={rawCharacters} texts={texts} onClose={() => setActive(null)} />
    </ServerScope>
  );
}

function ChapterGrid({ chapters, locale, section }: { chapters: StoryChapterSummary[]; locale: AppLocale; section: StoryChapterSection }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
      {chapters.map((chapter) => <ChapterCard key={chapter.chapterId} chapter={chapter} locale={locale} section={section} />)}
    </div>
  );
}

function StoryCard({ story, locale, onOpen }: { story: StoryViewModel; locale: AppLocale; onOpen: () => void }) {
  const assetUrl = useAssetUrl();
  const hasCover = !OTHER_CATEGORIES.includes(story.category);
  const image = hasCover ? (story.assets.banner || story.assets.image) : "";
  const imageUrl = image ? assetUrl(getAssetUrl({ path: `Story/Banner/${story.assets.banner ? "Episode" : "Chapter"}/${image}.png`, type: "raw", locale })) : "";

  const className = "list-card group block min-w-0 w-full overflow-hidden text-left hover:bg-subtle";
  const content = <>
    {hasCover && (
      <div className="aspect-[2/1] bg-track border-b border-divider overflow-hidden">
        {imageUrl ? (
          <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="placeholder-art h-full" aria-hidden="true" />
        )}
      </div>
    )}
    <div className="p-2">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-caption text-primary">
          {t(locale, storyCategoryKey(story.category))}
        </span>
        <span className="text-caption tabular-nums text-muted">{[formatPlayTime(story.playTime), `ADV ${story.advId}`].filter(Boolean).join(" · ")}</span>
      </div>
      <h3 className="line-clamp-2 text-label text-ink group-hover:text-primary">
        {story.title}
      </h3>
      {story.birthday ? (
        <div className="mt-2 flex items-center gap-2">
          <CharacterAvatarStack locale={locale} characters={[{ id: story.birthday.characterId, name: story.birthday.characterName }]} size="md" showNames />
          {story.birthday.month > 0 && <span className="text-caption text-primary">{t(locale, "story.ui.birthdayDate", { month: story.birthday.month, day: story.birthday.day })}</span>}
        </div>
      ) : (
        <p className="mt-2 truncate text-caption text-muted">
          {story.characterNames.join(" · ") || story.groupTitle}
        </p>
      )}
    </div>
  </>;
  return hasCover
    ? <a href={localizePath(storyPath(story.advId), locale)} className={className} data-list-item-id={story.id}>{content}</a>
    : <button type="button" onClick={onOpen} className={className} data-list-item-id={story.id}>{content}</button>;
}

function StoryTable({ stories, locale, onOpen }: { stories: StoryViewModel[]; locale: AppLocale; onOpen: (story: StoryViewModel) => void }) {
  const timeZone = useDisplayTimeZone();
  const columns: DataTableColumn<StoryViewModel>[] = [
    {
      key: "title",
      header: t(locale, "story.ui.columnTitle"),
      sticky: true,
      sortValue: (story) => story.title,
      render: (story) => (
        <span className="block min-w-[10rem] max-w-[22rem]">
          <span className="block truncate font-medium text-ink">{story.title}</span>
          <span className="block text-caption text-muted">{[storyEpisodeLabel(locale, story), `ADV ${story.advId}`].filter(Boolean).join(" · ")}</span>
        </span>
      ),
    },
    { key: "chapter", header: t(locale, "story.ui.columnChapter"), sortValue: (story) => story.chapterName || story.groupTitle, render: (story) => <span className="block max-w-[16rem] truncate">{story.chapterName || story.groupTitle || t(locale, storyCategoryKey(story.category))}</span> },
    {
      key: "characters",
      header: t(locale, "nav.items.characters"),
      render: (story) => <CharacterAvatarStack locale={locale} characters={(story.birthday ? [story.birthday.characterId] : story.characterIds).map((id, index) => ({ id, name: story.birthday?.characterName ?? story.characterNames[index] ?? "" }))} size="sm" max={4} />,
    },
    { key: "playTime", header: t(locale, "story.ui.playTime"), numeric: true, sortValue: (story) => story.playTime, render: (story) => formatPlayTime(story.playTime) || "-" },
    { key: "startAt", header: t(locale, "sorting.date"), sortValue: (story) => story.startAt || null, initialDirection: "desc", render: (story) => <span className="whitespace-nowrap tabular-nums">{formatMasterDate(story.startAt, locale, false, timeZone) || "-"}</span> },
  ];
  const hasPage = (story: StoryViewModel) => !OTHER_CATEGORIES.includes(story.category);
  return (
    <DataTable
      locale={locale}
      columns={columns}
      rows={stories}
      rowKey={(story) => story.id}
      caption={t(locale, "collectionView.table")}
      rowHref={(story) => (hasPage(story) ? localizePath(storyPath(story.advId), locale) : undefined)}
      onRowClick={(story) => { if (!hasPage(story)) onOpen(story); }}
    />
  );
}

function StoryReader({ story, locale, characters, texts, onClose }: { story: StoryViewModel | null; locale: AppLocale; characters: RawStoryCharacter[]; texts: RawText[]; onClose: () => void }) {
  const [script, setScript] = useState<ParsedStoryScript | null>(null);
  const [failed, setFailed] = useState(false);
  const { server } = useContentServerScope();

  useEffect(() => {
    if (!story) return;
    let alive = true;
    setScript(null);
    setFailed(false);

    void fetchAndParseStory(story.assets.advEpisodeAsset, { locale, fetcher: serverReleaseFetcher(server) })
      .then((value) => alive && setScript(value))
      .catch(() => alive && setFailed(true));

    return () => { alive = false; };
  }, [story, locale, server]);

  return <Modal
    isOpen={Boolean(story)}
    onClose={onClose}
    title={story?.title}
    closeLabel={t(locale, "story.ui.close")}
    size="xl"
    headerActions={story ? <StoryPlayerLink key={story.advId} locale={locale} advId={story.advId} variant="compact" /> : undefined}
  >
    {failed ? <StoryStatus text={t(locale, "story.ui.scriptUnavailable")} /> : !script || !story ? <StoryStatus text={t(locale, "story.ui.parsing")} /> : (
      <StoryScriptReader key={story.id} locale={locale} script={script} characters={characters} texts={texts} layer="modal" advId={story.advId} region={server === "jp" ? "jp" : "tw"} />
    )}
  </Modal>;
}

function StoryStatus({ text, action, label }: { text: string; action?: () => void; label?: string }) {
  return (
    <div className="p-4 text-center text-muted" role="status">
      <p>{text}</p>
      {action && <button type="button" onClick={action} className="button button-primary mt-2">{label}</button>}
    </div>
  );
}
