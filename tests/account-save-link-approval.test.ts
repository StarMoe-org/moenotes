import { describe, expect, test } from "bun:test";
import { approveSaveLink, SaveLinkApprovalError, toggleSaveLinkSelection, parseSaveLinkSaveKey, type SaveLinkAccount } from "../src/lib/account/save-link";
import { accountApi } from "../src/config/account";

const TICKET = "A".repeat(43);
const save: SaveLinkAccount = { saveServer: "jp", accountID: "10000000001" };
const intl: SaveLinkAccount = { saveServer: "intl", accountID: "20000000001" };
const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("selecting saves preserves distinctness and never exceeds five", () => {
  const five = Array.from({ length: 5 }, (_, index) => `intl/${index + 1}`);
  expect(toggleSaveLinkSelection([], five[0]!, true)).toEqual([five[0]]);
  expect(toggleSaveLinkSelection([five[0]!], five[0]!, true)).toEqual([five[0]]);
  expect(toggleSaveLinkSelection(five, five[0]!, false)).toEqual(five.slice(1));
  expect(toggleSaveLinkSelection(five, "jp/6", true)).toEqual(five);
});

test("approval sends one same-origin session POST with the exact fixed contract and preserves zero-padded codes", async () => {
  const calls: Array<[string, RequestInit]> = [];
  const fetcher: typeof fetch = (async (path, init) => {
    calls.push([String(path), init ?? {}]);
    return response(200, { approved: true });
  }) as typeof fetch;

  await expect(approveSaveLink({ clientID: "app-id", ticket: TICKET, code: "012345", accounts: [save, intl] }, fetcher)).resolves.toEqual({ approved: true });
  expect(calls).toHaveLength(1);
  expect(calls[0]![0]).toBe("/api/me/save-links/approve");
  expect(calls[0]![0]).toBe(accountApi.saveLinkApprove);
  expect(calls[0]![1]).toMatchObject({ method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error" });
  expect(JSON.parse(String(calls[0]![1].body))).toEqual({ clientID: "app-id", ticket: TICKET, code: "012345", accounts: [save, intl] });
  expect(new Headers(calls[0]![1].headers).get("content-type")).toBe("application/json");
  expect(calls[0]![1].mode).toBe("same-origin");
  expect(calls[0]![1].referrerPolicy).toBe("origin");
});

test("selection must still belong to the signed-in user's save list", () => {
  const saves = [{ server: "jp", accountId: "7" }, { server: "intl", accountId: "7" }];
  expect(parseSaveLinkSaveKey("jp/7", saves)).toEqual({ saveServer: "jp", accountID: "7" });
  expect(parseSaveLinkSaveKey("intl/7", saves)).toEqual({ saveServer: "intl", accountID: "7" });
  for (const key of ["jp/8", "tw/7", "jp/7/9", "intl/", "jp/07"]) expect(parseSaveLinkSaveKey(key, saves)).toBeNull();
});

test("a different successful status, an unconfirmed body or a network error never count as approval", async () => {
  for (const result of [response(201, { approved: true }), response(200, { approved: false }), response(200, {}), new Response("oops"), null]) {
    const fetcher = (async () => { if (!result) throw new Error("offline"); return result; }) as typeof fetch;
    await expect(approveSaveLink({ clientID: "app-id", ticket: TICKET, code: "000000", accounts: [save] }, fetcher)).rejects.toMatchObject({ code: "request" });
  }
});

test("invalid ticket, code, empty or duplicate selection is rejected before making a request", async () => {
  let requests = 0;
  const fetcher = (async () => { requests++; return response(200, { approved: true }); }) as typeof fetch;
  for (const payload of [
    { clientID: "app", ticket: "short", code: "123456", accounts: [save] },
    { clientID: "app", ticket: TICKET, code: "12345", accounts: [save] },
    { clientID: "app", ticket: TICKET, code: "12345a", accounts: [save] },
    { clientID: "app", ticket: TICKET, code: "123456", accounts: [] },
    { clientID: "app", ticket: TICKET, code: "123456", accounts: [save, save] },
    { clientID: "app", ticket: TICKET, code: "123456", accounts: Array.from({ length: 6 }, (_, i) => ({ saveServer: "jp", accountID: String(i + 1) })) },
    { clientID: "app", ticket: TICKET, code: "123456", accounts: [{ saveServer: "tw", accountID: "1" }] },
  ]) {
    await expect(approveSaveLink(payload, fetcher)).rejects.toMatchObject({ code: "invalid" });
  }
  expect(requests).toBe(0);
});

test("server wrong-code and expired responses are surfaced without retrying or falling back to a grant", async () => {
  for (const [status, body, code] of [
    [400, { error: "ignored" }, "invalid"],
    [403, { error: "wrong_code" }, "denied"],
    [403, { error: "forbidden" }, "request"],
    [404, { error: "save_not_found" }, "saveUnavailable"],
    [404, { error: "not_found" }, "request"],
    [410, { error: "save_link_unavailable" }, "expired"],
    [500, { error: "ignored" }, "request"],
  ] as const) {
    let requests = 0;
    const fetcher = (async () => { requests++; return response(status, body); }) as typeof fetch;
    await expect(approveSaveLink({ clientID: "app-id", ticket: TICKET, code: "012345", accounts: [save] }, fetcher)).rejects.toBeInstanceOf(SaveLinkApprovalError);
    try {
      await approveSaveLink({ clientID: "app-id", ticket: TICKET, code: "012345", accounts: [save] }, fetcher);
    } catch (error) {
      expect(error).toMatchObject({ code });
    }
    expect(requests).toBe(2);
  }
  const plainForbidden = (async () => new Response("Forbidden", { status: 403 })) as typeof fetch;
  await expect(approveSaveLink({ clientID: "app-id", ticket: TICKET, code: "012345", accounts: [save] }, plainForbidden)).rejects.toMatchObject({ code: "request" });
});
