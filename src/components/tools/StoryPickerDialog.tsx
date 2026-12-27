"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import Modal from "@/components/shared/Modal";
import { FilterButton } from "@/components/shared/BaseFilters";
import type { StoryEpisodeKind } from "@/lib/story/data";
import { getStoryPlayerArtworkUrl, STORY_SECTIONS, type StoryPlayerEntry, type StorySection } from "@/lib/story/player-data";
import { groupStoryPickerEntries, isStoryPickerGroupExpanded, type StoryPickerGroup } from "@/lib/story/picker-groups";

interface StoryPickerDialogProps {
  locale: AppLocale;
  entries: readonly StoryPlayerEntry[];
  open: boolean;
  onClose: () => void;
  currentId: number | null;
  onSelect: (advId: number) => void;
}

type OtherCategory = StoryPlayerEntry["category"];

export default function StoryPickerDialog({ locale, entries, open, onClose, currentId, onSelect }: StoryPickerDialogProps) {
  const [section, setSection] = useState<StorySection>("main");
  const [query, setQuery] = useState("");
  const [others, setOthers] = useState<OtherCategory[]>([]);
  const [userExpanded, setUserExpanded] = useState<Record<string, boolean>>({});
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setUserExpanded({});
  }, [open, section]);
  const current = useMemo(() => entries.find((entry) => entry.advId === currentId) ?? null, [entries, currentId]);

  useEffect(() => {
    if (open && current) setSection(current.section);
  }, [open]);

  const needle = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => (needle ? entries.filter((entry) => entry.searchText.includes(needle)) : entries), [entries, needle]);
  const counts = useMemo(() => {
    const result: Record<StorySection, number> = { main: 0, event: 0, friendship: 0, other: 0 };
    for (const entry of matches) result[entry.section] += 1;
    return result;
  }, [matches]);
  const otherCategories = useMemo(() => [...new Set(entries.filter((entry) => entry.section === "other").map((entry) => entry.category))], [entries]);
  const shown = useMemo(
    () => matches.filter((entry) => entry.section === section && (section !== "other" || others.length === 0 || others.includes(entry.category))),
    [matches, section, others],
  );
  const groups = useMemo(() => groupStoryPickerEntries(shown), [shown]);
  const expandedState = useMemo(() => Object.fromEntries(groups.map((group) => [
    group.key,
    isStoryPickerGroupExpanded(group, {
      currentId,
      hasSearchQuery: needle.length > 0,
      otherFilterActive: section === "other" && others.length > 0,
      userExpanded,
    }),
  ])), [groups, currentId, needle, section, others, userExpanded]);
  const currentGroupExpanded = currentId !== null && groups.some((group) => expandedState[group.key] && group.entries.some((entry) => entry.advId === currentId));

  useEffect(() => {
    if (!open || currentId === null || !currentGroupExpanded) return;
    const frame = requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-adv-id="${currentId}"]`)?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, currentId, section, currentGroupExpanded]);

  const pick = (advId: number) => {
    onSelect(advId);
    onClose();
  };

  return (
    <Modal isOpen={open} onClose={onClose} title={t(locale, "storyPlayer.chooseStory")} closeLabel={t(locale, "actions.close")} size="xl">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label={t(locale, "storyPlayer.sections")} className="tabs min-w-0">
            {STORY_SECTIONS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={section === key}
                onClick={() => setSection(key)}
                className="tab"
              >
                {t(locale, `story.categories.${key}`)}
                <span className="text-caption tabular-nums">{counts[key]}</span>
              </button>
            ))}
          </div>
          <label className="relative min-w-0 flex-1 basis-48">
            <span className="sr-only">{t(locale, "filter.search")}</span>
            <svg className="pointer-events-none absolute inset-y-0 left-2 my-auto size-4 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t(locale, "storyPlayer.searchPlaceholder")}
              className="text-field h-10 pl-8"
            />
          </label>
        </div>

        {section === "other" && otherCategories.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t(locale, "storyPlayer.categoryTitle")}>
            <FilterButton active={others.length === 0} onClick={() => setOthers([])}>{t(locale, "search.kinds.all")}</FilterButton>
            {otherCategories.map((category) => (
              <FilterButton
                key={category}
                active={others.includes(category)}
                onClick={() => setOthers((previous) => (previous.includes(category) ? previous.filter((item) => item !== category) : [...previous, category]))}
              >
                {categoryLabel(locale, category)}
              </FilterButton>
            ))}
          </div>
        )}

        <div ref={listRef} role="tabpanel" aria-label={t(locale, `story.categories.${section}`)} className="space-y-2">
          {groups.length === 0 ? (
            <div className="p-4 text-center">
              <p className="text-label text-muted">{t(locale, "storyPlayer.noMatches")}</p>
              {(query || others.length > 0) && (
                <button
                  type="button"
                  onClick={() => { setQuery(""); setOthers([]); }}
                  className="button button-outline button-small mt-3"
                >
                  {t(locale, "filter.reset")}
                </button>
              )}
            </div>
          ) : (
            groups.map((group, groupIndex) => (
              <EpisodeGroup
                key={group.key}
                locale={locale}
                group={group}
                panelId={`story-picker-group-${groupIndex}`}
                expanded={expandedState[group.key] ?? false}
                currentId={currentId}
                onToggle={() => setUserExpanded((previous) => ({ ...previous, [group.key]: !(expandedState[group.key] ?? false) }))}
                onPick={pick}
              />
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}

function EpisodeGroup({ locale, group, panelId, expanded, currentId, onToggle, onPick }: {
  locale: AppLocale;
  group: StoryPickerGroup;
  panelId: string;
  expanded: boolean;
  currentId: number | null;
  onToggle: () => void;
  onPick: (advId: number) => void;
}) {
  const title = group.title || categoryLabel(locale, group.entries[0]?.category ?? "other");
  const runs = group.section === "main" || group.section === "event"
    ? (["main", "another", "extra"] as const)
      .map((kind) => ({ kind, entries: group.entries.filter((entry) => (entry.episodeKind ?? "main") === kind) }))
      .filter((run) => run.entries.length > 0)
    : [{ kind: "main" as StoryEpisodeKind, entries: group.entries }];
  const imageUrl = getStoryPlayerArtworkUrl(group.image, locale, group.entries[0]!.assetServer);

  return (
    <section className="min-w-0">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex w-full min-w-0 items-center gap-2 border-b border-divider bg-subtle p-2 text-left transition-colors hover:bg-track"
        >
          {imageUrl && <HidingImage src={imageUrl} className="aspect-[3/1] w-28 shrink-0 rounded-[2px] border border-divider bg-track object-cover sm:w-36" />}
          <span className="min-w-0 flex-1">
            {group.subtitle && <span className="block truncate text-caption text-primary">{group.subtitle}</span>}
            <span className="line-clamp-2 block text-label text-ink sm:text-subtitle">{title}</span>
          </span>
          <span className="shrink-0 rounded-[2px] border border-divider bg-paper px-2 py-0.5 text-caption tabular-nums text-muted">
            {t(locale, "story.ui.episodeCount", { count: group.entries.length })}
          </span>
          <svg
            className={`size-4 shrink-0 fill-current text-muted transition-transform ${expanded ? "rotate-180" : ""}`}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M7.41 7.84 12 12.42l4.59-4.58L18 9.25l-6 6-6-6z" />
          </svg>
        </button>
      </h3>
      {expanded && (
        <div id={panelId} className="space-y-2 pt-2">
          {runs.map((run) => (
            <div key={run.kind}>
              {run.kind !== "main" && (
                <h4 className="mb-2 text-caption text-muted">
                  {t(locale, run.kind === "another" ? "story.ui.anotherStories" : "story.ui.extraStories")}
                </h4>
              )}
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-x-2">
                {run.entries.map((entry) => (
                  <li key={entry.advId}>
                    <EpisodeOption locale={locale} entry={entry} current={entry.advId === currentId} onPick={() => onPick(entry.advId)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function EpisodeOption({ locale, entry, current, onPick }: { locale: AppLocale; entry: StoryPlayerEntry; current: boolean; onPick: () => void }) {
  const imageUrl = getStoryPlayerArtworkUrl(entry.image, locale, entry.assetServer);
  const label = entry.section === "other"
    ? entry.category === "other" ? `ADV ${entry.advId}` : entry.groupTitle
    : entry.episodeLabel;
  return (
    <button
      type="button"
      onClick={onPick}
      data-adv-id={entry.advId}
      aria-current={current ? "true" : undefined}
      className={`interactive group flex h-full min-h-12 w-full min-w-0 items-center gap-2 border-b border-divider p-2 text-left ${current ? "bg-primary-light text-primary-text" : ""}`}
    >
      {imageUrl && <HidingImage src={imageUrl} className="h-12 w-20 shrink-0 rounded-[2px] bg-track object-cover" />}
      <span className="min-w-0 flex-1">
        {(label || current) && (
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-primary">
            {label && <span className="truncate">{label}{entry.episodeNote && <span className="ml-1.5 font-medium text-muted">{entry.episodeNote}</span>}</span>}
            {current && <span className="shrink-0 text-caption text-primary">{t(locale, "storyPlayer.playing")}</span>}
          </span>
        )}
        <span className={`mt-0.5 line-clamp-2 text-label ${current ? "text-primary" : "text-ink group-hover:text-primary"}`}>
          {entry.title || `ADV ${entry.advId}`}
        </span>
      </span>
    </button>
  );
}

function HidingImage({ src, className }: { src: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className={className} />;
}

function categoryLabel(locale: AppLocale, category: OtherCategory): string {
  if (category === "other") return t(locale, "storyPlayer.otherEpisodes");
  if (category === "live-result") return t(locale, "story.categories.liveResult");
  return t(locale, `story.categories.${category}`);
}
