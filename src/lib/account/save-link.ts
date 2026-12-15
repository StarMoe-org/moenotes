import { accountApi, GAME_SAVE_SERVERS, type GameSaveServer } from "@/config/account";
import { storageKeys } from "@/config/storage";
import { stripLocaleFromPathname } from "@/i18n/routing";
import { getRoutePathById } from "@/lib/route/registry";
import { safeGetSessionStorage, safeRemoveSessionStorage, safeSetSessionStorage } from "@/lib/storage/safe-storage";

export const SAVE_LINK_TTL_MS = 5 * 60 * 1000;
export const SAVE_LINK_CODE_PATTERN = /^[0-9]{6}$/;
export const SAVE_LINK_MAX_ACCOUNTS = 5;
export const SAVE_LINK_CLIENT_PATTERN = /^(?!\.{1,2}$)[a-zA-Z0-9._~-]+$/;
export const SAVE_LINK_TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

interface PendingSaveLink {
  status: "pending";
  id: string;
  clientID: string;
  ticket: string;
  startedAt: number;
}

export type SaveLinkState = PendingSaveLink | { status: "invalid" | "expired" } | { status: "approved"; id?: string } | null;

/** A marker only identifies an invitation in the current tab. Neither a bare visit nor ?invite can resume one. */
export function resolveSaveLink(url: URL, stored: string | null, now = Date.now()): SaveLinkState {
  const ids = url.searchParams.getAll("saveLink");
  if (new URLSearchParams(url.hash.slice(1)).has("bind") || url.searchParams.has("bind")) return { status: "invalid" };
  if (!ids.length) return null;
  const id = ids[0]!;
  if (url.searchParams.has("invite") || ids.length !== 1 || !/^[0-9a-f-]{36}$/i.test(id)) return { status: "invalid" };
  try {
    const item = JSON.parse(stored ?? "null");
    // A confirmed pairing keeps only its opaque tab marker so a refresh keeps
    // showing the confirmation instead of reporting a false expiry.
    if (item?.id === id && item.approved === true) return { status: "approved", id };
    if (item?.id === id && typeof item.clientID === "string" && SAVE_LINK_CLIENT_PATTERN.test(item.clientID) &&
        typeof item.ticket === "string" && SAVE_LINK_TICKET_PATTERN.test(item.ticket) &&
        Number.isSafeInteger(item.startedAt) && item.startedAt > 0 && now >= item.startedAt && now - item.startedAt < SAVE_LINK_TTL_MS) {
      return { status: "pending", id, clientID: item.clientID, ticket: item.ticket, startedAt: item.startedAt };
    }
  } catch { /* Malformed or unavailable tab state cannot authorize a grant. */ }
  return { status: "expired" };
}

/** Replace the ticket with a non-secret approved marker after the server confirmed the pairing. */
export function markSaveLinkApproved(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  safeSetSessionStorage(storageKeys.saveLink, JSON.stringify({ id, approved: true }));
}

/** A late response or timer from a previous invitation must leave its replacement alone. */
export function clearSaveLink(id: string) {
  const raw = safeGetSessionStorage(storageKeys.saveLink);
  try {
    if (JSON.parse(raw ?? "null")?.id !== id) return;
  } catch { /* Drop a damaged record. */ }
  safeRemoveSessionStorage(storageKeys.saveLink);
}

export function currentSaveLink(): SaveLinkState {
  const url = new URL(window.location.href);
  const state = resolveSaveLink(url, safeGetSessionStorage(storageKeys.saveLink));
  if (!state || state.status === "invalid") safeRemoveSessionStorage(storageKeys.saveLink);
  if (state?.status === "expired") clearSaveLink(url.searchParams.get("saveLink")!);
  return state;
}

/** Both account sign-in links pass only the localized path and an opaque marker to Passport. */
export function saveLinkReturnPath(url: URL, stored = safeGetSessionStorage(storageKeys.saveLink), now = Date.now()): string {
  const path = url.pathname.replace(/^\/+/, "/");
  const state = resolveSaveLink(url, stored, now);
  if (state?.status === "pending") return `${path}?saveLink=${state.id}`;
  if (state?.status === "approved") return state.id ? `${path}?saveLink=${state.id}` : `${path}?saveLink=invalid`;
  if (state) return `${path}?saveLink=invalid`;
  return `${path}${url.search}`;
}

function safeReturnPath(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//") && !value.includes("\\");
}

