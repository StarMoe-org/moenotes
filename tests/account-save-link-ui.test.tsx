import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import SaveAuthorizations from "../src/components/account/SaveAuthorizations";
import { t, messagesByLocale } from "../src/i18n";
import { getMessageByPath } from "../src/i18n/translate";

const locale = "en-US";
const link = { status: "pending", id: "temporary", clientID: "invited-app", ticket: "S".repeat(43), startedAt: 1_800_000_000_000 } as const;

describe("account consent", () => {
  test("a regular invitation keeps the application lookup and current authorizations", () => {
    const html = renderToStaticMarkup(<SaveAuthorizations locale={locale} />);
    expect(html).toContain(t(locale, "openPlatform.lookup"));
    expect(html).toContain(t(locale, "openPlatform.currentGrants"));
  });

  test("bot invitations never display the manual grant path, including on errors and after approval", () => {
    for (const state of [link, { status: "expired" }, { status: "invalid" }, { status: "approved" }] as const) {
      const html = renderToStaticMarkup(<SaveAuthorizations locale={locale} link={state} />);
      expect(html).not.toContain(t(locale, "openPlatform.lookup"));
      expect(html).not.toContain(t(locale, "openPlatform.authorize"));
      expect(html).not.toContain(link.ticket);
      expect(html).toContain(t(locale, "openPlatform.currentGrants"));
      expect(html).toContain(t(locale, `openPlatform.saveLink.${state.status === "pending" ? "warning" : state.status}`));
      if (state.status === "pending") {
        expect(html).toContain("<form");
        expect(html).toContain('type="submit"');
      } else {
        expect(html).toContain(state.status === "approved" ? 'role="status"' : 'role="alert"');
      }
    }
  });

  test("all five core locales explain DM safety, explicit consent and how to check the result", () => {
    for (const lang of ["en-US", "zh-CN", "zh-TW", "ja-JP", "ko-KR"] as const) {
      for (const key of ["title", "signIn", "warning", "choose", "code", "confirm", "approved", "authorized", "denied", "expired", "saveUnavailable", "invalid", "request"]) {
        expect(getMessageByPath(messagesByLocale[lang], `openPlatform.saveLink.${key}`)).toBeTruthy();
      }
    }
    expect(t(locale, "openPlatform.saveLink.approved")).toMatch(/check.*bot/i);
    expect(t(locale, "openPlatform.saveLink.approved")).not.toMatch(/imported|successfully linked/i);
  });
});
