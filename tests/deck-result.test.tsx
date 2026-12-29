import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { assetConfig } from "../src/config/assets";
import DeckResult from "../src/components/deck/DeckResult";
import DeckEngineNotice from "../src/components/deck/DeckEngineNotice";
import type { BoxCatalog } from "../src/components/box/BoxManager";
import { createBox, createCard } from "../src/lib/box/model";
import { parseDeckAnswer, type DeckAnswer, type DeckIssue } from "../src/lib/deck/answer";
import { t } from "../src/i18n";
import type { AppLocale } from "../src/config/locales";

test("the engine notice identifies the override or the pinned solver in the guide", () => {
  const model = { name: "ournotes-deck", source: "https://example.invalid/ournotes-deck.git", commit: "1234abcd".repeat(5) };
  const html = renderToStaticMarkup(<DeckEngineNotice locale="en-US" model={model} />);
  expect(html).toContain("Engine: ournotes-deck · 1234abcd");
  expect(html).toContain(`href="https://example.invalid/ournotes-deck/tree/${model.commit}"`);
  expect(html).not.toContain("Haneoka");
  const guide = renderToStaticMarkup(<DeckEngineNotice locale="en-US" />);
  expect(guide).toContain("ournotes-deck · search-28fc7114c516");
  expect(guide).not.toContain("Haneoka");
  expect(guide).not.toContain("Loading");
  expect(t("en-US", "deckShare.engineFooter", { name: model.name, commit: model.commit.slice(0, 8) })).toContain("ournotes-deck · 1234abcd");
});

