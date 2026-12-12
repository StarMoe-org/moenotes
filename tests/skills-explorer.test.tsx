import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import SkillsExplorer from "@/components/skills/SkillsExplorer";
import SkillDetails from "@/components/skills/SkillDetails";
import SupportCardsExplorer from "@/components/support-cards/SupportCardsExplorer";
import { t } from "@/i18n";
import type { CardViewModel } from "@/lib/cards/data";
import { normalizeSkillDictionary } from "@/lib/skills/dictionary";
import { EMPTY_SKILL_FILTERS, filterSkills, restoreSkills, skillLevelRanges, skillRows } from "@/lib/skills/skill-list";
import type { SupportCardViewModel } from "@/lib/support-cards/data";

const member: CardViewModel = {
  id: 12, assetId: 12, bandId: 2, bandName: "Band", characterName: "Rin", characterId: 1, characterColor: "#123456",
  rarity: 4, cardType: 2, title: "Sunrise", startAt: "2024-01-01", gachaVoice: "", searchText: "sunrise rin band",
  liveSkillId: 1, gekisouSkillId: 0, leaderSkillId: 0, totalPower: 0, performancePower: 0, technicPower: 0, visualPower: 0,
};
const future = { ...member, id: 13, bandId: 8, title: "Midnight", startAt: "2099-01-01", searchText: "midnight" };
const support: SupportCardViewModel = {
  id: 34, assetId: 34, bandId: 3, bandName: "Band", name: "Rei", title: "Sunset", startAt: "2024-01-02",
  rarity: 3, cardType: 1, characters: [], characterIds: [], diaryText: "", searchText: "sunset rei band",
  supportSkillId01: 1, supportSkillId02: 1, gekisouSupportSkillId01: 0, gekisouSupportSkillId02: 0,
  totalPower: 0, performancePower: 0, technicPower: 0, visualPower: 0,
};
const definition = { id: 1, nameTextID: "boost", descriptionTextFormatID: "effect", skillIconID: 1 };
const dictionary = normalizeSkillDictionary({
  locale: "en-US",
  liveSkills: [definition, { ...definition, nameTextID: "duplicate" }],
  liveEffects: [
    { id: 1, liveSkillID: 1, level: 1, effectValue: 15, skillEffectType: 1 },
    { id: 2, liveSkillID: 1, level: 2, effectValue: 15, skillEffectType: 1 },
    { id: 3, liveSkillID: 1, level: 6, effectValue: 45, skillEffectType: 1 },
  ],
  leaderSkills: [], leaderEffects: [], gekisouSkills: [], gekisouEffects: [],
  supportSkills: [definition, definition],
  supportEffects: [{ id: 4, supportSkillID: 1, level: 1, effectValue: 30, skillEffectType: 1 }],
  gekisouSupportSkills: [], gekisouSupportEffects: [],
  icons: [], conditionSets: [], conditions: [], cumulativeConditions: [], skillTargets: [],
  skillResources: [
    { group: 1, level: 2, itemID: 101, count: 3 },
    { group: 2, level: 3, itemID: 202, count: 10 },
  ],
  memberResourceRows: [{ id: 12, liveSkillID: 1, liveSkillLevelResourceGroup: 1 }],
  characters: [], bands: [],
  texts: [{ id: "boost", english: "Score boost" }, { id: "effect", english: "Score +{effects[0].value}%" }],
  memberCards: [member, future],
  supportCards: [support, { ...support, id: 35, bandId: 8, title: "Secret", searchText: "secret", startAt: "2099-01-01" }],
  resolveItemCost: (id, count) => ({ id: String(id), name: `Token ${id}`, imageUrl: "", count, link: { routeId: "items", detailId: id } }),
});
const rows = skillRows(dictionary, [member, future], false, Date.UTC(2026, 0));
const live = rows.find((row) => row.entry.family === "live")!;
const assist = rows.find((row) => row.entry.family === "support")!;

test("each skill ID appears once per family and counts only visible cards", () => {
  expect(rows).toHaveLength(2);
  expect(live.entry.name).toBe("Score boost");
  expect(live.cardCount).toBe(1);
  expect(assist.cardCount).toBe(1);
  expect(live.startAt).toBe(member.startAt);
  expect(assist.startAt).toBe(support.startAt);
  expect(skillRows(undefined, [member], false, null)).toEqual([]);
  expect(filterSkills(rows, { ...EMPTY_SKILL_FILTERS, bands: [8] }).results).toEqual([]);
  for (const query of ["midnight", "secret"]) {
    expect(filterSkills(rows, { ...EMPTY_SKILL_FILTERS, query }).results).toEqual([]);
  }
});

