import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppTheme } from "@/components/AppTheme";
import { DeckEventSourceControls } from "@/components/deck/DeckManualEventDialog";
import DeckTeamGrowthPanel from "@/components/deck/DeckTeamGrowthPanel";
import { createBox, type CardBox } from "@/lib/box/model";
import { boxAccountJson } from "@/lib/deck/account-envelope";
import { defaultDeckGoalInput, recommendationRequest, type DeckEvent } from "@/lib/deck/goals";
import type { DeckTeamGrowthReport } from "@/lib/deck/growth";
import {
  buildManualEventEffects,
  extractManualEventTemplate,
  isDeckEventEffect,
  type DeckEventEffect,
} from "@/lib/deck/manual-event";
import { buildTheoreticalMaxBox, maxMemberLevelForRarity, maxSnapLevelForRarity } from "@/lib/deck/theoretical-box";
import { isCurrentDeckWorkerReply, parseDeckWorkerEvent } from "@/lib/deck/worker-protocol";
import { deckSaveTables } from "./fixtures/deck";

const SAMPLE_EFFECTS: DeckEventEffect[] = [
  {
    resourceType: 2,
    characterId: 0,
    bandId: 0,
    cardType: 1,
    tagId: 0,
    memberCardId: 0,
    supportCardId: 0,
    bonusType: 0,
    perRank: [1000, 1000, 1000, 1000, 1000],
  },
  {
    resourceType: 2,
    characterId: 0,
    bandId: 1,
    cardType: 0,
    tagId: 0,
    memberCardId: 0,
    supportCardId: 0,
    bonusType: 0,
    perRank: [2000, 2000, 2000, 2000, 2000],
  },
  {
    resourceType: 2,
    characterId: 0,
    bandId: 0,
    cardType: 0,
    tagId: 0,
    memberCardId: 51,
    supportCardId: 0,
    bonusType: 0,
    perRank: [2000, 2500, 3000, 3500, 5000],
  },
  {
    resourceType: 2,
    characterId: 0,
    bandId: 0,
    cardType: 0,
    tagId: 0,
    memberCardId: 51,
    supportCardId: 0,
    bonusType: 2,
    perRank: [1000, 1000, 1000, 1000, 2000],
  },
  {
    resourceType: 3,
    characterId: 0,
    bandId: 0,
    cardType: 0,
    tagId: 0,
    memberCardId: 0,
    supportCardId: 76,
    bonusType: 0,
    perRank: [1000, 1200, 1400, 1600, 2000],
  },
];

const SAMPLE_EVENT: DeckEvent = {
  id: 50,
  name: "Test Event",
  itemId: null,
  startAt: "2026/09/01 15:00:00",
  endAt: "2026/09/09 20:59:59",
  challengeMusics: [],
  effects: SAMPLE_EFFECTS,
};