/** Restrict Passport callbacks to same-origin paths and forward only the marker, never a ticket fragment. */
export function preserveSaveLinkLoginReturn(
  returnTo: string,
  currentHref = typeof window === "undefined" ? "" : window.location.href,
  stored = safeGetSessionStorage(storageKeys.saveLink),
  now = Date.now(),
): string {
  const accountPath = getRoutePathById("account");
  if (!currentHref) return safeReturnPath(returnTo) ? returnTo : accountPath;
  let current: URL;
  try { current = new URL(currentHref); } catch { return accountPath; }
  // The sidebar receives a canonical path without locale or query. Only the active account page
  // can supply a marker, so a previous invitation can never affect login from another page.
  if (stripLocaleFromPathname(current.pathname) !== accountPath) return safeReturnPath(returnTo) ? returnTo : accountPath;
  return saveLinkReturnPath(current, stored, now);
}

export interface SaveLinkAccount {
  saveServer: GameSaveServer;
  accountID: string;
}

type Save = { server: string; accountId: string };

export function saveLinkSaveKey(save: Save): string {
  return `${save.server}/${save.accountId}`;
}

export function parseSaveLinkSaveKey(value: string, saves: readonly Save[]): SaveLinkAccount | null {
  const match = /^(jp|intl)\/([1-9][0-9]{0,18})$/.exec(value);
  if (!match || !saves.some((save) => save.server === match[1] && save.accountId === match[2])) return null;
  return { saveServer: match[1] as GameSaveServer, accountID: match[2]! };
}

export function toggleSaveLinkSelection(values: string[], value: string, checked: boolean): string[] {
  if (!checked) return values.filter((item) => item !== value);
  if (values.includes(value) || values.length >= SAVE_LINK_MAX_ACCOUNTS) return values;
  return [...values, value];
}

export class SaveLinkApprovalError extends Error {
  constructor(readonly code: "invalid" | "denied" | "expired" | "signedOut" | "saveUnavailable" | "request") {
    super(`save link approval failed: ${code}`);
  }
}

async function approvalErrorName(response: Response): Promise<string | null> {
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : null;
}

interface SaveLinkApprovalRequest {
  clientID: string;
  ticket: string;
  code: string;
  accounts: SaveLinkAccount[];
}

/** One explicit decision, one session-authenticated JSON POST. Never follow a redirect with the private body. */
export async function approveSaveLink(value: SaveLinkApprovalRequest, fetcher: typeof fetch = fetch): Promise<{ approved: true }> {
  const { clientID, ticket, code, accounts } = value;
  if (typeof clientID !== "string" || !SAVE_LINK_CLIENT_PATTERN.test(clientID) ||
      typeof ticket !== "string" || !SAVE_LINK_TICKET_PATTERN.test(ticket) ||
      typeof code !== "string" || !SAVE_LINK_CODE_PATTERN.test(code) ||
      !Array.isArray(accounts) || !accounts.length || accounts.length > SAVE_LINK_MAX_ACCOUNTS ||
      accounts.some((a) => !a || !GAME_SAVE_SERVERS.includes(a.saveServer) || typeof a.accountID !== "string" || !/^[1-9][0-9]{0,18}$/.test(a.accountID)) ||
      new Set(accounts.map((a) => `${a.saveServer}/${a.accountID}`)).size !== accounts.length) {
    throw new SaveLinkApprovalError("invalid");
  }
  let response: Response;
  try {
    response = await fetcher(accountApi.saveLinkApprove, {
      method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "origin",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ clientID, ticket, code, accounts: accounts.map(({ saveServer, accountID }) => ({ saveServer, accountID })) }),
    });
  } catch {
    throw new SaveLinkApprovalError("request");
  }
  if (response.status === 400) throw new SaveLinkApprovalError("invalid");
  if (response.status === 401) throw new SaveLinkApprovalError("signedOut");
  if (response.status === 403) throw new SaveLinkApprovalError((await approvalErrorName(response)) === "wrong_code" ? "denied" : "request");
  if (response.status === 404) throw new SaveLinkApprovalError((await approvalErrorName(response)) === "save_not_found" ? "saveUnavailable" : "request");
  if (response.status === 410) throw new SaveLinkApprovalError("expired");
  if (response.status !== 200 || (await response.json().catch(() => null))?.approved !== true) throw new SaveLinkApprovalError("request");
  return { approved: true };
}
