import { describe, expect, test } from "bun:test";
import { siteConfig } from "../src/config/site";
import { feedbackLinks, getFeedbackCall } from "../src/i18n/announcements/feedback-call";

describe("feedback call", () => {
  test("keeps the published Chinese wording and points the forms at the configured addresses", () => {
    const call = getFeedbackCall("zh-CN");
    expect(call.title).toBe("MoeNotes (bdon.moe) 开源化改进与新功能需求收集");
    expect(call.paragraphs[0]).toBe("各位玩家和开发者好！");
    expect(call.forms.map((form) => form.label)).toEqual([
      "Google Forms（中文版）",
      "Google Forms (English)",
      "腾讯文档（国内直连）",
    ]);

    const links = feedbackLinks(call);
    expect(links.forms.map((link) => link.href)).toEqual([
      siteConfig.feedbackForms.googleZh,
      siteConfig.feedbackForms.googleEn,
      siteConfig.feedbackForms.tencent,
    ]);
    expect(links.community.map((link) => link.href)).toEqual([
      siteConfig.community.discord.url,
      siteConfig.community.qq.url,
      siteConfig.repository,
    ]);
  });

  test("falls back to English outside the core locales", () => {
    expect(getFeedbackCall("fr-FR")).toBe(getFeedbackCall("en-US"));
    expect(getFeedbackCall("en-US").popup.title).toBe("Open-source improvements and feature requests");
  });
});
