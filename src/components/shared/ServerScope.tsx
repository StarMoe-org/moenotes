"use client";

import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { t } from "@/i18n";
import { entityServer } from "@/lib/servers/facets";
import { ContentServerProvider } from "@/lib/servers/use-content-server";

interface Props {
  locale: AppLocale;
  servers: readonly GameServer[];
  server: GameServer;
  entityServers?: readonly GameServer[];
  children: ReactNode;
}

export default function ServerScope({ locale, servers, server, entityServers, children }: Props) {
  const source = entityServers ? entityServer({ servers: entityServers }, server) : server;
  return (
    <ContentServerProvider server={source} servers={servers}>
      {source !== server && (
        <p className="mb-2 text-sm text-muted" role="status">
          {t(locale, "gameServer.notOnServer", { server: t(locale, `gameServer.names.${server}`), source: t(locale, `gameServer.names.${source}`) })}
        </p>
      )}
      {children}
    </ContentServerProvider>
  );
}
