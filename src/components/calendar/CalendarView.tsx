"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import BaseFilters, { CharacterFilter, FilterButton, FilterSection, toggleArrayItem } from "@/components/shared/BaseFilters";
import CharacterFace from "@/components/shared/CharacterFace";
import CollectionToolbar from "@/components/shared/CollectionToolbar";
import CollectionViewSwitch, { useCollectionView } from "@/components/shared/CollectionViewSwitch";
import { Icon } from "@/components/shared/icons";
import ServerScope from "@/components/shared/ServerScope";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import {
  CALENDAR_KINDS,
  calendarAgenda,
  calendarItems,
  filterCalendarItems,
  type CalendarBirthday,
  type CalendarData,
  type CalendarItem,
  type CalendarKind,
  type CalendarStatus,
} from "@/lib/calendar/data";
import {
  addCalendarDays,
  calendarDate,
  calendarDateUtc,
  calendarDayAt,
  chunkWeeks,
  daysInMonth,
  monthGrid,
  monthKey,
  monthOf,
  parseCalendarDate,
  parseMonthKey,
  shiftMonth,
  weekStartFor,
  weekdayOrder,
  type CalendarDate,
  type CalendarMonth,
} from "@/lib/calendar/model";
import { useQuickFilter } from "@/lib/filter/use-quick-filter";
import { entityLinkPath } from "@/lib/route/entity-link";
import { readQueryParam, replaceQueryParam } from "@/lib/route/url-state";
import { formatScheduleRange, MASTER_TIME_ZONE, utcOffsetLabel } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { valueForServer, type ServerFacetedValue } from "@/lib/servers/facets";
import { useContentServer } from "@/lib/servers/use-content-server";
import { isSpoiler, useSpoiler } from "@/lib/settings/spoiler";

interface Props {
  locale: AppLocale;
  data: ServerFacetedValue<CalendarData>;
  birthdays: CalendarBirthday[];
  servers: GameServer[];
  characters: Array<{ id: number; name: string }>;
  buildMonth: string;
}

const VIEWS = ["grid", "list"] as const;
const CHANGES = ["starts", "ends", "birthday"] as const;
const STATUSES = [...CHANGES, "ongoing"] as const;

