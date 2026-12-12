"use client";

import SiriusLoader, { SiriusIcon } from "@/components/shared/SiriusLoader";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import PlayerProfileCard from "@/components/account/PlayerProfileCard";
import ShareImageButton from "@/components/account/ShareImageButton";
import { GAME_SERVERS, type GameServer, isGameProfileId, playerPagePath } from "@/config/players";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import {
  type GameAccount,
  type GameAccountError,
  GameAccountRequestError,
  type GameAccountsState,
  addGameAccount,
  loadGameAccounts,
  loadOwnProfile,
  refreshGameCode,
  refreshOwnProfile,
  removeGameAccount,
  setGameAccountPublic,
  verifyGameAccount,
} from "@/lib/account/game-accounts";
import type { PlayerRanks, PlayerSnapshot } from "@/lib/account/player-profile";
import type { ProfileCardInfo } from "@/lib/account/profile-cards";
import { accountButton, accountInput, accountPrimary, accountSection } from "./ui-styles";

interface Props {
  locale: AppLocale;
  cards: ProfileCardInfo[];
  playerRanks?: PlayerRanks | undefined;
}

type Notice = { tone: "error" | "info" | "success"; text: string; account?: string | undefined };

const errorMessages: Partial<Record<GameAccountError, string>> = {
  invalid_account: "account.games.errors.invalidAccount",
  player_not_found: "account.games.errors.playerNotFound",
  already_added: "account.games.errors.alreadyAdded",
  too_many_accounts: "account.games.errors.tooManyAccounts",
  already_verified: "account.games.errors.alreadyVerified",
  not_found: "account.games.errors.notFound",
  not_verified: "account.games.errors.notVerified",
  too_soon: "account.games.errors.tooSoon",
  game_unavailable: "account.games.errors.gameUnavailable",
};

const MAX_ACCOUNTS = 10;

function errorMessage(locale: AppLocale, error: unknown): string {
  const key = error instanceof GameAccountRequestError ? errorMessages[error.code] : undefined;
  return t(locale, key ?? "account.games.errors.generic");
}

const keyOf = (account: { server: GameServer; profileId: string }) => `${account.server}/${account.profileId}`;

