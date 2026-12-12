import { useEffect, useRef, useState } from "react";
import type { GameServer } from "@/config/game-api";
import type { AppLocale } from "@/config/locales";
import { resolveGameServer } from "@/lib/game-api/server";
import { useSettings } from "@/lib/settings/use-settings";

export function useGameServer(locale: AppLocale, requested?: () => GameServer | null): GameServer | null {
  const { settings } = useSettings();
  const [server, setServer] = useState<GameServer | null>(null);
  const previous = useRef<string | null>(null);

  useEffect(() => {
    const key = `${locale}:${settings.gameServer}`;
    if (previous.current === key) return;
    const linked = previous.current === null ? requested?.() : null;
    previous.current = key;
    setServer(linked ?? resolveGameServer(settings.gameServer, locale));
  }, [locale, settings.gameServer, requested]);

  return server;
}