test("search covers every level and visible card while tab counts follow the other filters", () => {
  const search = (query: string) => filterSkills(rows, { ...EMPTY_SKILL_FILTERS, query }).results;
  expect(search("ＲＩＮ 15%")).toEqual([live]);
  expect(search("rei 30%")).toEqual([assist]);
  const { counts, results } = filterSkills(rows, { ...EMPTY_SKILL_FILTERS, family: "live", onlyOwned: true });
  expect(results).toEqual([live]);
  expect(counts).toMatchObject({ all: 2, live: 1, support: 1 });
  expect(filterSkills(rows, { ...EMPTY_SKILL_FILTERS, onlyUpgradable: true }).results).toEqual([live]);
});

test("URL family takes precedence over list memory and legacy level mode is ignored", () => {
  const raw = JSON.stringify({ families: ["live"], query: "boost", levelMode: "all", bands: [3, "x"], expandedKeys: ["support:1"] });
  const saved = restoreSkills(raw, "support");
  expect(saved.filters).toEqual({ ...EMPTY_SKILL_FILTERS, family: "support", query: "boost", bands: [3] });
  expect(saved.expandedKeys).toEqual(["support:1"]);
  expect(restoreSkills(raw, null).filters.family).toBe("live");
  expect(restoreSkills(JSON.stringify({ family: "leader" }), "unknown").filters.family).toBe("leader");
  expect(restoreSkills(JSON.stringify({ families: ["live", "leader"] }), null).filters.family).toBe("all");
  expect(restoreSkills("{invalid", "gekisouSupport").filters.family).toBe("gekisouSupport");
});

test("level ranges only merge consecutive identical effects", () => {
  expect(skillLevelRanges([...live.entry.levels, { level: 8, description: "Score +45%" }])).toEqual([
    { from: 1, to: 2, description: "Score +15%" },
    { from: 6, to: 6, description: "Score +45%" },
    { from: 8, to: 8, description: "Score +45%" },
  ]);
});

test("the skills list has one tab strip and only shows summaries before expansion", () => {
  const html = renderToStaticMarkup(
    <SkillsExplorer locale="en-US" servers={["tw"]} initialCards={[{ ...member, servers: ["tw"] }]} bands={[]} skillDictionaries={{ tw: dictionary }} />,
  );
  expect(html.match(/role="tablist"/g)).toHaveLength(1);
  expect(html.match(/role="tab"/g)).toHaveLength(6);
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html).toContain('aria-expanded="false" aria-controls="skill-live-1"');
  expect(html).toContain('aria-expanded="false" aria-controls="skill-support-1"');
  expect(html).toContain("Lv.6");
  expect(html).toContain("Score +45%");
  expect(html).not.toContain("Score +15%");
  expect(html).not.toContain("Sunrise");
  expect(html).not.toContain("Token 101");
  expect(html).not.toContain("Lv.1–5");
});

test("expanded skills link to the right card type and only their own upgrade costs", () => {
  const html = renderToStaticMarkup(<SkillDetails locale="en-US" row={live} />);
  expect(html).toContain("Lv.1–2");
  expect(html).toContain("Score +15%");
  expect(html).toMatch(/Score \+<strong[^>]*>45%<\/strong>/);
  expect(html).toContain('href="/en/cards/12"');
  expect(html).toContain('href="/en/items/101"');
  expect(html).not.toContain("/items/202");
  expect(html).not.toContain("Midnight");
  const supportHtml = renderToStaticMarkup(<SkillDetails locale="en-US" row={assist} />);
  expect(supportHtml).toContain('href="/en/support-cards/34"');
  expect(supportHtml).not.toContain("Secret");
  expect(supportHtml).not.toContain("<table");
});

test("support cards keep the three views and filter without a dictionary shortcut", () => {
  const html = renderToStaticMarkup(
    <SupportCardsExplorer locale="en-US" servers={["tw"]} initialSupportCards={[]} skillNames={{ live: {}, support: {} }} />,
  );
  for (const key of ["cards.view.card", "cards.view.square", "collectionView.table", "filter.title"]) {
    expect(html).toContain(`aria-label="${t("en-US", key)}"`);
  }
  expect(html).not.toContain("/skills");
});
