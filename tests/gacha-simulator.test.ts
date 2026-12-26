import { describe, expect, test } from "bun:test";
import type { GachaDrawEntry } from "@/lib/gacha/data";
import {
  buildSimulatorPool, drawMany, EMPTY_TALLY, groupDraws, isOfficialConfig, newPrizes, officialConfig, parseSimulatorConfig, prizeKey, rateTotal, recordDraws,
  setPickupCards, setPoolCards, ungroupDraws, type SimulatorCard, type SimulatorGacha,
} from "@/lib/gacha/simulator";

function entry(kind: GachaDrawEntry["kind"], id: number, rarity: number, weight: number, pickup = false): GachaDrawEntry {
  return { kind, id, amount: 1, rarity, weight, pickup };
}

function card(kind: SimulatorCard["kind"], id: number, rarity: number): SimulatorCard {
  return { kind, id, assetId: id, characterId: 1, bandId: 1, rarity, cardType: 1, name: `c${id}`, title: "", searchText: "" };
}

// SSR 3% (half of it the pickup), SR 17%, R 80%.
const draws = [
  entry("member", 51, 4, 150, true), entry("member", 52, 4, 50), entry("member", 53, 4, 50), entry("member", 54, 4, 50),
  entry("member", 31, 3, 850), entry("support", 26, 3, 850),
  entry("member", 1, 2, 4000), entry("support", 1, 2, 4000),
];
const gacha: SimulatorGacha = {
  id: 7, name: "g", bannerPath: "", startAt: "", endAt: "", isLimited: false, category: "stars", searchText: "g",
  groups: groupDraws(draws), ten: { count: 10, guaranteeCount: 1, guaranteeRarity: 3 }, items: [],
};
const cards = new Map([
  ...draws.map((prize) => card(prize.kind as SimulatorCard["kind"], prize.id, prize.rarity)),
  card("member", 60, 4), card("member", 71, 20),
].map((value) => [prizeKey(value), value]));
const official = officialConfig(7);
const tier = (config: typeof official, key: string) => buildSimulatorPool(gacha, config, cards).tiers.find((value) => value.key === key)!;
const odds = (config: typeof official, key: string) => {
  const { entries } = buildSimulatorPool(gacha, config, cards);
  return entries.filter((value) => prizeKey(value) === key).reduce((sum, value) => sum + value.weight, 0) / entries.reduce((sum, value) => sum + value.weight, 0);
};

