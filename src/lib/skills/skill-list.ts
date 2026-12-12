import type { CardViewModel } from "@/lib/cards/data";
import { isSpoiler } from "@/lib/settings/spoiler";
import { SKILL_FAMILIES, type SkillDictionaryLevel, type SkillDictionaryViewModel, type SkillFamily } from "./dictionary";

export const SKILL_TABS = ["all", ...SKILL_FAMILIES] as const;
export type SkillTab = "all" | SkillFamily;

export interface SkillFilters {
  query: string;
  family: SkillTab;
  bands: number[];
  onlyOwned: boolean;
  onlyUpgradable: boolean;
}

export const EMPTY_SKILL_FILTERS: SkillFilters = {
  query: "",
  family: "all",
  bands: [],
  onlyOwned: false,
  onlyUpgradable: false,
};

export function restoreSkills(raw: string | undefined, familyParam: string | null) {
  let saved: Partial<SkillFilters> & { families?: string[]; expandedKeys?: string[] } = {};
  try {
    if (raw) saved = JSON.parse(raw) ?? {};
  } catch {
    saved = {};
  }
  const legacy = Array.isArray(saved.families) && saved.families.length === 1 ? saved.families[0] : undefined;
  const family = SKILL_TABS.find((tab) => tab === familyParam)
    ?? SKILL_TABS.find((tab) => tab === (saved.family ?? legacy))
    ?? "all";
  const filters: SkillFilters = {
    family,
    query: typeof saved.query === "string" ? saved.query : "",
    bands: Array.isArray(saved.bands) ? saved.bands.filter(Number.isInteger) : [],
    onlyOwned: saved.onlyOwned === true,
    onlyUpgradable: saved.onlyUpgradable === true,
  };
  const expandedKeys = Array.isArray(saved.expandedKeys) ? saved.expandedKeys.filter((key) => typeof key === "string") : [];
  return { filters, expandedKeys };
}

export function skillRows(dictionary: SkillDictionaryViewModel | undefined, members: readonly CardViewModel[], showSpoiler: boolean, now: number | null) {
  if (!dictionary) return [];
  const visible = (card: { startAt: string }) => showSpoiler || !isSpoiler(card.startAt, now);
  const memberMap = new Map(members.filter(visible).map((card) => [card.id, card]));
  return dictionary.entries.map((entry) => {
    const cards = [
      ...entry.memberIds.map((id) => memberMap.get(id)).filter((card) => card !== undefined),
      ...entry.supportOwners.filter(visible),
    ];
    const materials = entry.upgradeGroupIds.flatMap((id) => {
      const steps = dictionary.upgradeGroups[id];
      return steps?.length ? [{ id, steps }] : [];
    });
    return {
      entry,
      id: entry.id,
      name: entry.name,
      startAt: cards[0]?.startAt ?? "",
      cards,
      cardCount: cards.length,
      materials,
      searchText: [entry.searchText, ...cards.map((card) => card.searchText)].join(" ").normalize("NFKC").toLocaleLowerCase(),
    };
  });
}

export type SkillListRow = ReturnType<typeof skillRows>[number];

export function filterSkills(rows: readonly SkillListRow[], filters: SkillFilters) {
  const terms = filters.query.normalize("NFKC").trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const counts = { all: 0, live: 0, leader: 0, gekisou: 0, support: 0, gekisouSupport: 0 };
  const results = rows.filter((row) => {
    if (filters.onlyOwned && !row.cardCount) return false;
    if (filters.onlyUpgradable && !row.materials.length) return false;
    if (filters.bands.length && !row.cards.some((card) => filters.bands.includes(card.bandId))) return false;
    if (!terms.every((term) => row.searchText.includes(term))) return false;
    counts.all++;
    counts[row.entry.family]++;
    return filters.family === "all" || filters.family === row.entry.family;
  });
  return { results, counts };
}

export function skillLevelRanges(levels: readonly SkillDictionaryLevel[]) {
  const ranges: Array<{ from: number; to: number; description: string }> = [];
  for (const { level, description } of levels) {
    const previous = ranges.at(-1);
    if (previous && previous.to + 1 === level && previous.description === description) {
      previous.to = level;
    } else {
      ranges.push({ from: level, to: level, description });
    }
  }
  return ranges;
}