const render = (locale: AppLocale, errors: DeckIssue[]) => {
  const box = createBox("tw", "box", 1);
  box.save = { server: "intl", accountId: "20000000001", sha256: "a".repeat(64), uploadedAt: 1 };
  const answer: DeckAnswer = { final: true, status: "invalid", missing: [], errors, result: null };
  return renderToStaticMarkup(<DeckResult locale={locale} goal="power" rateBasis={null} stale={false} timeLimit={30} box={box} catalog={{ members: [], snaps: [] }} linked busy={false}
    job={{ status: "done", key: "input", answer, rate: null, stopped: false }} onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
};
test("grouped memory validation errors retain their diagnostic path, code and reason", () => {
  const error = { path: "_player._memory._members[0]._unlocked", code: "invalid_type", message: "Expected a boolean" };
  const html = render("en-US", [error]);
  expect(html).toContain(error.path); expect(html).toContain(error.code); expect(html).toContain(error.message);
  expect(html).toContain('class="dr-issue-details"');
});
test("unrecognized linked save records name calculation data separately in the core locales", () => {
  for (const locale of ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"] as const) {
    const html = render(locale, [{ path: "_player._memory._supports[0]._id", code: "unknown_id", message: "Unknown snap identity" }]);
    expect(html).toContain(t(locale, "deckWorkspace.solver.statusNote.invalidDataLinked"));
    expect(html).toContain("_player._memory._supports[0]._id");
  }
});
test("each missing player value has its own jump row alongside the card fill row", () => {
  const box = createBox("tw", "box", 1);
  box.cards.push(createCard("member", "m61", "61"));
  const answer: DeckAnswer = { final: true, status: "incomplete", missing: [
    { path: "declared._vip._rank", code: "missing", message: "the selected goal reads this value" },
    { path: "_player._characters", code: "missing", message: "characters 12, 13 are not listed and the list is partial" },
    { path: "_player._bandItems", code: "missing", message: "band item 501 is not listed and the list is partial" },
    { path: "_player._memory._musicGroups", code: "missing", message: "memory music group 1 is not listed and the list is partial" },
    { path: "_player._memberCards[0]._exp", code: "missing", message: "member card _masterId 61: the selected goal reads this value" },
  ], errors: [], result: null };
  const html = renderToStaticMarkup(<DeckResult locale="zh-CN" goal="power" rateBasis={null} stale={false} timeLimit={30} box={box} catalog={{ members: [], snaps: [] }} linked={false} busy={false}
    job={{ status: "done", key: "input", answer, rate: null, stopped: false }} onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
  const players = html.slice(html.indexOf('class="dr-issue-players"'), html.indexOf('class="dr-issue-details"'));
  expect((players.match(/<li>/g) ?? []).length).toBe(4);
  for (const label of ["缺 T.G.W CARD 等级", "角色 Rank", "家具", "回忆"]) expect(players).toContain(label);
  expect((players.match(/打开玩家养成/g) ?? []).length).toBe(4);
  expect(html).toContain("补填");
});

const team = (rank: number, members: number[], score: number) => ({ rank, rankCertified: true, leader: { member: members[2], snap: null },
  others: members.filter((_, slot) => slot !== 2).map(member => ({ member, snap: null })), power: 100, value: { score, payoff: null },
  orders: { count: 120, min: { score: score - 30, order: [5, 4, 3, 2, 1] }, median: { score: score - 5, order: [2, 1, 3, 4, 5] }, max: { score: score + 20, order: [1, 2, 3, 4, 5] } },
  layout: { members, snaps: [null, null, null, null, null] as (number | null)[] } });
test("an average result opens the first team, folds the others and shows where its skill orders fall", () => {
  const answer = parseDeckAnswer(JSON.stringify({ format: "ournotes-deck.account-recommendation/1", final: true, status: "ok", result: {
    goal: { kind: "freeLive" }, metric: { kind: "score" }, aggregation: "expected", phase: "done", elapsedMs: 10, optimality: { proven: true },
    teams: [team(1, [1, 2, 3, 4, 5], 1000), team(2, [1, 2, 3, 4, 6], 990)] } }));
  const html = renderToStaticMarkup(<DeckResult locale="en-US" goal="free" rateBasis={null} stale={false} timeLimit={60} box={null} catalog={{ members: [], snaps: [] }} linked={false} busy={false}
    job={{ status: "done", key: "expected", answer, rate: null, stopped: false }} onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
  expect((html.match(/<details open="">/g) ?? []).length).toBe(1);
  expect((html.match(/<details>/g) ?? []).length).toBe(1);
  expect(html).toContain("Skill order");
  expect(html).toContain("120 orders");
  for (const label of ["Best", "Median", "Worst", "Average"]) expect(html).toContain(label);
  expect(html).toContain('aria-label="1 → 2 → 3 → 4 → 5"');
  expect(html).toContain('aria-label="5 → 4 → 3 → 2 → 1"');
  expect(html).toContain("1,020");
  expect(html).toContain("−10");
  expect(html).toContain("1 slots differ from #1");
});
test("a result names its member cards and Snaps by card title, never by character", () => {
  const members = [1, 2, 3, 4, 5, 6].map(id => ({ id, assetId: id, characterId: id, bandId: 1, rarity: 4, cardType: "cool", title: `Card title ${id}`, characterName: `Character ${id}` })) as unknown as BoxCatalog["members"];
  const snaps = [{ id: 11, assetId: 11, rarity: 4, cardType: 1, title: "Snap title 11", name: "Character 11", characterIds: [], characters: [] }] as unknown as BoxCatalog["snaps"];
  const first = team(1, [1, 2, 3, 4, 5], 1000);
  first.layout.snaps = [11, null, null, null, null];
  const answer = parseDeckAnswer(JSON.stringify({ format: "ournotes-deck.account-recommendation/1", final: true, status: "ok", result: {
    goal: { kind: "freeLive" }, metric: { kind: "score" }, aggregation: "expected", phase: "done", elapsedMs: 10, optimality: { proven: true },
    teams: [first, team(2, [1, 2, 3, 4, 6], 990)] } }));
  const html = renderToStaticMarkup(<DeckResult locale="en-US" goal="free" rateBasis={null} stale={false} timeLimit={60} box={null} catalog={{ members, snaps }} linked={false} busy={false}
    job={{ status: "done", key: "expected", answer, rate: null, stopped: false }} onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
  expect(html).toContain('aria-label="Card title 1 → Card title 2 → Card title 3 → Card title 4 → Card title 5"');
  expect(html).toContain('<span class="dr-step-name" aria-hidden="true">Card title 3</span>');
  expect(html).toContain('<strong class="dr-slot-name" title="Card title 1"><span class="dr-slot-tag">1</span>Card title 1</strong>');
  expect(html).toContain('<strong class="dr-slot-name" title="Card title 3"><span class="dr-slot-tag">Leader</span>Card title 3</strong>');
  expect(html).toContain('<strong class="dr-slot-name" title="Snap title 11">Snap title 11</strong>');
  // Slots without a Snap keep their place: four in the first team, five in the folded second one.
  expect((html.match(/class="dr-slot-card dr-slot-snap dr-slot-empty"/g) ?? []).length).toBe(9);
  expect(html.replace(/ alt="[^"]*"/g, "")).not.toContain("Character ");
});

test("omits the native formation box when the native UI library is disabled and defers folded teams when enabled", () => {
  const answer = parseDeckAnswer(JSON.stringify({ format: "ournotes-deck.account-recommendation/1", final: true, status: "ok", result: {
    goal: { kind: "freeLive" }, metric: { kind: "score" }, aggregation: "expected", phase: "done", elapsedMs: 10, optimality: { proven: true },
    teams: [team(1, [1, 2, 3, 4, 5], 1000), team(2, [1, 2, 3, 4, 6], 990)] } }));
  const rateAnswer = parseDeckAnswer(JSON.stringify({ format: "ournotes-deck.account-recommendation/1", final: true, status: "ok", result: {
    goal: { kind: "challengeLive" }, metric: { kind: "eventPoints" }, aggregation: "expected", phase: "done", elapsedMs: 5, optimality: { proven: true },
    teams: [team(1, [1, 2, 3, 4, 5], 500)] } }));
  const levelsAnswer = parseDeckAnswer(JSON.stringify({ format: "ournotes-deck.account-recommendation/1", final: true, status: "ok", result: {
    goal: { kind: "freeLive" }, metric: { kind: "combined", levels: [[{ kind: "eventPoints", weight: 1 }, { kind: "challengePoints", weight: 2 }]] },
    aggregation: "expected", phase: "done", elapsedMs: 10, optimality: { proven: true },
    teams: [
      { ...team(1, [1, 2, 3, 4, 5], 1000), value: { score: 1000, payoff: { score: 1000 } }, levels: [{ value: { score: 1000 }, terms: [{ score: 800 }, { score: 200 }] }] },
      { ...team(2, [1, 2, 3, 4, 6], 990), value: { score: 990, payoff: { score: 990 } }, levels: [{ value: { score: 990 }, terms: [{ score: 790 }, { score: 200 }] }] },
    ] } }));
  const original = assetConfig.gameUiLibraries.tw;
  try {
    (assetConfig.gameUiLibraries as Record<string, string>).tw = "";
    const disabled = renderToStaticMarkup(<DeckResult locale="zh-CN" goal="eventPoints" rateBasis={{ song: "Song", difficulty: "expert", cost: 200 }}
      stale={false} timeLimit={60} box={null} catalog={{ members: [], snaps: [] }} linked={false} busy={false}
      job={{ status: "done", key: "mix", answer: levelsAnswer, rate: rateAnswer, stopped: false }}
      onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
    expect(disabled).not.toContain('class="dr-formation"');
    expect(disabled).not.toContain("mn-native-card--formationGroup");
    expect((disabled.match(/class="dr-slots-section"/g) ?? []).length).toBe(3);

    (assetConfig.gameUiLibraries as Record<string, string>).tw = "https://example.invalid/game-ui/tw/manifest.json";
    const enabled = renderToStaticMarkup(<DeckResult locale="zh-CN" goal="free" rateBasis={null}
      stale={false} timeLimit={60} box={null} catalog={{ members: [], snaps: [] }} linked={false} busy={false}
      job={{ status: "done", key: "expected", answer, rate: null, stopped: false }}
      onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
    expect((enabled.match(/class="dr-formation"/g) ?? []).length).toBe(1);
    expect((enabled.match(/mn-native-card--formationGroup/g) ?? []).length).toBe(1);

    const enabledMix = renderToStaticMarkup(<DeckResult locale="zh-CN" goal="eventPoints" rateBasis={{ song: "Song", difficulty: "expert", cost: 200 }}
      stale={false} timeLimit={60} box={null} catalog={{ members: [], snaps: [] }} linked={false} busy={false}
      job={{ status: "done", key: "mix", answer: levelsAnswer, rate: rateAnswer, stopped: false }}
      onStop={() => {}} onRerun={() => {}} onEditCard={() => {}} onPlayer={() => {}} onAnswerAll={() => {}} />);
    expect((enabledMix.match(/class="dr-formation"/g) ?? []).length).toBe(1);
  } finally {
    (assetConfig.gameUiLibraries as Record<string, string>).tw = original;
  }
});
