"use client";

import { useMemo } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import BandLogo from "@/components/shared/BandLogo";
import ScheduleCountdown from "@/components/shared/ScheduleCountdown";
import ServerAvailabilityBadge from "@/components/shared/ServerAvailabilityBadge";
import ServerScope from "@/components/shared/ServerScope";
import TimesNote from "@/components/shared/TimesNote";
import { t } from "@/i18n";
import { realLiveStatus, type RealLiveStatus, type RealLiveViewModel } from "@/lib/real-lives/data";
import { compareByStartDesc, formatMasterDate } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import type { ServerFaceted } from "@/lib/servers/facets";
import { useServerList } from "@/lib/servers/use-content-server";
import { isSpoiler, useSpoilerSetting } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  lives: ServerFaceted<RealLiveViewModel>[];
  servers: GameServer[];
}

const toneByStatus: Record<RealLiveStatus, string> = {
  ongoing: "bg-primary-light text-primary-text",
  ready: "bg-success-light text-success-text",
  upcoming: "bg-category1-light text-muted",
  permanent: "bg-track text-muted",
  ended: "bg-track text-muted",
};

export default function RealLivesView({ locale, servers, lives: initialLives }: Props) {
  const { server, items: lives } = useServerList(locale, servers, initialLives);
  const { showSpoiler, now } = useSpoilerSetting();
  const timeZone = useDisplayTimeZone();
  const visibleLives = useMemo(() => {
    const list = showSpoiler ? lives : lives.filter((live) => !isSpoiler(live.startAt, now));
    return [...list].sort(compareByStartDesc);
  }, [lives, showSpoiler, now]);
  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      {visibleLives.length === 0 ? (
        <p className="paper p-4 text-center text-sm text-muted">{t(locale, "realLives.empty")}</p>
      ) : (
        <>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-2">
            {visibleLives.map((live) => {
              const status = now === null ? null : realLiveStatus(live, now);
              const names = live.bands.map((band) => band.name).filter(Boolean).join(" / ");
              return (
                <li key={live.id} className="paper flex min-w-0 flex-col gap-2 p-2 sm:p-4" aria-label={names || `#${live.id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    {status && status !== "ended" && (
                      <span className={`inline-flex items-center gap-1.5 rounded-[2px] px-2 py-1 text-caption ${toneByStatus[status]}`}>
                        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                        {t(locale, status === "ready" ? "realLives.ready" : `schedule.${status}`)}
                      </span>
                    )}
                    <ScheduleCountdown locale={locale} startAt={live.startAt} endAt={live.endAt} now={now} />
                    <ServerAvailabilityBadge locale={locale} entity={live} servers={servers} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {live.bands.map((band) => (
                      <span key={band.id} className="[&_img]:h-8 [&_img]:max-w-[120px]"><BandLogo bandId={band.id} bandName={band.name} locale={locale} /></span>
                    ))}
                  </div>
                  {names && <h2 className="text-subtitle text-ink">{names}</h2>}
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-sm">
                    <dt className="font-medium text-muted">{t(locale, "realLives.readyAt")}</dt>
                    <dd className="tabular-nums text-ink">{formatMasterDate(live.readyAt, locale, true, timeZone) || "—"}</dd>
                    <dt className="font-medium text-muted">{t(locale, "realLives.startAt")}</dt>
                    <dd className="tabular-nums font-medium text-ink">{formatMasterDate(live.startAt, locale, true, timeZone) || "—"}</dd>
                    <dt className="font-medium text-muted">{t(locale, "realLives.endAt")}</dt>
                    <dd className="tabular-nums text-ink">{formatMasterDate(live.endAt, locale, true, timeZone) || "—"}</dd>
                  </dl>
                </li>
              );
            })}
          </ol>
          <TimesNote locale={locale} value={visibleLives[0]?.startAt ?? ""} timeZone={timeZone} className="mt-4 text-caption text-muted" />
        </>
      )}
    </ServerScope>
  );
}
