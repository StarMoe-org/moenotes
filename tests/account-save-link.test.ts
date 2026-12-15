import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { accountLoginUrl } from "../src/config/account";
import { storageKeys } from "../src/config/storage";
import { buildAccountBootstrapScript } from "../src/lib/account/bootstrap";
import { resolveSaveLink, saveLinkReturnPath, preserveSaveLinkLoginReturn } from "../src/lib/account/save-link";

const ticket = "_-" + "A".repeat(41);
const invite = `/en/account?invite=example-app#bind=${ticket}`;
const start = 1_800_000_000_000;

function tab() {
  const items = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
  };
  function visit(path: string, account = true) {
    const location = new URL(path, "https://site.invalid");
    const history = {
      state: { keep: true },
      replaceState(state: any, _title: string, next: string) {
        this.state = state;
        location.href = new URL(next, location).href;
      },
    };
    const browser = { location, history, sessionStorage, crypto };
    runInNewContext(buildAccountBootstrapScript(account), {
      window: browser, ...browser, URLSearchParams, URL, Date: { now: () => start },
    });
    expect(history.state).toEqual({ keep: true });
    return location;
  }
  return { visit, items, sessionStorage };
}

describe("the login handoff is bound to one tab and one invitation", () => {
  test("accepts the matching return for less than five minutes without extending its lifetime", () => {
    const { visit, items } = tab();
    const url = visit(invite);
    const raw = items.get(storageKeys.saveLink)!;
    expect(saveLinkReturnPath(url, raw, start)).toBe(url.pathname + url.search);
    expect(resolveSaveLink(url, raw, start + 299_999)).toMatchObject({ status: "pending", clientID: "example-app", ticket, startedAt: start });
    expect(resolveSaveLink(url, raw, start + 300_000)).toEqual({ status: "expired" });
    expect(resolveSaveLink(url, raw, start - 1)).toEqual({ status: "expired" });
    const tampered = JSON.stringify({ ...JSON.parse(raw), status: "approved" });
    expect(resolveSaveLink(url, tampered, start)).toMatchObject({ status: "pending" });
    for (const invalid of [null, "not-json", "null", "[]", raw.replace(ticket, "invalid"), raw.replace("example-app", ""), raw.replace("example-app", "..")]) {
      expect(resolveSaveLink(url, invalid, start)).toEqual({ status: "expired" });
    }
  });

  test("a different, conflicting, or missing marker cannot restore a ticket", () => {
    const { visit, items } = tab();
    const old = visit(invite);
    const next = visit(invite);
    const raw = items.get(storageKeys.saveLink)!;
    expect(old.search).not.toBe(next.search);
    expect(resolveSaveLink(old, raw, start)).toEqual({ status: "expired" });
    expect(resolveSaveLink(next, raw, start)).toMatchObject({ status: "pending" });
    for (const extra of ["&invite=another", "&saveLink=extra", "#bind=bad"]) {
      const conflict = new URL(next.href + extra);
      expect(resolveSaveLink(conflict, raw, start)).toEqual({ status: "invalid" });
      expect(saveLinkReturnPath(conflict, raw, start)).toBe("/en/account?saveLink=invalid");
    }
    for (const path of ["/account", "/account?invite=example-app"]) {
      const ordinary = visit(path);
      expect(resolveSaveLink(ordinary, raw, start)).toBeNull();
      expect(saveLinkReturnPath(ordinary, raw, start)).toBe(path);
      expect(items.size).toBe(0);
    }
    const matching = new URL(next.pathname + next.search, next.origin);
    expect(saveLinkReturnPath(matching, raw, start)).toBe(matching.pathname + matching.search);
  });

  test("an approved marker survives a refresh without keeping the ticket", () => {
    const { visit } = tab();
    const url = visit(invite);
    const id = url.searchParams.get("saveLink")!;
    const marker = JSON.stringify({ id, approved: true });
    expect(marker).not.toContain(ticket);
    expect(resolveSaveLink(url, marker, start + 600_000)).toEqual({ status: "approved", id });
    expect(saveLinkReturnPath(url, marker, start)).toBe(url.pathname + url.search);
    const another = new URL(url.pathname + "?saveLink=00000000-0000-4000-8000-000000000000", url.origin);
    expect(resolveSaveLink(another, marker, start)).toEqual({ status: "expired" });
  });

  test("a missed bootstrap cannot forward a private fragment, bind query or ticket to Passport", () => {
    for (const path of [invite, invite.replace("#bind=", "&bind="), "/en/account?saveLink=invalid"]) {
      const url = new URL(path, "https://site.invalid");
      expect(resolveSaveLink(url, null, start)).toEqual({ status: "invalid" });
      expect(saveLinkReturnPath(url)).toBe("/en/account?saveLink=invalid");
    }
  });
});