export default function GameAccounts({ locale, cards, playerRanks }: Props) {
  const cardMap = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const [state, setState] = useState<GameAccountsState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    loadGameAccounts()
      .then((loaded) => {
        setState(loaded);
        const pending = loaded.accounts.filter((a) => !a.verified);
        const only = pending.length === 1 ? pending[0] : pending.length === 0 && loaded.accounts.length === 1 ? loaded.accounts[0] : undefined;
        if (only) setOpen(keyOf(only));
      })
      .catch(() => setLoadFailed(true));
  }, []);

  function errorNotice(error: unknown, account?: string): Notice {
    if (error instanceof GameAccountRequestError && error.code === "name_mismatch") {
      return { tone: "info", account, text: t(locale, "account.games.nameMismatch", { name: error.seenName || t(locale, "account.games.unnamed") }) };
    }
    return { tone: "error", account, text: errorMessage(locale, error) };
  }

  async function run(account: string | undefined, call: () => Promise<GameAccountsState>, onDone?: (next: GameAccountsState) => Notice | null) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const next = await call();
      setState(next);
      setNotice(onDone?.(next) ?? null);
    } catch (error) {
      setNotice(errorNotice(error, account));
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <>
      <h2 className="text-subtitle">{t(locale, "account.games.title")}</h2>
      <p className="mt-2 text-caption text-muted">{t(locale, "account.games.hint")}</p>
    </>
  );

  if (!state) {
    return (
      <section className={accountSection}>
        {header}
        {loadFailed ? (
          <p className="mt-4 text-sm text-error" role="alert">{t(locale, "account.games.loadFailed")}</p>
        ) : (
          <SiriusLoader locale={locale} compact label={t(locale, "account.loading")} className="mt-4" />
        )}
      </section>
    );
  }

  const nameOf = (account: GameAccount) => account.name || t(locale, "account.games.unnamed");

  return (
    <section className={accountSection} aria-busy={busy}>
      {header}
      {state.accounts.length > 0 && (
        <ul className="mt-4 divide-y divide-divider border-y border-divider">
          {state.accounts.map((account) => {
            const key = keyOf(account);
            return (
              <AccountRow
                key={key}
                locale={locale}
                account={account}
                busy={busy}
                open={open === key}
                cards={cardMap}
                playerRanks={playerRanks}
                notice={notice?.account === key ? notice : null}
                canVerify={state.available}
                onToggle={() => {
                  setOpen(open === key ? null : key);
                  if (notice?.account) setNotice(null);
                }}
                onVerify={() =>
                  void run(key, () => verifyGameAccount(account.server, account.profileId), () => {
                    setOpen(key);
                    return { tone: "success", account: key, text: t(locale, "account.games.verifiedNotice", { name: nameOf(account) }) };
                  })
                }
                onRefresh={() =>
                  void run(key, () => refreshGameCode(account.server, account.profileId), () => ({
                    tone: "info",
                    account: key,
                    text: t(locale, "account.games.codeRefreshed"),
                  }))
                }
                onRemove={() => void run(key, () => removeGameAccount(account.server, account.profileId))}
                onPublic={(isPublic) => void run(key, () => setGameAccountPublic(account.server, account.profileId, isPublic))}
              />
            );
          })}
        </ul>
      )}

      {!state.available ? (
        <p className="mt-4 text-sm text-muted">{t(locale, "account.games.unavailable")}</p>
      ) : state.accounts.length >= MAX_ACCOUNTS ? (
        <p className="mt-4 text-caption text-muted">{t(locale, "account.games.errors.tooManyAccounts")}</p>
      ) : (
        <AddForm
          locale={locale}
          busy={busy}
          hasAccounts={state.accounts.length > 0}
          onAdd={(server, profileId) =>
            void run(undefined, () => addGameAccount(server, profileId), (next) => {
              const added = next.accounts.find((a) => a.server === server && a.profileId === profileId);
              const key = keyOf({ server, profileId });
              setOpen(key);
              return { tone: "success", account: key, text: t(locale, "account.games.addedNotice", { name: added ? nameOf(added) : profileId }) };
            })
          }
        />
      )}

      {notice && !notice.account && <NoticeLine notice={notice} />}
    </section>
  );
}

function NoticeLine({ notice }: { notice: Notice }) {
  return (
    <p
      role={notice.tone === "error" ? "alert" : "status"}
      className={`mt-2 text-caption ${notice.tone === "error" ? "text-error" : notice.tone === "success" ? "font-medium text-primary" : "text-muted" }`}
    >
      {notice.text}
    </p>
  );
}

function serverLabel(locale: AppLocale, server: GameServer): string {
  return t(locale, `account.games.servers.${server}`);
}

interface RowProps {
  locale: AppLocale;
  account: GameAccount;
  busy: boolean;
  open: boolean;
  cards: ReadonlyMap<number, ProfileCardInfo>;
  playerRanks?: PlayerRanks | undefined;
  notice: Notice | null;
  canVerify: boolean;
  onToggle: () => void;
  onVerify: () => void;
  onRefresh: () => void;
  onRemove: () => void;
  onPublic: (isPublic: boolean) => void;
}