describe("Manual event bonuses", () => {
  test("extracts templates and serializes the selected effects for both reward and power goals", () => {
    const template = extractManualEventTemplate(SAMPLE_EVENT);
    expect(template).not.toBeNull();
    expect(template!.memberTiers).toHaveLength(1);
    expect(template!.memberTiers[0]!.maxPointPercent).toBe(50);
    expect(template!.memberTiers[0]!.maxParamPercent).toBe(20);
    expect(template!.snapTiers[0]!.maxPointPercent).toBe(20);
    expect(template!.defaultDraft).toEqual({
      templateEventId: 50,
      attributes: [1],
      targetKind: "band",
      targets: [1],
      featuredMembers: [{ cardId: 51, tierKey: template!.memberTiers[0]!.key }],
      featuredSnaps: [{ cardId: 76, tierKey: template!.snapTiers[0]!.key }],
    });

    const editedEffects = buildManualEventEffects(template!, {
      templateEventId: 50,
      attributes: [2, 4],
      targetKind: "character",
      targets: [3],
      featuredMembers: [{ cardId: 55, tierKey: template!.memberTiers[0]!.key }],
      featuredSnaps: [{ cardId: 76, tierKey: template!.snapTiers[0]!.key }],
    });
    expect(editedEffects.every(isDeckEventEffect)).toBe(true);
    expect(editedEffects.filter((e) => e.cardType > 0).map((e) => e.cardType)).toEqual([2, 4]);
    expect(editedEffects.some((e) => e.characterId === 3 && e.bandId === 0)).toBe(true);
    expect(editedEffects.filter((e) => e.memberCardId === 55)).toHaveLength(2);

    const endedNow = Date.parse("2026-11-01T00:00:00Z");
    const ptInput = { ...defaultDeckGoalInput("eventPoints"), musicId: 100001, difficulty: "expert" as const };
    const reqJson = recommendationRequest(ptInput, {
      event: SAMPLE_EVENT,
      now: endedNow,
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
      manualEvent: true,
      eventEffects: editedEffects,
    });
    const parsedReq = JSON.parse(reqJson);
    expect(parsedReq.manualEvent).toBe(true);
    expect(parsedReq.eventEffects).toEqual(editedEffects);
    expect(parsedReq.metric).toMatchObject({ kind: "eventPoints", eventId: 50 });

    const powerInput = { ...defaultDeckGoalInput("power"), eventParameter: true };
    const powerJson = recommendationRequest(powerInput, {
      event: SAMPLE_EVENT,
      now: endedNow,
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
      manualEvent: true,
      eventEffects: editedEffects,
    });
    expect(JSON.parse(powerJson)).toMatchObject({
      goal: { kind: "power", eventParameter: true },
      eventIds: [50],
      manualEvent: true,
      eventEffects: editedEffects,
    });

    const controlsHtml = renderToStaticMarkup(
      <AppTheme>
        <DeckEventSourceControls
          locale="zh-CN"
          mode="custom"
          heldEvent={null}
          events={[SAMPLE_EVENT]}
          selectedEventId={50}
          customTemplates={[{ event: SAMPLE_EVENT, template: template! }]}
          customDraft={template!.defaultDraft}
          canCustom
          usesEventBonus={false}
          onModeChange={() => {}}
          onSelectedEventChange={() => {}}
          onOpenCustomModal={() => {}}
          onSwitchToEventGoal={() => {}}
        />
      </AppTheme>,
    );
    expect(controlsHtml).toContain("自定义模拟");
    expect(controlsHtml).toContain("配置模拟加成");
    expect(controlsHtml).toContain("1 乐队");
    expect(controlsHtml).toContain("切换为活动奖励计算");

    const zeroBonusEffects = buildManualEventEffects(template!, {
      templateEventId: 50,
      attributes: [],
      targetKind: "none",
      targets: [],
      featuredMembers: [],
      featuredSnaps: [],
    });
    expect(zeroBonusEffects).toEqual([]);
    const zeroReqJson = recommendationRequest(ptInput, {
      event: SAMPLE_EVENT,
      now: endedNow,
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
      manualEvent: true,
      eventEffects: zeroBonusEffects,
    });
    const parsedZeroReq = JSON.parse(zeroReqJson);
    expect(parsedZeroReq.manualEvent).toBe(true);
    expect(parsedZeroReq.eventEffects).toEqual([]);

    const pastTemplateJson = recommendationRequest(ptInput, {
      event: SAMPLE_EVENT,
      now: endedNow,
      constraints: { includeMembers: [], excludeMembers: [], excludeSnaps: [] },
      manualEvent: true,
    });
    const pastTemplate = JSON.parse(pastTemplateJson);
    expect(pastTemplate.manualEvent).toBe(true);
    expect(pastTemplate.eventEffects).toBeUndefined();
    expect(pastTemplate.eventIds).toEqual([50]);
  });
});

