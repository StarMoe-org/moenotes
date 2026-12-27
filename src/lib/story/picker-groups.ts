import { compareByStartDesc, parseMasterDate } from "@/lib/schedule";
import type { StoryEpisodeKind } from "@/lib/story/data";
import type { StoryPlayerEntry, StorySection } from "@/lib/story/player-data";

export interface StoryPickerGroup {
  key: string;
  section: StorySection;
  title: string;
  subtitle: string;
  image: string;
  /** Latest episode release date in the group (drives reverse-chronological event group order). */
  startAt: string;
  entries: StoryPlayerEntry[];
}

const KIND_ORDER: Record<StoryEpisodeKind, number> = { main: 0, another: 1, extra: 2 };

function episodeNumber(entry: StoryPlayerEntry): number | null {
  const match = entry.episodeLabel.match(/(\d+)\s*$/);
  return match ? Number(match[1]) : null;
}

function compareEpisodes(a: StoryPlayerEntry, b: StoryPlayerEntry, aIndex: number, bIndex: number): number {
  const kindA = KIND_ORDER[a.episodeKind ?? "main"];
  const kindB = KIND_ORDER[b.episodeKind ?? "main"];
  if (kindA !== kindB) return kindA - kindB;
  const numA = episodeNumber(a);
  const numB = episodeNumber(b);
  if (numA !== null && numB !== null && numA !== numB) return numA - numB;
  if (numA !== null && numB === null) return -1;
  if (numA === null && numB !== null) return 1;
  return aIndex - bIndex;
}

function latestStartAt(entries: readonly StoryPlayerEntry[]): string {
  let best = "";
  let bestTime: number | null = null;
  for (const entry of entries) {
    const time = parseMasterDate(entry.startAt);
    if (time === null) continue;
    if (bestTime === null || time > bestTime) {
      bestTime = time;
      best = entry.startAt;
    }
  }
  return best;
}

/**
 * Picker episode groups: `event` groups are newest event first (latest episode `startAt`, deterministic groupId tie-break),
 * while `main` / `friendship` / `other` keep their natural catalog order. Episodes inside a group stay ascending.
 */
export function groupStoryPickerEntries(entries: readonly StoryPlayerEntry[]): StoryPickerGroup[] {
  const byKey = new Map<string, StoryPickerGroup>();
  for (const entry of entries) {
    const other = entry.section === "other";
    const key = other ? `other:${entry.category}` : `${entry.category}:${entry.groupId}`;
    const group = byKey.get(key);
    if (group) group.entries.push(entry);
    else byKey.set(key, {
      key,
      section: entry.section,
      title: other ? "" : entry.groupTitle,
      subtitle: entry.groupSubtitle,
      image: entry.groupImage,
      startAt: "",
      entries: [entry],
    });
  }

  const groups = [...byKey.values()].map((group) => ({
    ...group,
    startAt: latestStartAt(group.entries),
    entries: group.entries
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => compareEpisodes(a.entry, b.entry, a.index, b.index))
      .map(({ entry }) => entry),
  }));

  if (groups[0]?.section === "event") {
    groups.sort((a, b) => compareByStartDesc({ startAt: a.startAt, id: a.key }, { startAt: b.startAt, id: b.key }));
  }
  return groups;
}

export interface StoryPickerExpandContext {
  currentId: number | null;
  hasSearchQuery: boolean;
  otherFilterActive: boolean;
  userExpanded?: Readonly<Record<string, boolean>>;
}

/** Collapsed by default, except the playing group, search hits, active `other` filters, or an explicit user toggle. */
export function isStoryPickerGroupExpanded(group: StoryPickerGroup, context: StoryPickerExpandContext): boolean {
  const explicit = context.userExpanded?.[group.key];
  if (explicit !== undefined) return explicit;
  if (context.currentId !== null && group.entries.some((entry) => entry.advId === context.currentId)) return true;
  if (context.hasSearchQuery) return true;
  return group.section === "other" && context.otherFilterActive;
}
