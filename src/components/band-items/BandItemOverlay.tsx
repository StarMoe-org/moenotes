"use client";

import { useEffect, useState } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import DetailOverlay from "@/components/shared/DetailOverlay";
import { t } from "@/i18n";
import { getBandItemIconUrl } from "@/lib/band-items/assets";
import { resolveBandItemUpgradeSteps, type BandItemUpgradeStep, type BandItemViewModel } from "@/lib/band-items/data";
import { loadBandItemUpgrades } from "@/lib/band-items/upgrades-client";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import BandItemUpgradeTable from "./BandItemUpgradeTable";

interface Props {
  locale: AppLocale;
  server: GameServer;
  item: BandItemViewModel | null;
  onClose: () => void;
}

type UpgradeState = { status: "loading" } | { status: "ready"; steps: BandItemUpgradeStep[] };

export default function BandItemOverlay({ locale, server, item, onClose }: Props) {
  const assetUrl = useAssetUrl();
  const [upgrades, setUpgrades] = useState<UpgradeState>({ status: "loading" });
  const [artFailed, setArtFailed] = useState(false);

  const resourceGroupId = item?.resourceGroupId;
  useEffect(() => {
    if (resourceGroupId === undefined) return;
    let cancelled = false;
    setUpgrades({ status: "loading" });
    void loadBandItemUpgrades().then((payload) => {
      if (cancelled) return;
      setUpgrades({ status: "ready", steps: payload ? resolveBandItemUpgradeSteps(payload, server, resourceGroupId, locale) : [] });
    });
    return () => { cancelled = true; };
  }, [resourceGroupId, server, locale]);

  const itemId = item?.id;
  useEffect(() => setArtFailed(false), [itemId]);

  const artUrl = item ? assetUrl(getBandItemIconUrl(item, locale)) : "";

  return (
    <DetailOverlay locale={locale} open={item !== null} onClose={onClose} title={item?.name} closeLabel={t(locale, "bandItems.overlayClose")} size="lg">
      {item ? (
        <div className="grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
          <div className="flex justify-center sm:block">
            {artUrl && !artFailed ? (
              <img
                src={artUrl}
                alt={item.name}
                width={270}
                height={516}
                className="h-32 w-auto object-contain sm:h-auto sm:w-full"
                onError={() => setArtFailed(true)}
              />
            ) : null}
          </div>
          <div className="min-w-0">
            <p className="text-caption text-muted">{item.bandName}</p>
            <p className="mt-1 text-caption text-muted">
              {t(locale, "bandItems.maxLevel", { level: item.maxLevel })}
            </p>
            <h3 className="mt-3 border-t border-divider pt-2 text-label">
              {t(locale, "bandItems.upgradeTitle")}
            </h3>
            <div className="mt-1" aria-busy={upgrades.status === "loading"}>
              {upgrades.status === "loading" ? (
                <p className="text-sm text-muted">{t(locale, "bandItems.upgradeLoading")}</p>
              ) : (
                <BandItemUpgradeTable locale={locale} steps={upgrades.steps} maxLevel={item.maxLevel} />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </DetailOverlay>
  );
}
