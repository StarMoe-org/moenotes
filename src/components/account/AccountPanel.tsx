"use client";

import { useEffect, useState } from "react";
import AccountAvatar from "@/components/account/AccountAvatar";
import GameAccounts from "@/components/account/GameAccounts";
import SaveAuthorizations from "@/components/account/SaveAuthorizations";
import Modal from "@/components/shared/Modal";
import SiriusLoader from "@/components/shared/SiriusLoader";
import { accountLoginUrl, passportAccountUrl } from "@/config/account";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { accountAvatarUrl } from "@/lib/account/avatar-url";
import { type AccountAvatar as AvatarChoice, type AccountUser, saveAvatar } from "@/lib/account/client";
import { currentSaveLink } from "@/lib/account/save-link";
import type { PlayerRanks } from "@/lib/account/player-profile";
import type { ProfileCardInfo } from "@/lib/account/profile-cards";
import { useAccount } from "@/lib/account/use-account";
import { getCharacterFaceIconUrl } from "@/lib/cards/assets";
import { getRoutePathById } from "@/lib/route/registry";
import { accountButton, accountPrimary, accountSection } from "./ui-styles";

export interface AvatarBand {
  id: number;
  name: string;
  color: string;
  characters: Array<{ id: number; name: string }>;
}

interface Props {
  locale: AppLocale;
  bands: AvatarBand[];
  cards: ProfileCardInfo[];
  playerRanks?: PlayerRanks | undefined;
}

export default function AccountPanel({ locale, bands, cards, playerRanks }: Props) {
  const account = useAccount();
  const [user, setUser] = useState<AccountUser | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [returnPath, setReturnPath] = useState<string>(localizePath(getRoutePathById("account"), locale));
  const [pendingPairing, setPendingPairing] = useState(false);

  useEffect(() => {
    setReturnPath(window.location.pathname + window.location.search);
    setPendingPairing(currentSaveLink()?.status === "pending");
  }, []);

  useEffect(() => {
    if (account?.status === "signed-in") setUser(account.user);
  }, [account]);

  if (!account) return <SiriusLoader locale={locale} compact label={t(locale, "account.loading")} />;
  if (account.status === "unavailable") return <p role="status" className={accountSection}>{t(locale, "account.unavailable")}</p>;
  if (!user) {
    return (
      <section className={accountSection}>
        {pendingPairing && <p className="mb-2 text-sm">{t(locale, "openPlatform.saveLink.signIn")}</p>}
        <p className="mb-4 text-sm">{t(locale, "account.signedOutHint")}</p>
        <a href={accountLoginUrl(locale, returnPath)} className={accountPrimary}>{t(locale, "account.signIn")}</a>
      </section>
    );
  }

  const displayName = user.name ?? user.username ?? t(locale, "account.passport");
  return (
    <div className="max-w-5xl space-y-4 [overflow-wrap:anywhere]">
      <section aria-label={t(locale, "account.overviewTitle")} className={`${accountSection} flex flex-wrap items-center gap-4`}>
        <AccountAvatar url={accountAvatarUrl(user)} name={displayName} className="size-14 rounded-full text-heading" />
        <div className="min-w-0 flex-[1_1_10rem]">
          <h2 className="text-subtitle">{displayName}</h2>
          <p className="text-caption text-muted">
            {user.username && `@${user.username} · `}{t(locale, "account.passport")}
          </p>
        </div>
        <button type="button" onClick={() => setPickerOpen(true)} className={accountButton}>{t(locale, "account.changeAvatar")}</button>
      </section>
      <GameAccounts locale={locale} cards={cards} playerRanks={playerRanks} />
      <SaveAuthorizations locale={locale} />
      <PassportSecurity locale={locale} />
      <AvatarPicker
        locale={locale}
        bands={bands}
        user={user}
        displayName={displayName}
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSaved={(saved) => {
          setUser(saved);
          setPickerOpen(false);
        }}
      />
    </div>
  );
}

const securityTasks = [
  { page: "password", title: "account.password", hint: "account.passwordHint" },
  { page: "email", title: "account.email", hint: "account.emailHint" },
  { page: "security", title: "account.securityCenter", hint: "account.securityCenterHint" },
] as const;

function PassportSecurity({ locale }: { locale: AppLocale }) {
  const returnTo = window.location.href;
  return (
    <section className={accountSection}>
      <h2 className="text-subtitle">{t(locale, "account.securitySectionTitle")}</h2>
      <p className="mt-2 text-caption text-muted">{t(locale, "account.securityHint")}</p>
      <ul className="mt-4 divide-y divide-divider border-t border-divider">
        {securityTasks.map(({ page, title, hint }) => (
          <li key={page} className="flex flex-wrap items-center gap-2 py-2 last:pb-0">
            <div className="min-w-0 flex-[1_1_10rem]">
              <p className="text-label">{t(locale, title)}</p>
              <p className="text-caption text-muted">{t(locale, hint)}</p>
            </div>
            <a href={passportAccountUrl(page, locale, returnTo)} target={page === "security" ? "_blank" : undefined} rel="noopener" className={accountButton}>
              {t(locale, page === "security" ? "account.open" : "account.change")}
              <span className="sr-only"> {t(locale, title)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface PickerProps {
  locale: AppLocale;
  bands: AvatarBand[];
  user: AccountUser;
  displayName: string;
  open: boolean;
  onClose: () => void;
  onSaved: (user: AccountUser) => void;
}

function AvatarPicker({ locale, bands, user, displayName, open, onClose, onSaved }: PickerProps) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const selectedId = user.avatar?.kind === "character" ? user.avatar.id : null;

  useEffect(() => {
    if (open) setFailed(false);
  }, [open]);

  async function choose(avatar: AvatarChoice | null) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      onSaved(await saveAvatar(avatar));
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={open} onClose={onClose} title={t(locale, "account.changeAvatar")} closeLabel={t(locale, "actions.close")} size="lg">
      <button
        type="button"
        onClick={() => void choose(null)}
        disabled={saving}
        aria-pressed={selectedId === null}
        className="interactive flex items-center gap-2 rounded border-l-2 border-transparent p-2 text-label aria-pressed:border-primary aria-pressed:bg-subtle disabled:opacity-60"
      >
        <AccountAvatar url={user.picture} name={displayName} className="size-8 rounded-full text-caption" />
        {t(locale, "account.avatarDefault")}
      </button>
      <div className="mt-4 space-y-4">
        {bands.map((band) => (
          <section key={band.id}>
            <h3 className="mb-2 flex items-center gap-2 text-label">
              <span className="size-2 rounded-full" style={{ backgroundColor: band.color }} aria-hidden="true" />
              {band.name}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(48px,1fr))] gap-2 sm:grid-cols-8">
              {band.characters.map((character) => (
                <button
                  key={character.id}
                  type="button"
                  onClick={() => void choose({ kind: "character", id: character.id })}
                  disabled={saving}
                  aria-pressed={selectedId === character.id}
                  title={character.name}
                  className="aspect-square overflow-hidden rounded border-2 border-transparent hover:bg-subtle aria-pressed:border-primary aria-pressed:bg-subtle disabled:opacity-60"
                >
                  <img src={getCharacterFaceIconUrl(character.id)} alt={character.name} loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {saving && <SiriusLoader locale={locale} compact label={t(locale, "account.saving")} />}
      {failed && <p role="alert" className="mt-4 text-caption text-error">{t(locale, "account.saveFailed")}</p>}
    </Modal>
  );
}