function AccountRow(props: RowProps) {
  const { locale, account, busy, open, cards, playerRanks, notice, canVerify, onToggle, onVerify, onRefresh, onRemove, onPublic } = props;
  const [confirming, setConfirming] = useState(false);
  const meta = account.verifiedAt
    ? t(locale, "account.games.verifiedMeta", {
        id: account.profileId,
        date: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(account.verifiedAt)),
      })
    : t(locale, "account.games.unverifiedMeta", { id: account.profileId });

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-[1_1_16rem]">
          <div className="flex flex-wrap items-center gap-x-2">
            <h3 className="text-label">{account.name || t(locale, "account.games.unnamed")}</h3>
            <span className={`text-caption ${account.verified ? "text-primary" : "text-muted"}`}>
              {t(locale, account.verified ? "account.games.verified" : "account.games.unverified")}
            </span>
          </div>
          <p className="text-caption text-muted">{serverLabel(locale, account.server)} · {meta}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {confirming ? (
            <>
              <button type="button" disabled={busy} onClick={onRemove} className={`${accountButton} enabled:text-error`}>
                {t(locale, "account.games.removeConfirm")}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className={accountButton}>
                {t(locale, "account.games.keep")}
              </button>
            </>
          ) : (
            <>
              {(account.verified || canVerify) && (
                <button type="button" aria-expanded={open} onClick={onToggle} className={accountButton}>
                  {t(locale, open ? "account.games.hideVerify" : account.verified ? "account.profile.show" : "account.games.startVerify")}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => setConfirming(true)} className={accountButton}>
                {t(locale, "account.games.remove")}
              </button>
            </>
          )}
        </div>
      </div>

      {open && !account.verified && account.code && (
        <VerifyPanel locale={locale} code={account.code} busy={busy} onVerify={onVerify} onRefresh={onRefresh} />
      )}
      {open && account.verified && (
        <ProfilePanel locale={locale} account={account} cards={cards} playerRanks={playerRanks} busy={busy} onPublic={onPublic} />
      )}
      {notice && <NoticeLine notice={notice} />}
    </li>
  );
}

function ProfilePanel({
  locale,
  account,
  cards,
  playerRanks,
  busy,
  onPublic,
}: {
  locale: AppLocale;
  account: GameAccount;
  cards: ReadonlyMap<number, ProfileCardInfo>;
  playerRanks?: PlayerRanks | undefined;
  busy: boolean;
  onPublic: (isPublic: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState<PlayerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    loadOwnProfile(account.server, account.profileId)
      .then((loaded) => {
        if (active) setSnapshot(loaded);
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(locale, failure));
      });
    return () => {
      active = false;
    };
  }, [account.server, account.profileId, locale]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      setSnapshot(await refreshOwnProfile(account.server, account.profileId));
    } catch (failure) {
      setError(errorMessage(locale, failure));
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      {snapshot ? (
        <PlayerProfileCard locale={locale} snapshot={snapshot} cards={cards} playerRanks={playerRanks} own />
      ) : (
        !error && <SiriusLoader locale={locale} compact label={t(locale, "account.profile.loading")} />
      )}
      {error && (
        <p role="alert" className="text-caption text-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-divider pt-4">
        <label className="flex min-w-0 flex-[1_1_14rem] cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            role="switch"
            checked={account.public}
            disabled={busy}
            onChange={(event) => onPublic(event.target.checked)}
            className="checkbox"
          />
          <span className="min-w-0">
            <span className="block text-label text-ink">{t(locale, "account.profile.public")}</span>
            <span className="block text-caption text-muted">
              {t(locale, account.public ? "account.profile.publicOn" : "account.profile.publicOff")}
            </span>
          </span>
        </label>
        <button type="button" disabled={refreshing} onClick={() => void refresh()} className={accountButton}>
          {t(locale, refreshing ? "account.games.checking" : "account.profile.refresh")}
        </button>
        {snapshot && <ShareImageButton locale={locale} snapshot={snapshot} cards={cards} playerRanks={playerRanks} isPublic={account.public} own />}
      </div>
      {account.public && <PublicLink locale={locale} account={account} />}
    </div>
  );
}

function CopyButton({ locale, value, label }: { locale: AppLocale; value: string; label: string }) {
  const [feedback, setFeedback] = useState<string | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(t(locale, "account.games.copied"));
    } catch {
      setFeedback(t(locale, "openPlatform.copyFailed"));
    }
  }

  return (
    <button type="button" onClick={() => void copy()} className={accountButton} aria-live="polite">
      {feedback ?? label}
    </button>
  );
}

