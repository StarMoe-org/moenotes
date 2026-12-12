import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { AppLocale } from "../src/config/locales";
import { BOX_TUTORIAL_DOWNLOADS } from "../src/config/box-tutorial";
import { getBoxTutorial } from "../src/i18n/guides/box-tutorial";
import { BoxGuideServerPage } from "../src/server-pages/AccountServerPages";

test("the Android VM tutorial renders localized steps, screenshots and downloads", () => {
  const html = renderToStaticMarkup(<BoxGuideServerPage locale="zh-CN" />);
  expect(html).toContain("Android ");
  expect(html).toContain("虚拟机教程");
  expect(html).toContain("使用安卓虚拟机获取游戏存档");
  expect(html).toContain("解除子进程限制");
  expect(html).toContain("安全与风险提示");
  expect(html).toContain("/guide/starmoe-box/kfz.jpg");
  expect(html).toContain(BOX_TUTORIAL_DOWNLOADS.andvm);
  expect(html).toContain(BOX_TUTORIAL_DOWNLOADS.starMoeBox);
  expect(html).toContain(BOX_TUTORIAL_DOWNLOADS.viaPlay);
  expect(html).toContain(BOX_TUTORIAL_DOWNLOADS.via);
  expect(html).toContain("StarMoe Box 最新版（v0.1.5+）");
  expect(html).toContain("session not found");
  expect(html).toContain("当以后想要增量上传时，重复此步骤即可");
  expect(html).toContain("国际服：可使用邮箱登录");
  expect(html).toContain("日服：必须通过 Google Play 登录");
  expect(html).toContain("PixelOS");
  expect(html).not.toContain("我的卡池");
});

test("every core locale has its own tutorial", () => {
  const locales: AppLocale[] = ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"];
  const titles = locales.map(locale => getBoxTutorial(locale).title);
  expect(new Set(titles).size).toBe(locales.length);
  const step5 = getBoxTutorial("en-US").sections.find(section => section.id === "step-5");
  const first = step5?.items?.[0];
  expect(typeof first === "object" && first.image?.src === "/guide/starmoe-box/game.jpg").toBe(true);
});

test("every core locale keeps the same tutorial structure", () => {
  const locales: AppLocale[] = ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"];
  const shape = (locale: AppLocale) => getBoxTutorial(locale).sections.map((section) => ({
    id: section.id,
    items: section.items?.length ?? 0,
    images: (section.image ? 1 : 0) + (section.items ?? []).filter((item) => typeof item !== "string" && item.image).length,
    links: section.links?.map((link) => link.href) ?? [],
    defs: section.defs?.length ?? 0,
    lines: (section.items ?? []).reduce((n, item) => n + (typeof item === "string" ? 0 : (item.lines?.length ?? 0)), 0),
    notes: (section.note ? 1 : 0) + (section.items ?? []).filter((item) => typeof item !== "string" && item.note).length,
    after: section.after?.length ?? 0,
  }));
  const expected = shape("zh-CN");
  for (const locale of locales) expect(shape(locale)).toEqual(expected);
});

test("the ROM choice follows the server's login method", () => {
  const step2 = getBoxTutorial("zh-CN").sections.find(section => section.id === "step-2");
  const item = step2?.items?.[1];
  expect(typeof item === "object" ? item.text : undefined).toContain("邮箱登录");
  expect(typeof item === "object" ? item.lines?.[0] : undefined).toContain("GMS");
  expect(step2?.note).toBeUndefined();
});

test("screenshots sit where the original document puts them", () => {
  const sections = getBoxTutorial("zh-CN").sections;
  const step = (id: string) => sections.find(section => section.id === id);
  const step2First = step("step-2")?.items?.[0];
  const step2Last = step("step-2")?.items?.[2];
  const step5First = step("step-5")?.items?.[0];

  // step 2 and step 5 show the screenshot under their first step, not after the whole list
  expect(typeof step2First === "object" ? step2First.image?.src : undefined).toBe("/guide/starmoe-box/addrom.jpeg");
  expect(typeof step2Last === "object" ? step2Last.image?.src : undefined).toBe("/guide/starmoe-box/import-rom.png");
  expect(typeof step5First === "object" ? step5First.image?.src : undefined).toBe("/guide/starmoe-box/game.jpg");
  expect(typeof step5First === "object" ? step5First.note : undefined).toContain("闪退");
  expect(step("step-2")?.image).toBeUndefined();
  expect(step("step-5")?.image).toBeUndefined();

  // step 3 and step 4 keep the screenshot after the list, as in the original document
  expect(step("step-3")?.image?.src).toBe("/guide/starmoe-box/import-apps.jpeg");
  expect(step("step-4")?.image?.src).toBe("/guide/starmoe-box/magisk.jpg");
});
