import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import SiteNoticeDialog from "../src/components/shell/SiteNoticeDialog";
import {
  getJointStatementNotice,
  isJointStatementNoticeActive,
  jointStatementNoticeLocale,
} from "../src/i18n/announcements/joint-statement";

describe("joint statement site notice", () => {
  test("stays active through 2026-12-15 23:59 UTC+8 and expires at midnight", () => {
    expect(isJointStatementNoticeActive(Date.parse("2026-12-13T22:00:00+08:00"))).toBe(true);
    expect(isJointStatementNoticeActive(Date.parse("2026-12-15T23:59:00+08:00"))).toBe(true);
    expect(isJointStatementNoticeActive(Date.parse("2026-12-15T23:59:59+08:00"))).toBe(true);
    expect(isJointStatementNoticeActive(Date.parse("2026-12-16T00:00:00+08:00"))).toBe(false);
    expect(isJointStatementNoticeActive(Date.parse("2026-12-16T00:00:01+08:00"))).toBe(false);
  });

  test("resolves localized copy for core locales and falls back to en-US for others", () => {
    expect(getJointStatementNotice("zh-CN")).toEqual({
      title: "東雪（Exmeaning）与 Haneoka 团队的联合声明与致歉",
      viewDetails: "查看详情",
      close: "关闭",
    });
    expect(getJointStatementNotice("zh-TW").viewDetails).toBe("查看詳情");
    expect(getJointStatementNotice("en-US").viewDetails).toBe("View details");
    expect(getJointStatementNotice("ja-JP").viewDetails).toBe("詳細を見る");
    expect(getJointStatementNotice("ko-KR").viewDetails).toBe("자세히 보기");
    expect(jointStatementNoticeLocale("fr-FR")).toBe("en-US");
    expect(getJointStatementNotice("fr-FR")).toEqual(getJointStatementNotice("en-US"));
  });

  test("renders nothing on the server so cached HTML never freezes an open dialog", () => {
    expect(renderToString(<SiteNoticeDialog locale="zh-CN" pathname="/" />)).toBe("");
    expect(renderToString(<SiteNoticeDialog locale="en-US" pathname="/blog" />)).toBe("");
  });
});
