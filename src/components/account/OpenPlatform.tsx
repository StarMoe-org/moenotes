"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/shared/Modal";
import { accountApi } from "@/config/account";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { openPlatformRequest as api } from "@/lib/account/open-platform";
import { createOperationGate, canIssueKey } from "@/lib/account/ui-state.mjs";
import { getRoutePathById } from "@/lib/route/registry";
import { accountButton, accountPrimary, accountInput, accountSection } from "./ui-styles";

type Key = { id: string; prefix: string; revokedAt: number | null };
type App = { id: string; name: string; enabled: boolean; scopes: string[]; regions: string[]; keys?: Key[]; keyError?: boolean };
type ConfirmAction = { kind: "rotate"; app: App } | { kind: "revoke"; app: App; key: Key };

export default function OpenPlatform({ locale }: { locale: AppLocale }) {
  const gate = useRef(createOperationGate());
  const [apps, setApps] = useState<App[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [options, setOptions] = useState({ scopes: [] as string[], regions: [] as string[] });
  const [secret, setSecret] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);

  const selected = apps.find((app) => app.id === selectedId) ?? apps[0] ?? null;
  const activeKeys = useMemo(() => (selected?.keys ?? []).filter((key) => !key.revokedAt), [selected]);

  async function load() {
    setLoading(true);
    try {
      const result = await api<{ applications: App[]; scopes: string[]; regions: string[] }>(accountApi.developerApps);
      const withKeys = await Promise.all(result.applications.map(async (app) => {
        try {
          const keys = await api<{ keys: Key[] }>(`${accountApi.developerApps}/${encodeURIComponent(app.id)}/keys`);
          return { ...app, keys: keys.keys || [], keyError: false };
        } catch {
          return { ...app, keyError: true };
        }
      }));
      setApps(withKeys);
      setSelectedId((current) => current && withKeys.some((app) => app.id === current) ? current : withKeys[0]?.id ?? null);
      setOptions({ scopes: result.scopes || [], regions: result.regions || [] });
      setFailed(false);
      setMessage("");
    } catch {
      setFailed(true);
      setMessage(t(locale, "openPlatform.error"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void run(load); }, []);

  async function run(call: () => Promise<void>) {
    if (!gate.current.enter()) return;
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      await call();
    } catch {
      setFailed(true);
      setMessage(t(locale, "openPlatform.error"));
    } finally {
      gate.current.leave();
      setBusy(false);
    }
  }

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || loading || !options.scopes.length || !options.regions.length) return;
    setSecret(null);
    const result = await api<{ application: App }>(accountApi.developerApps, "POST", { name: trimmed, scopes: options.scopes, regions: options.regions });
    setName("");
    setApps((current) => [...current, result.application]);
    setSelectedId(result.application.id);
    try {
      await issue(result.application);
    } catch {
      await load();
      setFailed(true);
      setMessage(t(locale, "openPlatform.createdKeyFailed"));
    }
  }

  async function issue(app: App) {
    if (!canIssueKey(app)) {
      setMessage(t(locale, "openPlatform.keyLimit"));
      return;
    }
    setSecret(null);
    const result = await api<{ secret: string }>(`${accountApi.developerApps}/${encodeURIComponent(app.id)}/keys`, "POST");
    setSecret(result.secret);
    await load();
  }

  async function revokeKey(app: App, key: Key) {
    await api(`${accountApi.developerApps}/${encodeURIComponent(app.id)}/keys/${encodeURIComponent(key.id)}`, "DELETE");
    setSecret(null);
    await load();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setFailed(false);
      setMessage(t(locale, "openPlatform.copied"));
    } catch {
      setFailed(true);
      setMessage(t(locale, "openPlatform.copyFailed"));
    }
  }

  function confirmAction() {
    if (!confirm) return;
    setConfirm(null);
    void run(() => confirm.kind === "rotate" ? issue(confirm.app) : revokeKey(confirm.app, confirm.key));
  }

  const inviteLink = (id: string) => `${window.location.origin}${localizePath(getRoutePathById("account"), locale)}?invite=${encodeURIComponent(id)}`;

  return (
    <div className="max-w-6xl space-y-4 [overflow-wrap:anywhere]" aria-busy={busy || loading}>
      <section className={accountSection}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-subtitle">{t(locale, "openPlatform.developer")}</h2>
          <button type="button" className={accountButton} disabled={busy || loading} onClick={() => void run(load)}>
            {t(locale, "openPlatform.refresh")}
          </button>
        </div>
        <p className="text-caption text-muted">{t(locale, "openPlatform.developerHint")}</p>
        <div className="mt-4 grid gap-4 border-t border-divider pt-4 lg:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)]">
          <div className="min-w-0">
            <h3 className="text-label">{t(locale, "openPlatform.appsTitle")}</h3>
            {loading && <p className="mt-2 text-caption text-muted" role="status">{t(locale, "openPlatform.loading")}</p>}
            {!loading && !failed && !apps.length && <p className="mt-2 text-caption text-muted">{t(locale, "openPlatform.emptyApps")}</p>}
            <ul className="mt-2 divide-y divide-divider">
              {apps.map((app) => (
                <li key={app.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === app.id}
                    onClick={() => setSelectedId(app.id)}
                    className="interactive w-full border-l-2 border-transparent px-4 py-2 text-left aria-pressed:border-primary aria-pressed:bg-subtle"
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <span className="text-label">{app.name}</span>
                      <span className="text-caption text-muted">{t(locale, `openPlatform.${app.enabled ? "ready" : "disabled"}`)}</span>
                    </span>
                    <code className="block break-all text-caption text-muted">{app.id}</code>
                    <span className="mt-1 flex flex-wrap gap-x-4 text-caption tabular-nums text-muted">
                      <span>{app.scopes?.length || 0} {t(locale, "openPlatform.scopesCount")}</span>
                      <span>{app.regions?.length || 0} {t(locale, "openPlatform.regionsCount")}</span>
                      <span>{app.keys?.filter((key) => !key.revokedAt).length ?? "—"}/2 {t(locale, "openPlatform.keysCount")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <form
            className="min-w-0 border-t border-divider pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4"
            onSubmit={(event) => { event.preventDefault(); void run(create); }}
          >
            <h3 className="text-label">{t(locale, "openPlatform.createTitle")}</h3>
            <p className="mt-2 text-caption text-muted">{t(locale, "openPlatform.createHint")}</p>
            <label className="my-4 block">
              <span className="block text-caption text-muted">{t(locale, "openPlatform.name")}</span>
              <input disabled={busy} className={accountInput} required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <button className={accountPrimary} disabled={busy || loading || !name.trim() || !options.scopes.length || !options.regions.length}>
              {t(locale, "openPlatform.create")}
            </button>
          </form>
        </div>
      </section>

      {selected && (
        <section className={accountSection} aria-labelledby="open-platform-detail">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 id="open-platform-detail" className="text-subtitle">{selected.name}</h2>
              <p className="text-caption text-muted">{t(locale, "openPlatform.clientId")}: <code>{selected.id}</code></p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={accountButton} onClick={() => void copy(selected.id)}>{t(locale, "openPlatform.copy")}</button>
              <button type="button" className={accountButton} onClick={() => void copy(inviteLink(selected.id))}>{t(locale, "openPlatform.invite")}</button>
            </div>
          </div>
          <div className="mt-4 grid gap-4 border-t border-divider pt-4 lg:grid-cols-2">
            <div>
              <h3 className="text-label">{t(locale, "openPlatform.permissions")}</h3>
              <p className="mt-2 text-caption text-muted">{t(locale, "openPlatform.permissionsHint")}</p>
              <p className="mt-2 text-sm">{t(locale, "openPlatform.regionsLabel")}: {selected.regions?.join(" · ")}</p>
            </div>
            <div className="min-w-0 border-t border-divider pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="mr-auto text-label">{t(locale, "openPlatform.keysTitle")}</h3>
                <button type="button" className={accountButton} disabled={busy || !canIssueKey(selected) || !activeKeys.length} onClick={() => setConfirm({ kind: "rotate", app: selected })}>
                  {t(locale, "openPlatform.rotate")}
                </button>
                <button type="button" className={accountPrimary} disabled={busy || !selected.enabled || activeKeys.length >= 2 || selected.keyError} onClick={() => void run(() => issue(selected))}>
                  {t(locale, "openPlatform.generate")}
                </button>
              </div>
              {selected.keyError ? (
                <p className="mt-2 text-caption text-error" role="alert">
                  {t(locale, "openPlatform.keysLoadError")}
                  <button type="button" className={accountButton} disabled={busy} onClick={() => void run(load)}>{t(locale, "openPlatform.retry")}</button>
                </p>
              ) : activeKeys.length ? (
                <ul className="mt-2 divide-y divide-divider">
                  {activeKeys.map((key) => (
                    <li key={key.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-caption">
                      <span><code>{key.prefix}…</code> <span className="text-muted">{t(locale, "openPlatform.secretActive")}</span></span>
                      <button type="button" className={`${accountButton} enabled:text-error`} disabled={busy} onClick={() => setConfirm({ kind: "revoke", app: selected, key })}>
                        {t(locale, "openPlatform.revokeSecret")}<span className="sr-only"> {key.prefix}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-caption text-muted">{t(locale, "openPlatform.emptyKeys")}</p>
              )}
              {activeKeys.length >= 2 && <p className="mt-2 text-caption text-muted">{t(locale, "openPlatform.keyLimit")}</p>}
            </div>
          </div>
        </section>
      )}

      {secret && (
        <section className={accountSection}>
          <h2 className="text-subtitle">{t(locale, "openPlatform.secret")}</h2>
          <p className="my-2 text-sm">{t(locale, "openPlatform.secretHint")}</p>
          <code className="block select-all break-all rounded bg-subtle p-2 text-caption">{secret}</code>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={accountPrimary} onClick={() => void copy(secret)}>{t(locale, "openPlatform.copy")}</button>
            <button type="button" className={accountButton} onClick={() => setSecret(null)}>{t(locale, "openPlatform.dismiss")}</button>
          </div>
        </section>
      )}
      {message && <p role={failed ? "alert" : "status"} className={`text-caption ${failed ? "text-error" : "text-muted"}`}>{message}</p>}
      <Modal
        isOpen={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={t(locale, confirm?.kind === "rotate" ? "openPlatform.confirmRotateTitle" : "openPlatform.confirmRevokeTitle")}
        closeLabel={t(locale, "actions.close")}
        size="sm"
      >
        <p className="text-sm">{t(locale, confirm?.kind === "rotate" ? "openPlatform.confirmRotate" : "openPlatform.confirmRevoke")}</p>
        {confirm && (
          <p className="mt-2 text-caption text-muted [overflow-wrap:anywhere]">
            {confirm.app.name}{confirm.kind === "revoke" && ` · ${confirm.key.prefix}…`}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={accountButton} onClick={() => setConfirm(null)}>{t(locale, "openPlatform.cancel")}</button>
          <button type="button" className={`${accountButton} enabled:text-error`} disabled={busy} onClick={confirmAction}>
            {t(locale, "openPlatform.confirm")}
          </button>
        </div>
      </Modal>
    </div>
  );
}