describe("safe localized login round trips", () => {
  test("keeps a matching bot marker through login without putting the ticket in the return URL", () => {
    const { visit, items } = tab();
    const source = visit(invite);
    const raw = items.get(storageKeys.saveLink)!;
    const returnTo = source.pathname + source.search;
    const kept = preserveSaveLinkLoginReturn(returnTo, source.href, raw, start);
    expect(kept).toBe(returnTo);
    expect(kept).not.toContain(ticket);
    expect(preserveSaveLinkLoginReturn("/account", source.href, raw, start)).toBe(returnTo);
  });

  test("ordinary invites remain unchanged and an unsafe redirect or bare fragment cannot forward secrets", () => {
    const ordinary = new URL("/account?invite=example-app", "https://site.invalid");
    expect(preserveSaveLinkLoginReturn(ordinary.pathname + ordinary.search, ordinary.href, null, start)).toBe("/account?invite=example-app");
    expect(preserveSaveLinkLoginReturn("//attacker.invalid/capture", ordinary.href, null, start)).toBe("/account?invite=example-app");
    expect(preserveSaveLinkLoginReturn("//attacker.invalid/capture", "https://site.invalid/music", null, start)).toBe("/account");
    const privateFragment = new URL(invite, "https://site.invalid");
    expect(preserveSaveLinkLoginReturn(privateFragment.pathname + privateFragment.search + privateFragment.hash, privateFragment.href, null, start)).toBe("/en/account?saveLink=invalid");
  });
});

describe("save link capture before analytics and account loading", () => {
  test("replaces the fragment immediately, with only an opaque tab marker on the localized login round trip", () => {
    const { visit, items } = tab();
    const landing = visit(invite);
    expect(landing.hash).toBe("");
    expect(landing.search).toMatch(/^\?saveLink=[a-zA-Z0-9_-]+$/);
    const login = accountLoginUrl("en-US", landing.pathname + landing.search);
    expect(login).not.toContain(ticket);
    expect(login).not.toContain("bind");
    const back = new URL(login, landing).searchParams.get("return")!;
    expect(back).toBe(landing.pathname + landing.search);
    expect(visit(back).pathname).toBe("/en/account");
    expect(items.size).toBe(1);
    expect(JSON.parse(items.get(storageKeys.saveLink)!)).toEqual({
      clientID: "example-app", ticket, startedAt: start, id: landing.searchParams.get("saveLink"),
    });
  });

  test("invalid or ambiguous input is scrubbed and cannot become a regular grant", () => {
    const { visit, items } = tab();
    for (const path of [
      `/account#bind=${ticket}`, `/account?invite=a&invite=b#bind=${ticket}`, `/account?invite=..#bind=${ticket}`,
      "/account?invite=a#bind=", "/account?invite=a#bind", invite.slice(0, -1), invite + "x", invite + "&bind=bad",
      invite.slice(0, -1) + "+", invite.replace("#bind", "&bind"), invite.replace("#bind", "#other=1&bind"),
    ]) {
      visit(invite);
      const url = visit(path);
      expect(url.hash).toBe("");
      expect(url.search).toBe("?saveLink=invalid");
      expect(items.size).toBe(0);
    }
  });

  test("storage unavailable still removes the fragment and prevents a regular invitation", () => {
    const { visit, sessionStorage } = tab();
    sessionStorage.setItem = () => { throw new Error("blocked"); };
    const url = visit(invite);
    expect(url.hash).toBe("");
    expect(url.search).toBe("?saveLink=invalid");
  });

  test("unrelated pages and ordinary invite bookmarks keep their URL", () => {
    const { visit } = tab();
    expect(visit(invite, false).hash).toBe(`#bind=${ticket}`);
    const ordinary = visit("/account?invite=example-app#overview");
    expect(ordinary.search + ordinary.hash).toBe("?invite=example-app#overview");
  });

  test("repeated leading slashes stay on the same origin after scrubbing the fragment", () => {
    const { visit, items } = tab();
    const url = visit(`https://site.invalid//en/account?invite=example-app#bind=${ticket}`);
    expect(url.origin).toBe("https://site.invalid");
    expect(url.pathname).toBe("//en/account");
    expect(url.hash).toBe("");
    expect(url.search).toMatch(/^\?saveLink=[a-zA-Z0-9_-]+$/);
    expect(items.size).toBe(1);
  });
});
