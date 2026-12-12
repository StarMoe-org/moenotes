"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import ServerScope from "@/components/shared/ServerScope";
import DetailHero from "@/components/shared/DetailHero";
import { DetailRow } from "@/components/shared/DetailRows";
import ServerSchedules from "@/components/shared/ServerSchedules";
import TimesNote from "@/components/shared/TimesNote";
import { moveReleaseUrls } from "@/lib/assets/release";
import { entityServer, valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useContentServer } from "@/lib/servers/use-content-server";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import BannerImage from "@/components/shared/BannerImage";
import RewardChip from "@/components/shared/RewardChip";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import { rewardBannerCrop } from "@/components/rewards/RewardsExplorer";
import type { LoginBonusDetail, MissionGroupDetail, MissionViewModel, MonthlyPassDetail, RewardEntryDetail, SeasonPassDetail } from "@/lib/rewards/data";
import { getRoutePathById } from "@/lib/route/registry";
import { formatScheduleRange } from "@/lib/schedule";
import { useNow } from "@/lib/schedule/use-now";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import SpoilerNotice from "@/components/shared/SpoilerNotice";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  entry: ServerFacetedValue<RewardEntryDetail> | null;
  servers: GameServer[];
}

const panelHeader = "flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2 py-2 sm:px-4";
const panelTitle = "text-subtitle text-ink";

export default function RewardDetail({ locale, entry: faceted, servers }: Props) {
  const server = useContentServer(locale, servers);
  const entry = useMemo(() => faceted && moveReleaseUrls(valueForServer(faceted, server), entityServer(faceted, server)), [faceted, server]);
  // The hero carries the server switch beside the name, so the scope leaves its own out.
  return (
    <ServerScope locale={locale} servers={servers} server={server} entityServers={faceted?.servers ?? []}>
      <RewardDetailView
        locale={locale}
        entry={entry}
        schedules={faceted && <ServerSchedules locale={locale} faceted={faceted} servers={servers} alwaysLabel={t(locale, "rewards.alwaysOpen")} />}
      />
    </ServerScope>
  );
}

function RewardDetailView({ locale, entry, schedules }: { locale: AppLocale; entry: RewardEntryDetail | null; schedules: ReactNode }) {
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const { showSpoiler } = useSpoiler();
  const isUnreleased = Boolean(entry?.startAt && isSpoiler(entry.startAt, now));

  if (!entry) return <NotFound locale={locale} />;
  if (!showSpoiler && isUnreleased) return <SpoilerNotice locale={locale} />;

  const schedule = formatScheduleRange(entry.startAt, entry.endAt, locale, timeZone) || t(locale, "rewards.alwaysOpen");
  const facts: Array<[string, ReactNode]> = [
    [t(locale, "rewards.kind"), t(locale, `rewards.kinds.${entry.kind}`)],
    [t(locale, "rewards.period"), <span className="tabular-nums">{schedule}</span>],
    ...entryFacts(entry, locale),
  ];

  return (
    <div className="w-full space-y-4">
      <DetailHero title={entry.title} eyebrow={<ScheduleBadge locale={locale} startAt={entry.startAt} endAt={entry.endAt} now={now} />}>
        {(entry.kind === "seasonPass" || entry.kind === "monthlyPass") && entry.description && <p className="mt-1 max-w-[60ch] whitespace-pre-line text-sm text-muted">{entry.description}</p>}
      </DetailHero>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)] lg:items-start">
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24">
          <div className="paper overflow-hidden">
            <BannerImage eager src={entry.bannerUrl} alt={entry.title} fallback={entry.title} imageClassName={rewardBannerCrop(entry.kind)} />
            <dl className="divide-y divide-divider px-2 sm:px-4">
              {facts.map(([label, value]) => <DetailRow key={label} label={label} value={value} />)}
            </dl>
            <TimesNote locale={locale} value={entry.startAt || entry.endAt} timeZone={timeZone} className="px-2 pb-2 sm:px-4 text-caption text-muted" />
            <div className="px-2 pb-2 sm:px-4 empty:hidden">{schedules}</div>
          </div>
        </aside>

        <section className="min-w-0 flex-1 space-y-4">
          {entry.kind === "seasonPass" && <SeasonPassView entry={entry} locale={locale} />}
          {entry.kind === "loginBonus" && <LoginBonusView entry={entry} locale={locale} />}
          {entry.kind === "mission" && <MissionGroupView entry={entry} locale={locale} />}
          {entry.kind === "monthlyPass" && <MonthlyPassView entry={entry} locale={locale} />}
          <div className="flex justify-start">
            <a href={localizePath(getRoutePathById("rewards"), locale)} className="button button-secondary">
              {t(locale, "rewards.backToList")}
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}

