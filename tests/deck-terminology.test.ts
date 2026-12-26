import { expect, test } from "bun:test";
import { zhCN as zhCNDeckGuide } from "@/i18n/guides/deck/zh-CN";
import { zhTW as zhTWDeckGuide } from "@/i18n/guides/deck/zh-TW";
import { jaJP as jaJPDeckGuide } from "@/i18n/guides/deck/ja-JP";
import { zhCN as zhCNChartGuide } from "@/i18n/guides/chart-data/zh-CN";
import { zhTW as zhTWChartGuide } from "@/i18n/guides/chart-data/zh-TW";

test("deck guides use the official mode names", () => {
  const zh = JSON.stringify(zhCNDeckGuide);
  expect(zh).not.toContain("Live");
  expect(zh).not.toContain("竞技场");
  expect(zh).toContain("普通演出");
  expect(zh).toContain("挑战演出");
  expect(zh).toContain("激奏舞台");

  const tw = JSON.stringify(zhTWDeckGuide);
  expect(tw).not.toContain("Live");
  expect(tw).not.toContain("競技場");
  expect(tw).toContain("普通演出");
  expect(tw).toContain("挑戰演出");
  expect(tw).toContain("激奏舞台");

  const ja = JSON.stringify(jaJPDeckGuide);
  expect(ja).not.toContain("激奏区間");
  expect(ja).toContain("撃奏区間");
});

test("chart-data guides use the official Chinese Gekisou terms", () => {
  const zh = JSON.stringify(zhCNChartGuide);
  expect(zh).not.toContain("击奏");
  expect(zh).not.toContain("竞技场");
  expect(zh).not.toContain("撃奏ライブ");
  expect(zh).toContain("激奏舞台");
  expect(zh).toContain("激奏演出");

  const tw = JSON.stringify(zhTWChartGuide);
  expect(tw).not.toContain("擊奏");
  expect(tw).not.toContain("競技場");
  expect(tw).not.toContain("撃奏ライブ");
  expect(tw).toContain("激奏舞台");
  expect(tw).toContain("激奏演出");
});