function PublicLink({ locale, account }: { locale: AppLocale; account: GameAccount }) {
  const href = localizePath(playerPagePath(account.server, account.profileId), locale);
  const url = new URL(href, window.location.origin).href;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-[1_1_16rem] select-all break-all bg-subtle p-2 text-caption">{url}</code>
      <CopyButton locale={locale} value={url} label={t(locale, "account.profile.copyLink")} />
      <a href={href} target="_blank" rel="noopener" className={accountButton}>
        {t(locale, "account.profile.openPage")}
      </a>
    </div>
  );
}

function VerifyPanel({
  locale,
  code,
  busy,
  onVerify,
  onRefresh,
}: {
  locale: AppLocale;
  code: string;
  busy: boolean;
  onVerify: () => void;
  onRefresh: () => void;
}) {
  return (
    <div className="mt-4 space-y-2">
      <ol className="list-decimal space-y-1 pl-6 text-sm">
        <li>{t(locale, "account.games.stepRename")}</li>
        <li>{t(locale, "account.games.stepVerify")}</li>
        <li>{t(locale, "account.games.stepRestore")}</li>
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <code
          aria-label={t(locale, "account.games.codeLabel")}
          className="select-all break-all bg-subtle px-4 py-2 font-mono text-subtitle"
        >
          {code}
        </code>
        <CopyButton locale={locale} value={code} label={t(locale, "account.games.copy")} />
        <button type="button" disabled={busy} onClick={onRefresh} className={accountButton}>
          {t(locale, "account.games.refreshCode")}
        </button>
      </div>
      <p className="text-caption text-muted">{t(locale, "account.games.refreshHint")}</p>
      <button type="button" disabled={busy} onClick={onVerify} className={accountPrimary}>
        {busy && <SiriusIcon />}{t(locale, busy ? "account.games.checking" : "account.games.verify")}
      </button>
    </div>
  );
}

function AddForm({
  locale,
  busy,
  hasAccounts,
  onAdd,
}: {
  locale: AppLocale;
  busy: boolean;
  hasAccounts: boolean;
  onAdd: (server: GameServer, profileId: string) => void;
}) {
  const [server, setServer] = useState<GameServer>("tw");
  const [profileId, setProfileId] = useState("");
  const trimmed = profileId.trim();
  const valid = isGameProfileId(server, trimmed);
  const showInvalid = trimmed !== "" && !valid;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) onAdd(server, trimmed);
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-2">
      <h3 className="text-label">{t(locale, hasAccounts ? "account.games.addAnother" : "account.games.add")}</h3>
      <div className="flex flex-wrap items-end gap-4">
        <fieldset className="min-w-0">
          <legend className="mb-1 text-caption text-muted">{t(locale, "account.games.server")}</legend>
          <div className="flex flex-wrap gap-2">
            {GAME_SERVERS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={server === option}
                onClick={() => setServer(option)}
                className="filter-option min-h-10"
              >
                {serverLabel(locale, option)}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="min-w-0 flex-[1_1_10rem]">
          <span className="block text-caption text-muted">{t(locale, "account.games.profileId")}</span>
          <input
            id="game-profile-id"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={profileId}
            onChange={(event) => setProfileId(event.target.value)}
            aria-invalid={showInvalid}
            aria-describedby="game-profile-id-hint"
            className={`${accountInput} tabular-nums aria-invalid:border-error`}
          />
        </label>
        <button type="submit" disabled={busy || !valid} className={accountPrimary}>
          {busy && <SiriusIcon />}{t(locale, busy ? "account.games.checking" : "account.games.addButton")}
        </button>
      </div>
      <p id="game-profile-id-hint" className={`text-caption ${showInvalid ? "text-error" : "text-muted"}`}>
        {t(locale, showInvalid ? "account.games.errors.invalidAccount" : server === "jp" ? "account.games.profileIdHintJp" : "account.games.profileIdHint")}
      </p>
    </form>
  );
}