function entryFacts(entry: RewardEntryDetail, locale: AppLocale): Array<[string, ReactNode]> {
  if (entry.kind === "seasonPass") {
    const last = entry.levels[entry.levels.length - 1];
    return last ? [
      [t(locale, "rewards.maxLevel"), t(locale, "rewards.levelValue", { level: last.level })],
      [t(locale, "rewards.totalPoints"), <span className="font-mono tabular-nums">{last.point.toLocaleString(locale)}</span>],
    ] : [];
  }
  if (entry.kind === "loginBonus") {
    const days = entry.sheets.reduce((sum, sheet) => sum + sheet.days.length, 0);
    return [[t(locale, "rewards.dayCount"), t(locale, entry.isLoop ? "rewards.loopDays" : "rewards.days", { count: days })]];
  }
  if (entry.kind === "monthlyPass") {
    const yes = t(locale, "rewards.monthlyPass.yes");
    const no = t(locale, "rewards.monthlyPass.no");
    return [
      [t(locale, "rewards.monthlyPass.expireDays"), t(locale, "rewards.days", { count: entry.expireDays })],
      [t(locale, "rewards.monthlyPass.liveSkip"), entry.addLiveSkip > 0 ? t(locale, "rewards.monthlyPass.perDay", { count: entry.addLiveSkip }) : no],
      [t(locale, "rewards.monthlyPass.consumeAll"), entry.addConsumeAllUsageCount > 0 ? t(locale, "rewards.monthlyPass.perDay", { count: entry.addConsumeAllUsageCount }) : no],
      [t(locale, "rewards.monthlyPass.skipAd"), entry.canSkipAd ? yes : no],
    ];
  }
  const missions = entry.days.reduce((sum, day) => sum + day.missions.length, 0);
  return [[t(locale, "rewards.missions"), t(locale, "rewards.missionCount", { count: missions })]];
}

function Panel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="paper overflow-hidden">
      <div className={panelHeader}><h3 className={panelTitle}>{title}</h3>{actions}</div>
      <div className="p-2 sm:p-4">{children}</div>
    </div>
  );
}

function Segmented<T extends string | number>({ label, options, value, onChange, format }: { label: string; options: T[]; value: T; onChange: (value: T) => void; format: (value: T) => string }) {
  return (
    <div className="toggle-group" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          aria-pressed={value === option}
          className="toggle-button"
        >
          {format(option)}
        </button>
      ))}
    </div>
  );
}

function RewardList({ rewards, locale }: { rewards: MissionViewModel["rewards"]; locale: AppLocale }) {
  if (rewards.length === 0) return <span className="text-caption text-muted">—</span>;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {rewards.map((reward, index) => <RewardChip key={`${reward.kind}:${reward.id}:${index}`} reward={reward} locale={locale} />)}
    </div>
  );
}

function SeasonPassView({ entry, locale }: { entry: SeasonPassDetail; locale: AppLocale }) {
  const categories = entry.missionGroups.map((group) => group.category);
  const [category, setCategory] = useState(categories[0] ?? "daily");
  const missions = entry.missionGroups.find((group) => group.category === category)?.missions ?? [];

  return (
    <>
      <Panel title={t(locale, "rewards.levelRewards")}>
        <div className="hidden grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1fr)] gap-4 border-b border-divider pb-2 text-caption text-muted md:grid">
          <span>{t(locale, "rewards.level")}</span>
          <span>{t(locale, "rewards.free")}</span>
          <span className="text-primary">{t(locale, "rewards.premium")}</span>
        </div>
        <ol className="divide-y divide-divider">
          {entry.levels.map((level) => (
            <li key={level.level} className={`grid gap-2 py-2 md:grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,1fr)] md:gap-4 ${level.featured ? "bg-primary-light" : ""}`}>
              <div className="flex items-baseline gap-2 md:flex-col md:gap-0.5">
                <span className="font-mono text-subtitle tabular-nums text-ink">{t(locale, "rewards.levelValue", { level: level.level })}</span>
                <span className="font-mono text-caption tabular-nums text-muted">{t(locale, "rewards.points", { count: level.point.toLocaleString(locale) })}</span>
                {level.featured && <span className="text-caption text-primary">{t(locale, "rewards.featured")}</span>}
              </div>
              <div className="min-w-0">
                <span className="mb-1 block text-caption text-muted md:hidden">{t(locale, "rewards.free")}</span>
                <RewardList rewards={level.free} locale={locale} />
              </div>
              <div className="min-w-0">
                <span className="mb-1 block text-caption text-primary md:hidden">{t(locale, "rewards.premium")}</span>
                <RewardList rewards={level.premium} locale={locale} />
              </div>
            </li>
          ))}
        </ol>
      </Panel>

      {entry.missionGroups.length > 0 && (
        <Panel
          title={t(locale, "rewards.missions")}
          actions={categories.length > 1 && (
            <Segmented label={t(locale, "rewards.missionCategory")} options={categories} value={category} onChange={setCategory} format={(value) => t(locale, `rewards.missionCategories.${value}`)} />
          )}
        >
          <MissionList missions={missions} locale={locale} />
        </Panel>
      )}
    </>
  );
}

