"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/shared/Modal";
import { accountApi } from "@/config/account";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { openPlatformRequest as api, publicAppPath } from "@/lib/account/open-platform";
import { createOperationGate, toggleSelection } from "@/lib/account/ui-state.mjs";
import { accountButton, accountInput, accountPrimary, accountSection } from "./ui-styles";

type Save = { server: string; accountId: string };
type PublicApp = { clientID: string; name: string };
type Grant = { applicationName?: string; clientID: string; saveServer: string; accountID: string; createdAt: number };

export default function SaveAuthorizations({ locale }: { locale: AppLocale }) {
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
  const partialFailure = savesFailed || grantsFailed;

  async function load() {
    const [s, g] = await Promise.allSettled([
      api<{ saves: Save[] }>(accountApi.saves),
      api<{ authorizations: Grant[] }>(accountApi.saveAuthorizations),
    ]);
    setSavesFailed(s.status === "rejected");
    setGrantsFailed(g.status === "rejected");
    if (s.status === "fulfilled") setSaves(s.value.saves || []);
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
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (invite) setClientID(invite);
    void run(async () => {
      const results = await Promise.allSettled([load(), ...(invite ? [lookup(invite)] : [])]);
      if (results.some((result) => result.status === "rejected")) throw new Error("load");
    });
  }, []);

  async function lookup(id = clientID) {
    const value = id.trim();
    if (!value) return;
    setFound(null);
    setSelected([]);
    const result = await api<{ application: PublicApp }>(publicAppPath(value));
    setFound(result.application);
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

  async function revoke(grant: Grant) {
    await api(`${accountApi.saveAuthorizations}/${encodeURIComponent(grant.clientID)}/${encodeURIComponent(grant.saveServer)}/${encodeURIComponent(grant.accountID)}`, "DELETE");
    await load();
  }

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <section className={accountSection} aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-subtitle">{t(locale, "openPlatform.grants")}</h2>
        <button type="button" className={accountButton} disabled={busy} onClick={() => void run(load)}>{t(locale, "openPlatform.refresh")}</button>
      </div>
      <p className="text-caption text-muted">{t(locale, "openPlatform.grantsHint")}</p>
      {partialFailure && (
        <p role="alert" className="mt-2 text-caption text-error">
          {t(locale, "openPlatform.partialLoadError")}
          <button type="button" className={accountButton} disabled={busy} onClick={() => void run(load)}>{t(locale, "openPlatform.retry")}</button>
        </p>
      )}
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
                        <span className="text-sm">{save.accountId}</span>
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
      {failed && <p role="alert" className="mt-2 text-caption text-error">{t(locale, "openPlatform.error")}</p>}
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