export default function CalendarView({ locale, data, birthdays, servers, characters, buildMonth }: Props) {
  const server = useContentServer(locale, servers);
  const { entries } = valueForServer(data, server);
  const { now, showSpoiler } = useSpoiler();
  const timeZone = useDisplayTimeZone() ?? MASTER_TIME_ZONE;
  const today = now === null ? null : calendarDayAt(now, timeZone);
  const [view, setView] = useCollectionView("calendar", VIEWS, "grid", { syncUrl: false });
  const [pickedMonth, setPickedMonth] = useState<CalendarMonth | null>(null);
  const [pickedDay, setPickedDay] = useState<CalendarDate | null>(null);
  const [selectedKinds, setSelectedKinds] = useState<CalendarKind[]>([]);
  const [selectedCharacters, setSelectedCharacters] = useState<number[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const fromView = readQueryParam("view");
    const fromMonth = parseMonthKey(readQueryParam("month"));
    const fromDay = readQueryParam("day");
    const dayMonth = fromDay && parseCalendarDate(fromDay) ? parseMonthKey(fromDay.slice(0, 7)) : null;
    const hasDay = dayMonth && (!fromMonth || monthKey(fromMonth) === monthKey(dayMonth));
    setPickedDay(hasDay ? fromDay : null);
    setPickedMonth(fromMonth ?? dayMonth);
    if (fromView === "list") setView("list");
    else if (fromView === "month" || hasDay) setView("grid");
  }, [setView]);

  const month = pickedMonth ?? (today ? monthOf(today) : parseMonthKey(buildMonth)!);
  const first = calendarDate(month.year, month.month, 1);
  const last = calendarDate(month.year, month.month, daysInMonth(month));
  const selectMonth = (next: CalendarMonth | null, day: CalendarDate | null = null) => {
    setPickedMonth(next);
    setPickedDay(day);
    replaceQueryParam("month", next ? monthKey(next) : null);
    replaceQueryParam("day", day);
  };

  const allItems = useMemo(() => {
    const visible = showSpoiler ? entries : entries.filter((entry) => !isSpoiler(entry.startAt, now));
    return calendarItems(visible, birthdays, first, last, timeZone);
  }, [entries, showSpoiler, now, birthdays, first, last, timeZone]);
  const items = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const filtered = filterCalendarItems(allItems, { kinds: selectedKinds, characterIds: selectedCharacters });
    return needle ? filtered.filter((item) => item.title.toLocaleLowerCase().includes(needle)) : filtered;
  }, [allItems, selectedKinds, selectedCharacters, query]);
  const selectedDay = pickedDay ?? (today && today >= first && today <= last ? today : items.find((item) => item.start >= first)?.start ?? first);
  const agenda = calendarAgenda(items, selectedDay);
  const hasFilters = selectedKinds.length > 0 || selectedCharacters.length > 0 || query.trim() !== "";
  const resetFilters = () => {
    setSelectedKinds([]);
    setSelectedCharacters([]);
    setQuery("");
  };
  const filterContent = (
    <BaseFilters
      locale={locale}
      variant="plain"
      searchValue={query}
      onSearchChange={setQuery}
      searchLabel={t(locale, "filter.search")}
      title={t(locale, "calendar.filterTitle")}
      resultCount={items.length}
      totalCount={allItems.length}
      hasActiveFilters={hasFilters}
      onReset={resetFilters}
      resetLabel={t(locale, "filter.reset")}
      expandLabel={t(locale, "filter.expand")}
    >
      <FilterSection title={t(locale, "calendar.kindFilter")}>
        <div className="flex flex-wrap gap-2">
          <FilterButton active={selectedKinds.length === 0} onClick={() => setSelectedKinds([])}>{t(locale, "search.kinds.all")}</FilterButton>
          {CALENDAR_KINDS.map((kind) => (
            <FilterButton key={kind} active={selectedKinds.includes(kind)} onClick={() => setSelectedKinds((current) => toggleArrayItem(current, kind))}>
              {t(locale, `calendar.kinds.${kind}`)}
            </FilterButton>
          ))}
        </div>
      </FilterSection>
      <CharacterFilter
        allLabel={t(locale, "search.kinds.all")}
        title={t(locale, "calendar.characterFilter")}
        characters={characters}
        selectedCharacters={selectedCharacters}
        onChange={setSelectedCharacters}
      />
    </BaseFilters>
  );
  useQuickFilter(t(locale, "calendar.filterTitle"), filterContent, [selectedKinds, selectedCharacters, query, items.length, allItems.length, locale, characters]);

  const monthTitle = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" }).format(calendarDateUtc(first));
  const dateFormat = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", weekday: "short", timeZone: "UTC" });
  const offset = utcOffsetLabel(calendarDateUtc(selectedDay), timeZone);
  const zoneLabel = t(locale, "calendar.timeZone", { zone: `${timeZone} (${offset})` });
  const navigation = (
    <>
      <div className="flex min-w-0 items-center gap-1">
        <button type="button" className="icon-button" aria-label={t(locale, "calendar.previousMonth")} onClick={() => selectMonth(shiftMonth(month, -1))} disabled={first === "1970-01-01"}>
          <Icon name="chevronLeft" />
        </button>
        <h2 className="text-subtitle text-ink" aria-live="polite">{monthTitle}</h2>
        <button type="button" className="icon-button" aria-label={t(locale, "calendar.nextMonth")} onClick={() => selectMonth(shiftMonth(month, 1))} disabled={last === "9999-12-31"}>
          <Icon name="chevronRight" />
        </button>
        <button type="button" className="button button-flat" onClick={() => selectMonth(null)}>{t(locale, "calendar.today")}</button>
      </div>
      <span className="text-caption text-muted" title={zoneLabel}>
        <span className="@4xl:hidden">{offset}</span>
        <span className="hidden @4xl:inline">{zoneLabel}</span>
      </span>
    </>
  );
  const emptyKey = items.length === 0
    ? hasFilters ? "calendar.emptyFiltered" : "calendar.empty"
    : hasFilters ? "calendar.emptyDayFiltered" : "calendar.emptyDay";
  const empty = (
    <div className="p-4 text-center text-sm text-muted" role="status">
      <p>{t(locale, emptyKey)}</p>
      {hasFilters && <button type="button" onClick={resetFilters} className="button button-flat mt-2">{t(locale, "calendar.resetFilters")}</button>}
    </div>
  );

  return (
    <ServerScope locale={locale} servers={servers} server={server}>
      <div className="@container min-w-0">
        <CollectionToolbar locale={locale} leading={navigation}>
          <CollectionViewSwitch
            locale={locale}
            views={VIEWS}
            value={view}
            onChange={(next) => {
              setView(next);
              replaceQueryParam("view", next === "list" ? "list" : "month");
            }}
            label={t(locale, "calendar.views.label")}
            labels={{ grid: t(locale, "calendar.views.month"), list: t(locale, "calendar.views.list") }}
          />
        </CollectionToolbar>
        {view === "grid" ? (
          <div className="grid min-w-0 items-start gap-2 @2xl:grid-cols-[clamp(21rem,44%,32rem)_minmax(0,1fr)] @2xl:gap-4">
            <MonthGrid
              locale={locale}
              month={month}
              monthTitle={monthTitle}
              items={items}
              today={today}
              selectedDay={selectedDay}
              onSelect={(day) => selectMonth(monthOf(day), day)}
            />
            <section className="paper min-w-0" aria-labelledby="calendar-day">
              <div className="border-b border-divider px-3 py-2" aria-live="polite" aria-atomic="true">
                <h3 id="calendar-day" className="text-subtitle">
                  {selectedDay === today && <span className="mr-2 text-primary">{t(locale, "calendar.today")}</span>}
                  <time dateTime={selectedDay}>{dateFormat.format(calendarDateUtc(selectedDay))}</time>
                </h3>
                {agenda.total > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted">
                    {CHANGES.filter(status => agenda.counts[status] > 0).map(status => (
                      <span key={status} className="inline-flex items-center gap-1">
                        <ChangeMark status={status} />
                        {statusLabel(locale, status)} <span className="text-label tabular-nums text-ink">{agenda.counts[status]}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {agenda.total === 0 && empty}
              {agenda.total > agenda.counts.ongoing && (
                <ul className="divide-y divide-divider">
                  {CHANGES.map(status => agenda.groups[status].map(item => (
                    <ItemRow key={item.id} locale={locale} item={item} status={status} timeZone={timeZone} />
                  )))}
                </ul>
              )}
              {agenda.counts.ongoing > 0 && (
                <details key={selectedDay} open={agenda.total === agenda.counts.ongoing || hasFilters} className="group border-t border-divider">
                  <summary className="interactive flex min-h-12 cursor-pointer items-center gap-2 px-3 text-label">
                    {statusLabel(locale, "ongoing")} <span className="text-muted">{agenda.counts.ongoing}</span>
                    <Icon name="chevronDown" className="ml-auto size-5 text-muted group-open:rotate-180" />
                  </summary>
                  <ul className="divide-y divide-divider border-t border-divider">
                    {agenda.groups.ongoing.map(item => <ItemRow key={item.id} locale={locale} item={item} timeZone={timeZone} />)}
                  </ul>
                </details>
              )}
            </section>
          </div>
        ) : (
          <div className="paper min-w-0">
            {items.length === 0 ? empty : <MonthList locale={locale} items={items} first={first} today={today} timeZone={timeZone} dateFormat={dateFormat} />}
          </div>
        )}
      </div>
    </ServerScope>
  );
}

function statusLabel(locale: AppLocale, status: CalendarStatus) {
  return t(locale, status === "birthday" ? "calendar.kinds.birthday" : `calendar.changes.${status}`);
}

function ChangeMark({ status }: { status: typeof CHANGES[number] }) {
  const shape = {
    starts: "border-y-4 border-y-transparent border-l-8 border-l-success",
    ends: "size-2 bg-error",
    birthday: "size-2 rotate-45 bg-category3",
  };
  return <span aria-hidden="true" className={`inline-block shrink-0 ${shape[status]}`} />;
}

interface MonthGridProps {
  locale: AppLocale;
  month: CalendarMonth;
  monthTitle: string;
  items: CalendarItem[];
  today: CalendarDate | null;
  selectedDay: CalendarDate;
  onSelect: (day: CalendarDate) => void;
}

function MonthGrid({ locale, month, monthTitle, items, today, selectedDay, onSelect }: MonthGridProps) {
  const weekStart = weekStartFor(locale);
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" });
  const key = monthKey(month);
  const weeks = chunkWeeks(monthGrid(month, weekStart)).filter((week) => week.some((day) => day.startsWith(key)));
  const selectedButton = useRef<HTMLButtonElement>(null);
  const moving = useRef(false);
  useEffect(() => {
    if (moving.current) selectedButton.current?.focus();
    moving.current = false;
  }, [selectedDay]);

  function move(event: KeyboardEvent<HTMLButtonElement>, day: CalendarDate, column: number) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -column, End: 6 - column };
    const step = steps[event.key];
    if (step === undefined || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const next = addCalendarDays(day, step);
    if (next === day || !parseCalendarDate(next) || !parseMonthKey(next.slice(0, 7))) return;
    moving.current = true;
    onSelect(next);
  }

  return (
    <div className="paper min-w-0">
      <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 border-b border-divider px-2 py-2 text-caption text-muted">
        {CHANGES.map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5"><ChangeMark status={status} />{statusLabel(locale, status)}</span>
        ))}
      </div>
      <div role="grid" aria-label={monthTitle}>
        <div role="row" className="grid grid-cols-7 bg-subtle">
          {weekdayOrder(weekStart).map((weekday) => (
            <div key={weekday} role="columnheader" className="py-1 text-center text-caption text-muted">{weekdayFormat.format(Date.UTC(2023, 0, 1 + weekday))}</div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} role="row" className="grid grid-cols-7 border-t border-divider">
            {week.map((day, column) => {
              const inMonth = day.startsWith(key);
              if (!inMonth && !parseMonthKey(day.slice(0, 7))) return <div key={day} role="gridcell" aria-disabled="true" />;
              const selected = day === selectedDay;
              const date = dayFormat.format(calendarDateUtc(day));
              const { counts, total } = calendarAgenda(items, day);
              const label = inMonth ? [
                t(locale, "calendar.dayItems", { date, count: total }),
                ...STATUSES.filter((status) => counts[status] > 0).map((status) => `${statusLabel(locale, status)} ${counts[status]}`),
              ].join(" · ") : date;
              return (
                <div key={day} role="gridcell" aria-selected={selected}>
                  <button
                    type="button"
                    ref={selected ? selectedButton : undefined}
                    tabIndex={selected ? 0 : -1}
                    aria-current={day === today ? "date" : undefined}
                    aria-label={label}
                    title={label}
                    onClick={() => onSelect(day)}
                    onKeyDown={(event) => move(event, day, column)}
                    className={`interactive flex min-h-12 w-full flex-col items-center justify-center gap-1 -outline-offset-2 focus-visible:outline-ink @2xl:min-h-14 ${selected ? "bg-primary-light text-primary-text ring-2 ring-primary ring-inset" : inMonth ? "text-ink" : "bg-subtle text-muted"}`}
                  >
                    <span className={`grid size-6 place-items-center text-label tabular-nums ${day === today ? "rounded-[2px] bg-primary text-on-primary" : ""}`}>{Number(day.slice(-2))}</span>
                    <span aria-hidden="true" className="flex h-2 items-center gap-1">
                      {inMonth && CHANGES.map((status) => counts[status] > 0 && <ChangeMark key={status} status={status} />)}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function ItemRow({ locale, item, timeZone, status }: { locale: AppLocale; item: CalendarItem; timeZone: string; status?: CalendarStatus | undefined }) {
  const birthday = item.kind === "birthday";
  const title = birthday ? t(locale, "calendar.birthdayOf", { name: item.title }) : item.title;
  const range = birthday ? t(locale, "calendar.allDay") : formatScheduleRange(item.startAt, item.openEnded ? "" : item.endAt, locale, timeZone);
  const sameDay = status === "starts" && item.start === item.end && !item.openEnded;
  const body = (
    <>
      {birthday && (
        <CharacterFace characterId={item.characterIds[0] ?? 0} name={item.title} noFaceIcon={item.isNonPlayable} className="size-9 shrink-0 rounded-full border-2" style={{ borderColor: item.color }} />
      )}
      <span className="min-w-0 flex-1 text-label [overflow-wrap:anywhere]">
        {!birthday && (
          <span className="mr-2 inline-flex items-baseline gap-2">
            {status && <span>{sameDay ? t(locale, "calendar.changes.sameDay") : statusLabel(locale, status)}</span>}
            <span className="text-caption text-muted">{t(locale, `calendar.kinds.${item.kind}`)}</span>
          </span>
        )}
        <span className={item.link ? "text-primary" : "text-ink"}>{title}</span>
        <span className="block text-caption tabular-nums text-muted">{range}{item.openEnded && ` · ${t(locale, "calendar.openEnded")}`}</span>
      </span>
      {item.link && <Icon name="chevronRight" className="size-5 shrink-0 text-muted" />}
    </>
  );
  const row = "flex min-w-0 items-center gap-2 px-3 py-2";
  return (
    <li className="min-w-0">
      {item.link ? (
        <a href={localizePath(entityLinkPath(item.link), locale)} className={`interactive -outline-offset-2 ${row}`}>{body}</a>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
}

function MonthList({ locale, items, first, today, timeZone, dateFormat }: {
  locale: AppLocale;
  items: CalendarItem[];
  first: CalendarDate;
  today: CalendarDate | null;
  timeZone: string;
  dateFormat: Intl.DateTimeFormat;
}) {
  const groups = new Map<CalendarDate, CalendarItem[]>();
  for (const item of items) {
    const day = item.start < first ? first : item.start;
    const list = groups.get(day) ?? [];
    list.push(item);
    groups.set(day, list);
  }
  return Array.from(groups, ([day, list]) => (
    <section key={day}>
      <h3 className={`bg-subtle px-3 py-2 text-label ${day === today ? "text-primary" : "text-ink"}`}>
        <time dateTime={day}>{dateFormat.format(calendarDateUtc(day))}</time>{day === today && ` · ${t(locale, "calendar.today")}`}
      </h3>
      <ul className="divide-y divide-divider">
        {list.map((item) => <ItemRow key={item.id} locale={locale} item={item} timeZone={timeZone} status={item.start < first ? "ongoing" : undefined} />)}
      </ul>
    </section>
  ));
}
