"use client";

import { useEffect, useMemo, useState } from "react";
import PlayerProfileCard from "@/components/account/PlayerProfileCard";
import ShareImageButton from "@/components/account/ShareImageButton";
import SiriusLoader from "@/components/shared/SiriusLoader";
import type { AppLocale } from "@/config/locales";
import { parsePlayerPagePath } from "@/config/players";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { GameAccountRequestError, loadPublicProfile } from "@/lib/account/game-accounts";
import type { PlayerRanks, PlayerSnapshot } from "@/lib/account/player-profile";
import type { ProfileCardInfo } from "@/lib/account/profile-cards";
import { getRoutePathById } from "@/lib/route/registry";
import { accountButton, accountSection } from "./ui-styles";

interface Props {
  locale: AppLocale;
  cards: ProfileCardInfo[];
  playerRanks?: PlayerRanks | undefined;
}

type PageState =
  | { status: "loading" }
  | { status: "ready"; snapshot: PlayerSnapshot }
  | { status: "invalid" | "not-found" | "unavailable" };

const errorKeys = { invalid: "player.invalid", "not-found": "player.notFound", unavailable: "player.unavailable" };

export default function PlayerPageView({ locale, cards, playerRanks }: Props) {
  const cardMap = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const [state, setState] = useState<PageState>({ status: "loading" });

  useEffect(() => {
    const player = parsePlayerPagePath(window.location.pathname);
    if (!player) {
      setState({ status: "invalid" });
      return;
    }
    let active = true;
    loadPublicProfile(player.server, player.profileId)
      .then((snapshot) => {
        if (!active) return;
        setState({ status: "ready", snapshot });
        if (snapshot.name) document.title = `${t(locale, "player.documentTitle", { name: snapshot.name })} | ${document.title}`;
      })
      .catch((error: unknown) => {
        if (!active) return;
        const missing = error instanceof GameAccountRequestError && (error.code === "not_found" || error.code === "player_not_found");
        setState({ status: missing ? "not-found" : "unavailable" });
      });
    return () => {
      active = false;
    };
  }, [locale]);

  return (
    <article className={`${accountSection} max-w-4xl`}>
      {state.status === "ready" ? (
        <PlayerProfileCard locale={locale} snapshot={state.snapshot} cards={cardMap} playerRanks={playerRanks} />
      ) : state.status === "loading" ? (
        <SiriusLoader locale={locale} compact label={t(locale, "player.loading")} />
      ) : (
        <p role="status" className="text-sm text-muted">{t(locale, errorKeys[state.status])}</p>
      )}
      <footer className="mt-4 flex flex-wrap items-center gap-2 border-t border-divider pt-2">
        {state.status === "ready" && (
          <>
            <span className="mr-auto text-caption text-primary">{t(locale, "player.verified")}</span>
            <ShareImageButton locale={locale} snapshot={state.snapshot} cards={cardMap} playerRanks={playerRanks} isPublic />
          </>
        )}
        <a href={localizePath(getRoutePathById("account"), locale)} className={accountButton}>{t(locale, "player.ctaButton")}</a>
      </footer>
    </article>
  );
}
