import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import GachaSimulator from "@/components/gacha/GachaSimulator";
import type { GachaDetailViewModel } from "@/lib/gacha/data";

test("the gacha page opens the full simulator on its own gacha", () => {
  const gacha = {
    id: 37, memberCards: [], supportCards: [], items: [], drawOptions: [],
    draws: [{ kind: "member", id: 1, amount: 1, rarity: 2, weight: 1, pickup: false }],
    drawPlans: { single: { count: 1, guaranteeCount: 0, guaranteeRarity: 0 }, ten: { count: 10, guaranteeCount: 0, guaranteeRarity: 0 } },
  } as unknown as GachaDetailViewModel;
  expect(renderToStaticMarkup(<GachaSimulator locale="zh-CN" gacha={gacha} />)).toContain('href="/tools/gacha-simulator?gacha=37"');
  expect(renderToStaticMarkup(<GachaSimulator locale="ja-JP" gacha={gacha} />)).toContain('href="/ja/tools/gacha-simulator?gacha=37"');
});
