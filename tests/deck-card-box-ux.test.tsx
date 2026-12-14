import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps, ReactNode } from "react";
import { AppTheme } from "../src/components/AppTheme";
import BoxManager, { commitSelectedCards, updateSelectionByKind } from "../src/components/box/BoxManager";
import CardIdentitySelection, { toggleIdentitySelection } from "../src/components/box/CardIdentitySelection";
import DeckWorkspace from "../src/components/deck/DeckWorkspace";
import { t, messagesByLocale } from "../src/i18n";
import { getMessageByPath } from "../src/i18n/translate";
import { createBox, createCard, type CardBox } from "../src/lib/box/model";
import { getCardBoxSession } from "../src/lib/box/session";
import type { CardViewModel } from "../src/lib/cards/data";
import "fake-indexeddb/auto";

const renderThemed = (node: ReactNode) => renderToStaticMarkup(<AppTheme>{node}</AppTheme>).replace(/<style[^>]*>[\s\S]*?<\/style>/g, "");
const noop = () => {};
const member = (id: number): CardViewModel => ({
  id, assetId: id, characterId: id, bandId: 1, rarity: 4, cardType: 1, title: `Member ${id}`, characterName: `Character ${id}`,
  bandName: "Band", characterColor: "#ffffff", performancePower: 1, technicPower: 1, visualPower: 1, totalPower: 3,
  startAt: "2000/01/01 00:00:00+09:00", gachaVoice: "", liveSkillId: 1, leaderSkillId: 1, gekisouSkillId: 1, searchText: `member ${id}`,
});
const managerProps = (box: CardBox, view?: CardBox) => ({
  locale: "en-US" as const, box, view, mode: "local" as const, busy: false, commit: async () => true,
  members: [member(1), member(2)], snaps: [],
});

afterEach(async () => {
  const session = getCardBoxSession("jp");
  if (session.getSnapshot().busy) await session.load();
  if (session.getSnapshot().box) await session.remove();
});

