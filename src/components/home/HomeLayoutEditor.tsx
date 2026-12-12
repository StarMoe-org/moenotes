"use client";

import { createContext, useEffect, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { Icon } from "@/components/shared/icons";
import Modal from "@/components/shared/Modal";
import ServerScope from "@/components/shared/ServerScope";
import { t } from "@/i18n";
import {
  HOME_LAYOUT_CHANGED_EVENT,
  applyHomeLayout,
  defaultHomeLayout,
  homeModuleRows,
  isDefaultHomeLayout,
  moveHomeModule,
  readHomeLayout,
  saveHomeLayout,
  toggleHomeModule,
  type HomeLayout,
  type HomeModuleId,
} from "@/lib/home/layout";
import { useContentServer } from "@/lib/servers/use-content-server";

export const CompactHomeRewards = createContext(false);

interface Props {
  locale: AppLocale;
  servers: readonly GameServer[];
  announcement: ReactNode;
  modules: Record<HomeModuleId, ReactNode>;
}

export default function HomeLayoutEditor({ locale, servers, announcement, modules }: Props) {
  const server = useContentServer(locale, servers);
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<HomeLayout>(defaultHomeLayout);

  useEffect(() => {
    const stored = readHomeLayout();
    setLayout(stored);
    applyHomeLayout(stored);
    const sync = (event: Event) => setLayout((event as CustomEvent<HomeLayout>).detail);
    window.addEventListener(HOME_LAYOUT_CHANGED_EVENT, sync);
    return () => window.removeEventListener(HOME_LAYOUT_CHANGED_EVENT, sync);
  }, []);

  const available = layout.order.filter((id) => modules[id] != null);
  const rows = homeModuleRows(available.filter((id) => !layout.hidden.includes(id)));
  const compactRewards = rows.some((row) => row.length === 2 && row.includes("birthdays") && row.includes("rewards"));
  const canReset = !isDefaultHomeLayout(layout);
  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <div className="mb-3 flex items-start justify-end gap-2 border-b border-divider pb-2">
        {announcement}
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={t(locale, "home.layout.customize")} className="button button-flat shrink-0 max-sm:min-w-10">
          <Icon name="tune" />
          <span className="hidden sm:inline">{t(locale, "home.layout.customize")}</span>
        </button>
      </div>
      <CompactHomeRewards value={compactRewards}>
        <div className="@container/home">
          <div className="grid grid-cols-1 items-start gap-4 md:gap-6 @min-[46rem]/home:grid-cols-2" data-density-section="">
            {rows.flatMap((row) => row.map((id) => {
              const span = row.length === 1 ? "col-span-full" : row.length === 3 && id === "rewards" ? "@min-[46rem]/home:row-span-2" : "";
              return (
                <div key={id} data-home-module={id} className={`min-w-0 empty:hidden ${span}`}>
                  {modules[id]}
                </div>
              );
            }))}
          </div>
        </div>
      </CompactHomeRewards>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={t(locale, "home.layout.title")} closeLabel={t(locale, "actions.close")} size="sm">
        <ol className="divide-y divide-divider">
          {available.map((id, index) => {
            const name = t(locale, `home.layout.modules.${id}`);
            const hidden = layout.hidden.includes(id);
            return (
              <li key={id} className="flex min-h-12 items-center gap-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                  <input type="checkbox" checked={!hidden} onChange={() => saveHomeLayout(toggleHomeModule(layout, id))} className="checkbox" />
                  <span className={`text-sm ${hidden ? "text-muted line-through" : "text-ink"}`}>{name}</span>
                </label>
                <button
                  type="button"
                  className="icon-button"
                  disabled={index === 0}
                  onClick={() => saveHomeLayout(moveHomeModule(layout, id, -1, available))}
                  aria-label={t(locale, "home.layout.moveUp", { name })}
                >
                  <Icon name="chevronUp" />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  disabled={index === available.length - 1}
                  onClick={() => saveHomeLayout(moveHomeModule(layout, id, 1, available))}
                  aria-label={t(locale, "home.layout.moveDown", { name })}
                >
                  <Icon name="chevronDown" />
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            aria-disabled={!canReset}
            onClick={() => canReset && saveHomeLayout(defaultHomeLayout())}
            className="button button-flat"
          >
            {t(locale, "home.layout.reset")}
          </button>
        </div>
      </Modal>
    </ServerScope>
  );
}
