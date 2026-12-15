"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/shared/Modal";
import { accountApi } from "@/config/account";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { openPlatformRequest as api, publicAppPath } from "@/lib/account/open-platform";
import {
  approveSaveLink,
  clearSaveLink,
  currentSaveLink,
  markSaveLinkApproved,
  parseSaveLinkSaveKey,
  SaveLinkApprovalError,
  saveLinkSaveKey,
  SAVE_LINK_TTL_MS,
  toggleSaveLinkSelection,
  type SaveLinkState,
} from "@/lib/account/save-link";
import { createOperationGate, toggleSelection } from "@/lib/account/ui-state.mjs";
import { accountButton, accountInput, accountPrimary, accountSection } from "./ui-styles";

type Save = { server: string; accountId: string; uploadedAt?: number };
type PublicApp = { clientID: string; name: string };
type Grant = { applicationName?: string; clientID: string; saveServer: string; accountID: string; createdAt: number };

export default function SaveAuthorizations({ locale, link }: { locale: AppLocale; link?: SaveLinkState }) {
  const gate = useRef(createOperationGate());
  const [saves, setSaves] = useState<Save[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [clientID, setClientID] = useState("");
  const [found, setFound] = useState<PublicApp | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [savesFailed, setSavesFailed] = useState(false);
  const [grantsFailed, setGrantsFailed] = useState(false);
  const [confirmGrant, setConfirmGrant] = useState<Grant | null>(null);
  const [linkState, setLinkState] = useState<SaveLinkState | undefined>(link);
  const [linkCode, setLinkCode] = useState("");
  const [linkFeedback, setLinkFeedback] = useState<{ key: string; failed: boolean } | null>(null);
  const partialFailure = savesFailed || grantsFailed;

  async function load() {
    const [s, g] = await Promise.allSettled([
      api<{ saves: Save[] }>(accountApi.saves),
      api<{ authorizations: Grant[] }>(accountApi.saveAuthorizations),
    ]);
    setSavesFailed(s.status === "rejected");
    setGrantsFailed(g.status === "rejected");
    if (s.status === "fulfilled") {
      const loadedSaves = s.value.saves || [];
      setSaves(loadedSaves);
      setSelected((current) => current.filter((id) => loadedSaves.some((save) => `${save.server}/${save.accountId}` === id)));
    }
    if (g.status === "fulfilled") {
      const authorizations = g.value.authorizations || [];
      const names = new Map<string, string>();
      const missing = new Set(authorizations.filter((grant) => !grant.applicationName).map((grant) => grant.clientID));
      await Promise.all([...missing].map(async (id) => {
        try {
          const result = await api<{ application: PublicApp }>(publicAppPath(id));
          names.set(id, result.application.name);
        } catch {
          names.set(id, t(locale, "openPlatform.unavailable"));
        }
      }));
      setGrants(authorizations.map((grant) => ({
        ...grant,
        applicationName: grant.applicationName || names.get(grant.clientID) || t(locale, "openPlatform.unavailable"),
      })));
    }
    setLoaded(true);
  }

  async function run(call: () => Promise<void>) {
    if (!gate.current.enter()) return;
    setBusy(true);
    setFailed(false);
    try {
      await call();
    } catch {
      setFailed(true);
    } finally {
      gate.current.leave();
      setBusy(false);
    }
  }

  useEffect(() => {
    if (link !== undefined) {
      void run(load);
      return;
    }
    const resolved = currentSaveLink();
    setLinkState(resolved);
    if (resolved?.status === "pending") {
      void run(async () => {
        const results = await Promise.allSettled([load(), lookup(resolved.clientID, false)]);
        if (results.some((result) => result.status === "rejected")) throw new Error("load");
      });
      return;
    }
    if (resolved) {
      void run(load);
      return;
    }
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (invite) setClientID(invite);
    void run(async () => {
      const results = await Promise.allSettled([load(), ...(invite ? [lookup(invite)] : [])]);
      if (results.some((result) => result.status === "rejected")) throw new Error("load");
    });
  }, []);

  useEffect(() => {
    if (linkState?.status !== "pending") return;
    const remaining = linkState.startedAt + SAVE_LINK_TTL_MS - Date.now();
    if (remaining <= 0) {
      clearSaveLink(linkState.id);
      setLinkState({ status: "expired" });
      return;
    }
    const timer = window.setTimeout(() => {
      clearSaveLink(linkState.id);
      setLinkState({ status: "expired" });
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [linkState]);

  async function lookup(id = clientID, resetSelection = true) {
    const value = id.trim();
    if (!value) return;
    setFound(null);
    if (resetSelection) setSelected([]);
    const result = await api<{ application: PublicApp }>(publicAppPath(value));
    setFound(result.application);
  }

  async function loadPage() {
    if (linkState?.status === "pending") {
      const results = await Promise.allSettled([load(), lookup(linkState.clientID, false)]);
      if (results.some((result) => result.status === "rejected")) throw new Error("load");
      return;
    }
    await load();
  }

  async function authorize() {
    if (!found || !selected.length) return;
    try {
      for (const id of selected) {
        const [saveServer, accountID] = id.split("/");
        await api(accountApi.saveAuthorizations, "POST", { clientID: found.clientID, saveServer, accountID });
        setSelected((current) => current.filter((value) => value !== id));
      }
    } finally {
      await load();
    }
  }

  async function approveLink() {
    if (!linkState || linkState.status !== "pending" || !/^[0-9]{6}$/.test(linkCode)) return;
    const accounts = selected.map((key) => parseSaveLinkSaveKey(key, saves)).filter((value): value is NonNullable<typeof value> => Boolean(value));
    if (!accounts.length || accounts.length !== selected.length) {
      setLinkFeedback({ key: "request", failed: true });
      return;
    }
    setLinkFeedback(null);
    try {
      await approveSaveLink({ clientID: linkState.clientID, ticket: linkState.ticket, code: linkCode, accounts });
      markSaveLinkApproved(linkState.id);
      setSelected([]);
      setLinkCode("");
      setLinkState({ status: "approved", id: linkState.id });
      try { await load(); } catch { /* approval already succeeded; grants can refresh later */ }
    } catch (error) {
      const code = error instanceof SaveLinkApprovalError ? error.code : "request";
      if (code === "expired") {
        clearSaveLink(linkState.id);
        setLinkState({ status: "expired" });
      } else if (code === "invalid") {
        setLinkFeedback({ key: "invalid", failed: true });
      } else if (code === "signedOut") {
        setLinkFeedback({ key: "signIn", failed: true });
      } else if (code === "denied") {
        setLinkFeedback({ key: "denied", failed: true });
      } else if (code === "saveUnavailable") {
        setLinkFeedback({ key: "saveUnavailable", failed: true });
        try { await load(); } catch { /* keep the pending pairing usable */ }
      } else {
        setLinkFeedback({ key: "request", failed: true });
      }
    }
  }

  async function revoke(grant: Grant) {
    await api(`${accountApi.saveAuthorizations}/${encodeURIComponent(grant.clientID)}/${encodeURIComponent(grant.saveServer)}/${encodeURIComponent(grant.accountID)}`, "DELETE");
    await load();
  }

  const pairing = linkState != null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const authorizedKeys = new Set(
    grants.filter((grant) => found && grant.clientID === found.clientID).map((grant) => `${grant.saveServer}/${grant.accountID}`),
  );
  return (
    <section className={accountSection} aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-subtitle">{t(locale, "openPlatform.grants")}</h2>
        <button type="button" className={accountButton} disabled={busy} onClick={() => void run(loadPage)}>{t(locale, "openPlatform.refresh")}</button>
      </div>
      <p className="text-caption text-muted">{t(locale, "openPlatform.grantsHint")}</p>
      {partialFailure && (
        <p role="alert" className="mt-2 text-caption text-error">
          {t(locale, "openPlatform.partialLoadError")}
          <button type="button" className={accountButton} disabled={busy} onClick={() => void run(loadPage)}>{t(locale, "openPlatform.retry")}</button>
        </p>
      )}
      {pairing && linkState.status === "pending" && (
        <div className="mt-4 space-y-3 border-t border-divider pt-4">
          <p className="text-label">{t(locale, "openPlatform.saveLink.title")}</p>
          <p role="alert" className="text-caption text-error">{t(locale, "openPlatform.saveLink.warning")}</p>
          {found && (
            <p className="text-caption text-muted">
              {t(locale, "openPlatform.applicationFound")}: <strong>{found.name}</strong>
            </p>
          )}
          <fieldset className="min-w-0">
            <legend className="text-label">{t(locale, "openPlatform.saveLink.choose")}</legend>
            {!saves.length ? (
              !savesFailed && <p className="py-2 text-caption text-muted">{t(locale, "openPlatform.emptyArchives")}</p>
            ) : (
              <div className="mt-2 divide-y divide-divider border-y border-divider">
                {saves.map((save) => {
                  const key = saveLinkSaveKey(save);
                  return (
                    <label key={key} className="flex min-h-12 cursor-pointer items-center gap-2 py-2 hover:bg-hover has-checked:bg-subtle">
                      <input
                        className="checkbox"
                        type="checkbox"
                        disabled={busy}
                        checked={selected.includes(key)}
                        onChange={(event) => setSelected((current) => toggleSaveLinkSelection(current, key, event.target.checked))}
                      />
                      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm">{save.accountId}</span>
                          {typeof save.uploadedAt === "number" && Number.isFinite(save.uploadedAt) && (
                            <span className="text-caption text-muted">{date.format(new Date(save.uploadedAt))}</span>
                          )}
                          {authorizedKeys.has(key) && (
                            <span className="text-caption text-muted">{t(locale, "openPlatform.saveLink.authorized")}</span>
                          )}
                        </span>
                        <span className="text-caption text-muted">{t(locale, "openPlatform.saveServer")}: {save.server}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void run(approveLink); }}>
            <label className="block max-w-sm">
              <span className="block text-caption text-muted">{t(locale, "openPlatform.saveLink.code")}</span>
              <input
                className={accountInput}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                disabled={busy}
                value={linkCode}
                onChange={(event) => {
                  setLinkCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6));
                  if (linkFeedback) setLinkFeedback(null);
                }}
              />
            </label>
            <button type="submit" className={accountPrimary} disabled={busy || !found || !selected.length || !/^[0-9]{6}$/.test(linkCode)}>
              {t(locale, "openPlatform.saveLink.confirm")}{selected.length ? ` (${selected.length})` : ""}
            </button>
          </form>
          {linkFeedback && <p role="alert" className="text-caption text-error">{t(locale, `openPlatform.saveLink.${linkFeedback.key}`)}</p>}
          {failed && !linkFeedback && <p role="alert" className="text-caption text-error">{t(locale, "openPlatform.error")}</p>}
        </div>
      )}
      {pairing && linkState.status !== "pending" && (
        <div className="mt-4 border-t border-divider pt-4">
          <p role={linkState.status === "approved" ? "status" : "alert"} className={`text-caption ${linkState.status === "approved" ? "text-muted" : "text-error"}`}>
            {t(locale, `openPlatform.saveLink.${linkState.status}`)}
          </p>
        </div>
      )}
      {!pairing && (
        <>
          <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void run(lookup); }}>
            <label className="min-w-0 flex-[1_1_16rem]">
              <span className="block text-caption text-muted">{t(locale, "openPlatform.clientId")}</span>
              <input
                disabled={busy}
                className={accountInput}
                required
                value={clientID}
                onChange={(event) => { setClientID(event.target.value); setFound(null); setSelected([]); }}
              />
            </label>
            <button className={accountPrimary} disabled={busy || !clientID.trim()}>{t(locale, "openPlatform.lookup")}</button>
          </form>
          {found && (
            <div className="mt-4 space-y-2 border-t border-divider pt-4">
              <p className="text-caption text-muted">{t(locale, "openPlatform.applicationFound")}</p>
              <h3 className="text-subtitle">{found.name}</h3>
              <code className="block break-all text-caption text-muted">{found.clientID}</code>
              <p className="text-sm">{t(locale, "openPlatform.consent")}</p>
              <fieldset className="min-w-0">
                <legend className="text-label">{t(locale, "openPlatform.choose")}</legend>
                {!saves.length ? (
                  !savesFailed && <p className="py-2 text-caption text-muted">{t(locale, "openPlatform.emptyArchives")}</p>
                ) : (
                  <div className="mt-2 divide-y divide-divider border-y border-divider">
                    {saves.map((save) => {
                      const id = `${save.server}/${save.accountId}`;
                      return (
                        <label key={id} className="flex min-h-12 cursor-pointer items-center gap-2 py-2 hover:bg-hover has-checked:bg-subtle">
                          <input
                            className="checkbox"
                            type="checkbox"
                            disabled={busy}
                            checked={selected.includes(id)}
                            onChange={(event) => setSelected((current) => toggleSelection(current, id, event.target.checked))}
                          />
                          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                            <span className="flex flex-wrap items-baseline gap-x-2">
                              <span className="text-sm">{save.accountId}</span>
                              {typeof save.uploadedAt === "number" && Number.isFinite(save.uploadedAt) && (
                                <span className="text-caption text-muted">{date.format(new Date(save.uploadedAt))}</span>
                              )}
                              {authorizedKeys.has(id) && (
                                <span className="text-caption text-muted">{t(locale, "openPlatform.saveLink.authorized")}</span>
                              )}
                            </span>
                            <span className="text-caption text-muted">{t(locale, "openPlatform.saveServer")}: {save.server}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>
              <button type="button" className={accountPrimary} disabled={busy || !selected.length} onClick={() => void run(authorize)}>
                {t(locale, "openPlatform.authorize")}{selected.length ? ` (${selected.length})` : ""}
              </button>
            </div>
          )}
        </>
      )}
      <h3 className="mt-4 text-label">{t(locale, "openPlatform.currentGrants")}</h3>
      <ul className="mt-2 divide-y divide-divider border-t border-divider">
        {loaded && !grantsFailed && !grants.length && (
          <li className="pt-2 text-caption text-muted">{t(locale, "openPlatform.emptyGrants")}</li>
        )}
        {grants.map((grant) => (
          <li key={`${grant.clientID}/${grant.saveServer}/${grant.accountID}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 last:pb-0">
            <div className="min-w-0 flex-[1_1_16rem]">
              <p className="text-sm">{grant.applicationName}</p>
              <p className="text-caption text-muted">{grant.clientID} · {grant.saveServer}/{grant.accountID}</p>
            </div>
            <span className="text-caption text-muted">{date.format(new Date(grant.createdAt))}</span>
            <button type="button" className={`${accountButton} enabled:text-error`} disabled={busy} onClick={() => setConfirmGrant(grant)}>
              {t(locale, "openPlatform.revoke")}
              <span className="sr-only"> {grant.applicationName} {grant.saveServer}/{grant.accountID}</span>
            </button>
          </li>
        ))}
      </ul>
      {failed && !(pairing && linkState.status === "pending") && <p role="alert" className="mt-2 text-caption text-error">{t(locale, "openPlatform.error")}</p>}
      <Modal isOpen={Boolean(confirmGrant)} onClose={() => setConfirmGrant(null)} title={t(locale, "openPlatform.confirmRevokeTitle")} closeLabel={t(locale, "actions.close")} size="sm">
        <p className="text-sm">{t(locale, "openPlatform.confirmRevoke")}</p>
        {confirmGrant && (
          <p className="mt-2 text-caption text-muted [overflow-wrap:anywhere]">
            {confirmGrant.applicationName} · {confirmGrant.saveServer}/{confirmGrant.accountID}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={accountButton} onClick={() => setConfirmGrant(null)}>{t(locale, "openPlatform.cancel")}</button>
          <button
            type="button"
            className={`${accountButton} enabled:text-error`}
            disabled={busy}
            onClick={() => { setConfirmGrant(null); if (confirmGrant) void run(() => revoke(confirmGrant)); }}
          >
            {t(locale, "openPlatform.confirm")}
          </button>
        </div>
      </Modal>
    </section>
  );
}