function MissionList({ missions, locale }: { missions: MissionViewModel[]; locale: AppLocale }) {
  return (
    <ol className="divide-y divide-divider">
      {missions.map((mission) => (
        <li key={mission.id} className="grid gap-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:items-center sm:gap-4">
          <p className="min-w-0 whitespace-pre-line text-sm leading-6 text-ink">{mission.description}</p>
          <div className="min-w-0 sm:justify-self-end">
            {mission.points > 0
              ? <span className="font-mono text-caption tabular-nums text-primary">{t(locale, "rewards.missionPoints", { count: mission.points })}</span>
              : <RewardList rewards={mission.rewards} locale={locale} />}
          </div>
        </li>
      ))}
    </ol>
  );
}

function LoginBonusView({ entry, locale }: { entry: LoginBonusDetail; locale: AppLocale }) {
  return (
    <>
      {entry.sheets.map((sheet) => (
        <Panel key={sheet.sheet} title={entry.sheets.length > 1 ? t(locale, "rewards.sheet", { sheet: sheet.sheet }) : t(locale, "rewards.dailyRewards")}>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-x-4">
            {sheet.days.map((day) => (
              <li key={day.day} className={`flex min-w-0 flex-col gap-1 border-b py-2 ${day.decorated ? "border-primary bg-primary-light" : "border-divider"}`}>
                <span className={`text-caption ${day.decorated ? "text-primary" : "text-muted"}`}>{t(locale, "rewards.day", { day: day.day })}</span>
                <RewardList rewards={day.rewards} locale={locale} />
              </li>
            ))}
          </ol>
        </Panel>
      ))}
    </>
  );
}

function MissionGroupView({ entry, locale }: { entry: MissionGroupDetail; locale: AppLocale }) {
  const days = entry.days.map((day) => day.day);
  const [day, setDay] = useState(days[0] ?? 1);
  const missions = entry.days.find((item) => item.day === day)?.missions ?? [];

  return (
    <>
      <Panel
        title={t(locale, "rewards.missions")}
        actions={days.length > 1 && <Segmented label={t(locale, "rewards.dayTabs")} options={days} value={day} onChange={setDay} format={(value) => t(locale, "rewards.day", { day: value })} />}
      >
        <MissionList missions={missions} locale={locale} />
      </Panel>
      {entry.completeRewards.length > 0 && (
        <Panel title={t(locale, "rewards.completeRewards")}>
          <RewardList rewards={entry.completeRewards} locale={locale} />
        </Panel>
      )}
    </>
  );
}

function foldDays(days: MonthlyPassDetail["dailyRewards"]): Array<{ from: number; to: number; rewards: MonthlyPassDetail["dailyRewards"][number]["rewards"] }> {
  const ranges: Array<{ from: number; to: number; rewards: MonthlyPassDetail["dailyRewards"][number]["rewards"]; key: string }> = [];
  for (const day of days) {
    const key = JSON.stringify(day.rewards.map((reward) => [reward.kind, reward.id, reward.count]));
    const last = ranges[ranges.length - 1];
    if (last && last.key === key && last.to === day.day - 1) last.to = day.day;
    else ranges.push({ from: day.day, to: day.day, rewards: day.rewards, key });
  }
  return ranges.map(({ from, to, rewards }) => ({ from, to, rewards }));
}

function MonthlyPassView({ entry, locale }: { entry: MonthlyPassDetail; locale: AppLocale }) {
  const ranges = foldDays(entry.dailyRewards);
  return (
    <>
      {entry.firstTimeRewards.length > 0 && (
        <Panel title={t(locale, "rewards.monthlyPass.firstTime")}>
          <RewardList rewards={entry.firstTimeRewards} locale={locale} />
        </Panel>
      )}
      {ranges.length > 0 && (
        <Panel title={t(locale, "rewards.dailyRewards")}>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-x-4">
            {ranges.map((range) => (
              <li key={range.from} className="flex min-w-0 flex-col gap-1 border-b border-divider py-2">
                <span className="text-caption text-muted">
                  {range.from === range.to ? t(locale, "rewards.day", { day: range.from }) : t(locale, "rewards.monthlyPass.dayRange", { from: range.from, to: range.to })}
                </span>
                <RewardList rewards={range.rewards} locale={locale} />
              </li>
            ))}
          </ol>
        </Panel>
      )}
      {entry.continuationRewards.length > 0 && (
        <Panel title={t(locale, "rewards.monthlyPass.continuation")}>
          <ol className="divide-y divide-divider">
            {entry.continuationRewards.map((step) => (
              <li key={step.purchaseCount} className="grid gap-3 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center">
                <span className="text-label text-ink">{t(locale, "rewards.monthlyPass.purchase", { count: step.purchaseCount })}</span>
                <RewardList rewards={step.rewards} locale={locale} />
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </>
  );
}

function NotFound({ locale }: { locale: AppLocale }) {
  return (
    <div className="paper p-4 text-center sm:p-6">
      <h1 className="text-subtitle text-ink">{t(locale, "rewards.notFoundTitle")}</h1>
      <a href={localizePath(getRoutePathById("rewards"), locale)} className="button button-secondary mt-4">
        {t(locale, "rewards.backToList")}
      </a>
    </div>
  );
}
