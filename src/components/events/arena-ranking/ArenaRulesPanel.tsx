"use client";

import { useMemo } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import {
  buildArenaDeckQuery,
  selectActiveLeagueRuleIndex,
  type ArenaLeagueViewModel,
  type ArenaRuleViewModel,
} from "@/lib/arena/data";
import { getCardTypeIconUrl, type CardType } from "@/lib/cards/assets";
import { getRoutePathById } from "@/lib/route/registry";
import { formatScheduleRange, scheduleStatus } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";

interface Props {
  locale: AppLocale;
  league: ArenaLeagueViewModel;
  assetUrl: (url: string | undefined | null) => string;
}

function isCardType(value: number): value is CardType {
  return value >= 1 && value <= 5;
}

export default function ArenaRulesPanel({ locale, league, assetUrl }: Props) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const liveIndex = useMemo(() => selectActiveLeagueRuleIndex(league.rules, now), [league.rules, now]);
  const rule: ArenaRuleViewModel | null = league.rules[liveIndex] ?? league.rules[0] ?? null;
  const isLive = rule !== null && now !== null && scheduleStatus(rule.startAt, rule.endAt, now) === "ongoing";
  const deckBase = localizePath(getRoutePathById("deck"), locale);
  const deckHref = rule
    ? `${deckBase}?${buildArenaDeckQuery({ leagueId: league.id, bandId: league.bandId, rule, isLiveRule: isLive })}`
    : null;
  const musicBase = getRoutePathById("music");

  return (
    <div className="space-y-4">
      <section aria-labelledby="arena-rules-title">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 id="arena-rules-title" className="text-label text-ink">
            {t(locale, "arenaRanking.rules.title")}
          </h3>
          {deckHref && (
            <a href={deckHref} className="button button-secondary button-small shrink-0">
              {t(locale, isLive ? "arenaOverview.openDeck" : "arenaOverview.openDeckWeek")}
            </a>
          )}
        </div>

        {rule ? (
          <div className="space-y-2 rounded-[2px] border border-divider p-2">
            <div className="flex flex-wrap items-center gap-2">
              {liveIndex >= 0 && (
                <span className="text-caption text-muted">
                  {t(locale, "arenaOverview.weekIndex", { n: liveIndex + 1 })}
                </span>
              )}
              {isLive && <span className="text-caption text-primary">{t(locale, "arenaOverview.liveWeek")}</span>}
            </div>
            <p className="text-caption tabular-nums text-muted">
              {formatScheduleRange(rule.startAt, rule.endAt, locale, timeZone)}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex min-w-0 items-center justify-between py-1">
                <span className="text-caption text-muted">{t(locale, "arenaOverview.musicAttribute")}</span>
                <AttributePill locale={locale} musicType={rule.musicType} />
              </div>
              <div className="flex min-w-0 items-center justify-between gap-1.5 py-1">
                <span className="shrink-0 text-caption text-muted">{t(locale, "arenaOverview.missionsLabel")}</span>
                <div className="flex flex-wrap justify-end gap-1">
                  {rule.missions.map((mission, idx) => (
                    <MissionBadge key={idx} locale={locale} slot={idx + 1} mission={mission} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.rules.noRule")}</p>
        )}
      </section>

      <section aria-labelledby="arena-rules-songs-title">
        <h3 id="arena-rules-songs-title" className="mb-2 text-label text-ink">
          {t(locale, "arenaOverview.songPool", { count: league.songs.length })}
        </h3>
        {league.songs.length === 0 ? (
          <p className="px-2 py-4 text-center text-label text-muted">{t(locale, "arenaRanking.rules.noSongs")}</p>
        ) : (
          <ul className="divide-y divide-divider border-t border-divider">
            {league.songs.map((song) => (
              <li key={song.id}>
                <a
                  href={localizePath(`${musicBase}/${song.id}`, locale)}
                  className="flex min-h-10 min-w-0 items-center gap-2 py-1 text-caption text-ink hover:bg-subtle hover:text-primary"
                >
                  <img
                    src={assetUrl(song.jacketUrl)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-8 shrink-0 rounded-[2px] object-cover"
                  />
                  {isCardType(song.musicType) && (
                    <img src={getCardTypeIconUrl(song.musicType)} alt="" className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{song.title}</span>
                  {song.expertLevel !== null && (
                    <span className="shrink-0 font-mono text-caption text-muted">EX {song.expertLevel}</span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AttributePill({ locale, musicType, compact = false }: { locale: AppLocale; musicType: number; compact?: boolean }) {
  if (isCardType(musicType)) {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-ink">
        <img src={getCardTypeIconUrl(musicType)} alt="" className="h-4 w-4 shrink-0" />
        {!compact && <span>{t(locale, `cards.attributes.${musicType}`)}</span>}
      </span>
    );
  }
  const label = musicType === 99 ? t(locale, "arenaOverview.attributeAll") : t(locale, "arenaOverview.attributeDefault");
  return <span className="text-caption font-medium text-ink">{label}</span>;
}

function MissionBadge({ locale, slot, mission }: { locale: AppLocale; slot: number; mission: number }) {
  const tone =
    mission === 1
      ? "bg-primary-light text-primary-text"
      : mission === 2
        ? "bg-primary-light text-primary-text"
        : mission === 3
          ? "bg-tertiary-light text-tertiary-text"
          : "bg-hover text-muted";
  return (
    <span
      title={t(locale, "arenaOverview.missionSlot", { n: slot })}
      className={`rounded-[2px] px-1.5 py-0.5 font-mono text-caption ${tone}`}
    >
      {t(locale, `arenaOverview.missions.${mission}`)}
    </span>
  );
}