describe("simulator pool", () => {
  test("grouping keeps every prize", () => {
    expect(groupDraws(draws).length).toBeLessThan(draws.length);
    expect(ungroupDraws(groupDraws(draws)).map(prizeKey).sort()).toEqual(draws.map(prizeKey).sort());
  });

  test("an unchanged gacha keeps its own odds", () => {
    for (const prize of draws) expect(odds(official, prizeKey(prize))).toBeCloseTo(prize.weight / 10000, 10);
    expect(tier(official, "member-4")).toMatchObject({ share: 50, pickups: ["member-51"] });
    expect(tier(official, "member-4").rate).toBeCloseTo(3, 10);
    expect(rateTotal(buildSimulatorPool(gacha, official, cards).tiers)).toBe(100);
  });

  test("a new rate scales the tier and keeps the odds inside it", () => {
    const config = { ...official, rates: { "member-4": 100, "member-3": 0, "support-3": 0, "member-2": 0, "support-2": 0 } };
    expect(odds(config, "member-51")).toBeCloseTo(0.5, 10);
    expect(odds(config, "member-52")).toBeCloseTo(1 / 6, 10);
    expect(buildSimulatorPool(gacha, config, cards).entries.every((value) => value.rarity === 4)).toBe(true);
  });

  test("a full pickup share leaves nothing for the other cards", () => {
    const config = { ...official, shares: { "member-4": 100 } };
    expect(odds(config, "member-51")).toBeCloseTo(0.03, 10);
    expect(buildSimulatorPool(gacha, config, cards).entries.map(prizeKey)).not.toContain("member-52");
  });

  test("pickup cards join the pool and split the share evenly", () => {
    const pool = buildSimulatorPool(gacha, official, cards);
    const config = setPickupCards(official, pool, ["member-60"], true);
    expect(tier(config, "member-4").pickups).toEqual(["member-51", "member-60"]);
    expect(odds(config, "member-51")).toBeCloseTo(0.0075, 10);
    expect(odds(config, "member-52")).toBeCloseTo(0.005, 10);
    const cleared = setPickupCards(config, buildSimulatorPool(gacha, config, cards), ["member-60", "member-51"], false);
    expect(tier(cleared, "member-4")).toMatchObject({ pickups: [], share: 0 });
    expect(tier(cleared, "member-4").cards).toHaveLength(5);
    expect(odds(cleared, "member-51")).toBeCloseTo(0.006, 10);
  });

  test("cards can be taken out of the pool and put back", () => {
    const removed = setPoolCards(official, gacha, ["member-1", "support-1"], false);
    expect(tier(removed, "member-2").cards).toHaveLength(0);
    expect(tier(removed, "member-2").chance).toBe(0);
    expect(tier(removed, "member-4").chance).toBeCloseTo(15, 10);
    expect(isOfficialConfig(setPoolCards(removed, gacha, ["member-1", "support-1"], true))).toBe(true);
  });

  test("a card its gacha lists but never brings can be added", () => {
    const listed = { ...gacha, groups: groupDraws([...draws, entry("support", 40, 3, 0)]) };
    const withCard = new Map([...cards, ["support-40", card("support", 40, 3)]]);
    const sizeOf = (config: typeof official) => buildSimulatorPool(listed, config, withCard).tiers.find((value) => value.key === "support-3")!.cards.length;
    expect(sizeOf(official)).toBe(1);
    const added = setPoolCards(official, listed, ["support-40"], true);
    expect(sizeOf(added)).toBe(2);
    expect(isOfficialConfig(setPoolCards(added, listed, ["support-40"], false))).toBe(true);
  });

  test("a rarity the gacha lacks starts at no chance until it gets a rate", () => {
    const added = setPoolCards(official, gacha, ["member-71"], true);
    expect(tier(added, "member-20")).toMatchObject({ rate: 0, cards: ["member-71"] });
    expect(odds({ ...added, rates: { "member-20": 25 } }, "member-71")).toBeCloseTo(0.2, 10);
  });
});

describe("simulator draws", () => {
  const pool = buildSimulatorPool(gacha, official, cards);

  test("every full ten draws carry the guarantee and the rest does not", () => {
    // Always the last prize: the R support card, or the last SR where the guarantee applies.
    const drawn = drawMany(pool, 25, () => 0.999999);
    expect(drawn).toHaveLength(25);
    expect(drawn.map((value) => value.rarity).flatMap((rarity, index) => (rarity >= 3 ? [index] : []))).toEqual([9, 19]);
  });

  test("an empty pool draws nothing", () => {
    const none = buildSimulatorPool(gacha, { ...official, rates: Object.fromEntries(pool.tiers.map((value) => [value.key, 0])) }, cards);
    expect(drawMany(none, 10)).toEqual([]);
  });

  test("the tally counts tiers, pickups, new cards and high-rarity positions", () => {
    const drawn = [draws[6]!, draws[0]!, draws[6]!, draws[1]!];
    expect(newPrizes(EMPTY_TALLY, drawn)).toEqual([true, true, false, true]);
    const tally = recordDraws(recordDraws(EMPTY_TALLY, drawn), [draws[0]!]);
    expect(tally).toMatchObject({ total: 5, pickups: 2, byTier: { "member-2": 2, "member-4": 3 } });
    expect(tally.top.map((pull) => [pull.key, pull.at])).toEqual([["member-51", 2], ["member-52", 4], ["member-51", 5]]);
    expect(newPrizes(tally, [draws[0]!, draws[2]!])).toEqual([false, true]);
  });
});

describe("stored configuration", () => {
  test("survives a round trip", () => {
    const config = { ...official, rates: { "member-4": 6 }, pickups: ["member-51"], guarantee: { count: 2, rarity: 4 } };
    expect(parseSimulatorConfig(JSON.stringify(config))).toEqual(config);
  });

  test("damaged values fall back to the gacha's own", () => {
    expect(parseSimulatorConfig("{")).toBeNull();
    expect(parseSimulatorConfig('{"gachaId":"7"}')).toBeNull();
    expect(parseSimulatorConfig(JSON.stringify({ gachaId: 7, rates: { "member-4": 400, x: 1 }, pickups: ["x", "member-1", "member-1"], guarantee: { count: 99, rarity: 4 } })))
      .toEqual({ ...official, pickups: ["member-1"] });
  });
});