describe("deck card-box UX", () => {
  test("an empty deck pool offers save, screenshot, card-box backup, and manual card entry", () => {
    const html = renderThemed(<DeckWorkspace locale="en-US" page="deck" servers={["tw"]} members={[]} snaps={[]} songs={[]} />);
    expect(html).toContain(t("en-US", "deckWorkspace.gameSave.importAction"));
    expect(html).toContain(t("en-US", "deckWorkspace.screenshotImport"));
    expect(html).toContain("Import card box");
    expect(html).toContain("Add cards");
  });

  test("a Snap-only pool keeps both counts and explains that a Member is required", async () => {
    const session = getCardBoxSession("jp");
    await session.load();
    if (session.getSnapshot().box) await session.remove();
    await session.start("temporary");
    const box = session.getSnapshot().box!;
    await session.commit({ ...box, cards: [createCard("snap", "snap-card", "76")] });

    const html = renderThemed(<DeckWorkspace locale="en-US" page="deck" servers={["jp"]} members={[]} snaps={[]} songs={[]} />);
    expect(html).toContain('<strong>0</strong><span>Members</span>');
    expect(html).toContain('<strong>1</strong><span>Snaps</span>');
    expect(html).toContain(t("en-US", "deckWorkspace.solver.membersRequired"));
    expect(html).toContain(t("en-US", "deckWorkspace.composer.emptyTitleMembers"));
    expect(html).toContain(t("en-US", "deckWorkspace.composer.emptyDescriptionSnapsOnly"));
    expect(html).toMatch(/<button(?=[^>]*disabled="")[^>]*>[\s\S]*?Build team<\/button>/);
  });

  test("an empty result panel offers manual entry and both import paths", () => {
    const html = renderThemed(<DeckWorkspace locale="en-US" page="deck" servers={["tw"]} members={[]} snaps={[]} songs={[]} />);
    expect(html).toContain(t("en-US", "deckWorkspace.composer.emptyDescription"));
    const start = html.indexOf('class="dc-empty-team"');
    expect(start).toBeGreaterThan(-1);
    const panel = html.slice(start, html.indexOf("</section>", start));
    expect(panel).toContain(t("en-US", "deckWorkspace.addCardsAction"));
    expect(panel).toContain(t("en-US", "deckWorkspace.gameSave.importAction"));
    expect(panel).toContain(t("en-US", "deckWorkspace.screenshotImport"));
  });

  test("the manager exposes batch add and card-box import, while a linked view stays read-only", () => {
    const box = createBox("jp", "box");
    const html = renderThemed(<BoxManager {...managerProps(box)} />);
    expect(html).toContain("Add cards");
    expect(html).toContain("Import card box");

    const linked = { ...box, save: { server: "jp" as const, accountId: "1", sha256: "a".repeat(64), uploadedAt: 1 } };
    const linkedHtml = renderThemed(<BoxManager {...managerProps(linked, linked)} />);
    expect(linkedHtml).not.toContain("Add cards");
    expect(linkedHtml).not.toContain("Import card box");
  });

  test("multiple identity selection shows its selected count and disables cards already in the box", () => {
    const props = {
      locale: "en-US" as const,
      kind: "member" as const,
      catalog: { members: [member(1), member(2)], snaps: [] },
      value: null,
      onChange: noop,
      multiple: true,
      selectedIds: ["1", "2"],
      onSelectionChange: noop,
      disabledIds: ["2"],
      confirmLabel: "Add selected",
      onConfirmMultiple: noop,
    } as unknown as ComponentProps<typeof CardIdentitySelection>;
    const html = renderThemed(<CardIdentitySelection {...props} />);
    expect(html).toContain("1 selected");
    expect(html).toContain("Add selected");
    expect(html).toMatch(/<button(?=[^>]*aria-pressed="true")[^>]*>/);
    const secondCard = html.split('data-card-id="2"')[1]?.split("</li>")[0] ?? "";
    expect(secondCard).toContain('disabled=""');
    expect(secondCard).not.toContain('aria-pressed="true"');
  });

  test("changing a selection toggles only the active card kind and keeps the other draft", () => {
    const draft = { member: ["1"], snap: ["76"] };
    const next = updateSelectionByKind(draft, "member", toggleIdentitySelection(draft.member, "2"));
    expect(next.member).toEqual(["1", "2"]);
    expect(next.snap).toEqual(["76"]);
    expect(updateSelectionByKind(next, "snap", toggleIdentitySelection(next.snap, "76"))).toEqual({ member: ["1", "2"], snap: [] });
    expect(toggleIdentitySelection(next.member, "2", ["2"])).toEqual(["1", "2"]);
  });

  test("one batch commit adds valid unique identities and skips stale or existing selections", async () => {
    const box = createBox("jp", "box");
    box.cards.push(createCard("member", "existing-member", "1"));
    const writes: { box: CardBox; revision?: number }[] = [];
    const saved = await commitSelectedCards(box, "member", ["1", "2", "2", "999"], { members: [member(1), member(2)], snaps: [] },
      async (next, revision) => { writes.push({ box: next, revision }); return true; });
    expect(saved).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.revision).toBe(box.revision);
    expect(writes[0]?.box.cards.filter(card => card.kind === "member").map(card => card.identity.value)).toEqual(["1", "2"]);
  });

  test("a failed batch commit is reported to its caller", async () => {
    const box = createBox("jp", "box");
    let writes = 0;
    const saved = await commitSelectedCards(box, "member", ["1"], { members: [member(1)], snaps: [] }, async () => { writes++; return false; });
    expect(saved).toBe(false);
    expect(writes).toBe(1);
  });

  test("batch-add and empty-state guidance copy exists in all five core locales", () => {
    const locales = ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"] as const;
    const keys = ["addCardsAction", "addCardsSelectedCount", "addCardsConfirm", "importCardBoxAction", "solver.membersRequired", "solver.emptyBox",
      "composer.emptyTitle", "composer.emptyDescription", "composer.emptyDescriptionLinked", "composer.emptyTitleMembers", "composer.emptyDescriptionSnapsOnly",
      "createBoxForCards", "addCardsAfterSetup", "continueAddCards", "storagePromptCreate", "manualSupplement", "collection.emptyCardsNote"];
    for (const locale of locales) for (const key of keys) {
      const path = `deckWorkspace.${key}`;
      expect(getMessageByPath(messagesByLocale[locale], path)).toBeDefined();
      expect(t(locale, path, { count: 2 }).length).toBeGreaterThan(0);
    }
  });
});