describe("Theoretical Max Box", () => {
  test("builds a capped account from an empty Box and leaves the original Box intact", () => {
    expect(maxMemberLevelForRarity(2, 5)).toBe(70);
    expect(maxMemberLevelForRarity(3, 5)).toBe(80);
    expect(maxMemberLevelForRarity(4, 5)).toBe(90);
    expect(maxSnapLevelForRarity(4, 5)).toBe(90);

    const existing = createBox("jp", "real-box", 100);
    const existingSnapshot = JSON.stringify(existing);
    const catalog = {
      members: [51, 52, 53, 54, 55].map((id, idx) => ({ id, rarity: 4, characterId: idx + 1 }) as never),
      snaps: [{ id: 76, rarity: 4 } as never],
    };
    const theoryFromNull: CardBox = buildTheoreticalMaxBox(null, "jp", catalog, deckSaveTables);
    const theoryFromOwned = buildTheoreticalMaxBox(existing, "jp", catalog, deckSaveTables);
    expect(theoryFromOwned.cards).toEqual(theoryFromNull.cards);
    expect(JSON.stringify(existing)).toBe(existingSnapshot);
    expect(theoryFromNull.cards).toHaveLength(6);
    expect(theoryFromNull.cards[0]!.fields.level.value).toBe(60);
    expect(theoryFromNull.cards[0]!.fields.awake.value).toBe(5);
    expect(theoryFromNull.cards[0]!.fields.rank.value).toBe(5);
    expect(theoryFromNull.cards[0]!.fields.liveSkillLevel.value).toBe(5);

    const target = { datasetId: "d".repeat(64), server: "jp" as const };
    const account = JSON.parse(boxAccountJson(target, theoryFromNull, deckSaveTables, { fallbackBandItems: true }));
    expect(account.account._player._memberCards).toHaveLength(5);
    expect(account.account._player._memberCards[0]).toMatchObject({ _masterId: 51, _exp: 321650, _awakeCount: 5, _liveSkillLevel: 5 });
    expect(account.account._player._supportCards).toEqual([{ _masterId: 76, _exp: 321650, _rank: 5 }]);
  });
});

describe("Team growth reports", () => {
  test("accepts the current worker reply and renders the leader upgrade and category controls", () => {
    const report: DeckTeamGrowthReport = {
      format: "moenotes.deck-growth/1",
      status: "ok",
      metricKind: "score",
      elapsedMs: 5,
      baseline: { primary: 1000000, score: 1000000, power: 250000 },
      cards: [{ kind: "member", slot: 0, cardId: 51, status: "upgradable" }],
      scenarios: [{
        kind: "member", slot: 0, cardId: 51, action: "liveSkillLevel", target: "step", from: 1, to: 2,
        after: { primary: 1002000, score: 1002000, power: 250000 },
        primaryGain: 2000, scoreGain: 2000, powerGain: 0,
      }],
    };
    const growthEvent = parseDeckWorkerEvent({
      type: "growthResult",
      jobId: "jp:growth:1",
      inputRevision: 1,
      growthJson: JSON.stringify(report),
    });
    expect(growthEvent?.type).toBe("growthResult");
    expect(isCurrentDeckWorkerReply({ jobId: "jp:growth:1", inputRevision: 1 }, growthEvent!)).toBe(true);
    expect(isCurrentDeckWorkerReply({ jobId: "jp:growth:1", inputRevision: 2 }, growthEvent!)).toBe(false);

    const panelHtml = renderToStaticMarkup(
      <AppTheme>
        <DeckTeamGrowthPanel
          locale="zh-CN"
          report={report}
          loading={false}
          onEvaluate={() => {}}
          memberById={new Map()}
          snapById={new Map()}
        />
      </AppTheme>,
    );
    expect(panelHtml).toContain("队伍单卡养成收益排序");
    expect(panelHtml).toContain("队长");
    expect(panelHtml).toContain("演出技能 1 → 2");
    expect(panelHtml).toContain("单项满级");
    expect(panelHtml).toContain("全部属性");
    expect(panelHtml).toContain("技能");
    expect(panelHtml).not.toContain("<select");
  });
});
