import { describe, expect, test } from "bun:test";
import type { StoryEpisodeKind } from "../src/lib/story/data";
import type { StoryPlayerEntry, StorySection } from "../src/lib/story/player-data";
import { groupStoryPickerEntries, isStoryPickerGroupExpanded } from "../src/lib/story/picker-groups";

function entry(overrides: Partial<StoryPlayerEntry> & { advId: number }): StoryPlayerEntry {
  const category = overrides.category ?? "event";
  const section: StorySection = overrides.section ?? (category === "main" ? "main" : category === "friendship" ? "friendship" : "event");
  return {
    advId: overrides.advId,
    assetServer: "tw",
    category,
    title: `Story ${overrides.advId}`,
    servers: ["tw"],
    releaseDates: { tw: overrides.startAt ?? "2026/01/01 00:00:00" },
    groupId: overrides.groupId ?? "event:1",
    groupTitle: overrides.groupTitle ?? `Group ${overrides.groupId ?? "event:1"}`,
    groupSubtitle: overrides.groupSubtitle ?? "",
    groupImage: overrides.groupImage ?? "",
    episodeLabel: overrides.episodeLabel ?? "",
    episodeKind: overrides.episodeKind ?? null,
    episodeNote: overrides.episodeNote ?? "",
    image: overrides.image ?? "",
    searchText: "",
    startAt: overrides.startAt ?? "2026/01/01 00:00:00",
    section,
    site: {
      id: String(overrides.advId),
      advId: overrides.advId,
      server: "tw",
      root: "https://cdn.example.test",
      manifest: `meta/media-maps/tw/${overrides.advId}.json`,
      titles: {},
      languages: ["ja"],
      language: "ja",
      playbackMode: 0,
      audio: true,
    },
  };
}

describe("story picker grouping, ordering and collapse", () => {
  test("event groups sort newest-first by latest episode startAt with deterministic groupId tie-break", () => {
    const groups = groupStoryPickerEntries([
      entry({ advId: 11, groupId: "event:old", startAt: "2026/01/01 00:00:00", episodeLabel: "EPISODE 1" }),
      entry({ advId: 12, groupId: "event:old", startAt: "2026/03/01 00:00:00", episodeLabel: "EPISODE 2" }),
      entry({ advId: 21, groupId: "event:mid", startAt: "2026/02/01 00:00:00", episodeLabel: "EPISODE 1" }),
      entry({ advId: 31, groupId: "event:tieB", startAt: "2026/04/01 00:00:00", episodeLabel: "EPISODE 1" }),
      entry({ advId: 32, groupId: "event:tieA", startAt: "2026/04/01 00:00:00", episodeLabel: "EPISODE 1" }),
      entry({ advId: 41, groupId: "event:undated", startAt: "", episodeLabel: "EPISODE 1" }),
    ]);

    expect(groups.map((group) => group.key)).toEqual([
      "event:event:tieB",
      "event:event:tieA",
      "event:event:old",
      "event:event:mid",
      "event:event:undated",
    ]);
    expect(groups.find((group) => group.key === "event:event:old")?.startAt).toBe("2026/03/01 00:00:00");
  });

  test("main groups keep natural chapter order while episodes stay in ascending EPISODE number and kind order", () => {
    const groups = groupStoryPickerEntries([
      entry({ advId: 102, section: "main", category: "main", groupId: "chapter:2", startAt: "2026/01/01 00:00:00", episodeLabel: "EPISODE 10" }),
      entry({ advId: 101, section: "main", category: "main", groupId: "chapter:1", startAt: "2026/06/01 00:00:00", episodeLabel: "EPISODE 2" }),
      entry({ advId: 103, section: "main", category: "main", groupId: "chapter:2", startAt: "2026/01/01 00:00:00", episodeLabel: "EPISODE 1" }),
      entry({ advId: 105, section: "main", category: "main", groupId: "chapter:2", episodeLabel: "ANOTHER 1", episodeKind: "another" as StoryEpisodeKind }),
    ]);
    expect(groups.map((group) => group.key)).toEqual(["main:chapter:2", "main:chapter:1"]);
    expect(groups[0]!.entries.map((item) => item.advId)).toEqual([103, 102, 105]);
  });

  test("collapsed by default, auto-expands playing group, search matches and active other filters, and respects toggles", () => {
    const groups = groupStoryPickerEntries([
      entry({ advId: 1, section: "main", category: "main", groupId: "chapter:1" }),
      entry({ advId: 2, section: "other", category: "liveResult" as StoryPlayerEntry["category"], groupId: "other:liveResult" }),
    ]);
    const mainGroup = groups[0]!;
    const other = groups[1]!;

    const base = { currentId: 99, hasSearchQuery: false, otherFilterActive: false };
    expect(isStoryPickerGroupExpanded(mainGroup, base)).toBe(false);
    expect(isStoryPickerGroupExpanded(other, base)).toBe(false);

    expect(isStoryPickerGroupExpanded(mainGroup, { ...base, currentId: 1 })).toBe(true);
    expect(isStoryPickerGroupExpanded(other, { ...base, currentId: 1 })).toBe(false);

    expect(isStoryPickerGroupExpanded(mainGroup, { ...base, hasSearchQuery: true })).toBe(true);
    expect(isStoryPickerGroupExpanded(other, { ...base, hasSearchQuery: true })).toBe(true);

    expect(isStoryPickerGroupExpanded(other, { ...base, otherFilterActive: true })).toBe(true);
    expect(isStoryPickerGroupExpanded(mainGroup, { ...base, otherFilterActive: true })).toBe(false);

    // Explicit user click toggles cleanly, including collapsing the playing group.
    expect(isStoryPickerGroupExpanded(mainGroup, { ...base, currentId: 1, userExpanded: { [mainGroup.key]: false } })).toBe(false);
    expect(isStoryPickerGroupExpanded(other, { ...base, userExpanded: { [other.key]: true } })).toBe(true);
  });
});
