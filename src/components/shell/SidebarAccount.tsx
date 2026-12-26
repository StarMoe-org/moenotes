"use client";

import { useEffect, useState } from "react";
import ButtonBase from "@mui/material/ButtonBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { accountApi, accountLoginUrl } from "@/config/account";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import AccountAvatar from "@/components/account/AccountAvatar";
import { Icon } from "@/components/shared/icons";
import { accountAvatarUrl } from "@/lib/account/avatar-url";
import { preserveSaveLinkLoginReturn } from "@/lib/account/save-link";
import { getRoutePathById } from "@/lib/route/registry";
import { useAccount } from "@/lib/account/use-account";

interface Props {
  locale: AppLocale;
  pathname: string;
  onNavigate?: () => void;
}

// Both rows render on the server so the cached account can be shown before hydration.
export default function SidebarAccount({ locale, pathname, onNavigate }: Props) {
  const account = useAccount();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [loginHref, setLoginHref] = useState(() => accountLoginUrl(locale, pathname));
  const signedIn = account?.status === "signed-in";
  const displayName = signedIn ? account.user.name ?? account.user.username ?? t(locale, "account.passport") : "";
  const open = Boolean(anchor);

  useEffect(() => {
    // The server cannot see the account page's ?saveLink marker; resolve it after hydration so
    // signing in from the sidebar also returns to the pending one-time binding.
    setLoginHref(accountLoginUrl(locale, preserveSaveLinkLoginReturn(pathname)));
  }, [locale, pathname]);

  if (account?.status === "unavailable") return null;

  return (
    <div className="mn-sidebar-account shrink-0 border-t border-divider">
      <a href={loginHref} className="mn-account-signin interactive flex h-14 items-center gap-4 px-4 text-label text-ink">
        <Icon name="user" />
        <span className="truncate">{t(locale, "account.signIn")}</span>
      </a>
      <div className="mn-account-user" {...(signedIn ? { "data-account-resolved": "" } : {})}>
        <ButtonBase
          onClick={signedIn ? (event) => setAnchor(event.currentTarget) : undefined}
          aria-haspopup={signedIn ? "menu" : undefined}
          aria-expanded={signedIn ? open : undefined}
          aria-label={signedIn ? t(locale, "account.menu") : undefined}
          disabled={!signedIn}
          className="interactive flex h-14 w-full items-center !justify-start gap-3 !px-4 !text-left"
        >
          {signedIn ? (
            <AccountAvatar url={accountAvatarUrl(account.user)} name={displayName} className="h-10 w-10 rounded-full text-sm" />
          ) : (
            <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-divider bg-track text-label text-ink">
              <span className="mn-account-initial" aria-hidden="true" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="mn-account-name block truncate text-label text-ink">{signedIn ? displayName : null}</span>
            <span className="block truncate text-caption text-muted">{t(locale, "account.passport")}</span>
          </span>
          <Icon name="chevronUp" className={`h-5 w-5 shrink-0 text-muted ${open ? "" : "rotate-180"}`} />
        </ButtonBase>
        {signedIn && (
          <Menu
            anchorEl={anchor}
            open={open}
            onClose={() => setAnchor(null)}
            anchorOrigin={{ vertical: "top", horizontal: "left" }}
            transformOrigin={{ vertical: "bottom", horizontal: "left" }}
          >
            <MenuItem
              component="a"
              href={localizePath(getRoutePathById("account"), locale)}
              onClick={() => { setAnchor(null); onNavigate?.(); }}
            >
              <Icon name="user" />
              {t(locale, "account.manage")}
            </MenuItem>
            <form method="post" action={accountApi.logout}>
              <MenuItem component="button" type="submit" className="!w-full">
                <Icon name="logout" />
                {t(locale, "account.signOut")}
              </MenuItem>
            </form>
          </Menu>
        )}
      </div>
    </div>
  );
}
