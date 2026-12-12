import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import CalendarView from "../src/components/calendar/CalendarView";
import type { CalendarEntry } from "../src/lib/calendar/data";

const entries: CalendarEntry[] = [
  { id: "gacha:3", kind: "gacha", title: "Long-running draw", characterIds: [4], startAt: "2021-01-21", endAt: "2021-03-01", link: { routeId: "gacha", detailId: 3 } },
  { id: "event:2", kind: "event", title: "Single-day event", characterIds: [4], startAt: "2021-02-04 12:00", endAt: "2021-02-04 20:00", link: { routeId: "events", detailId: 2 } },
];

test("the calendar opens with a day selected and links each schedule once", () => {
  const html = renderToStaticMarkup(
    <CalendarView
      locale="en-US"
      data={{ value: { entries }, servers: ["tw"] }}
      birthdays={[{ characterId: 4, name: "Aya", bandId: 1, color: "", month: 2, day: 4 }]}
      servers={["tw"]}
      characters={[]}
      buildMonth="2021-02"
    />,
  );
  expect(html).toContain('aria-label="Calendar view"');
  expect(html).toContain('aria-label="Agenda"');
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html).toContain('dateTime="2021-02-04"');
  expect(html).toContain("Starts 1 · Ends 1 · Birthdays 1 · Ongoing 1");
  expect(html).toContain("Starts and ends");
  expect(html.match(/Long-running draw/g)).toHaveLength(1);
  expect(html.match(/Single-day event/g)).toHaveLength(1);
  expect(html).toContain('href="/en/gacha/3"');
  expect(html).toContain('href="/en/events/2"');
  expect(html).toContain('href="/en/characters/4"');
});

test("an empty month still shows the day picker and one empty state", () => {
  const html = renderToStaticMarkup(
    <CalendarView locale="zh-CN" data={{ value: { entries: [] }, servers: ["tw"] }} birthdays={[]} servers={["tw"]} characters={[]} buildMonth="2021-02" />,
  );
  expect(html).toContain('role="grid"');
  expect(html.match(/role="gridcell"/g)?.length).toBeLessThan(42);
  expect(html.match(/本月日历上没有安排/g)).toHaveLength(1);
  expect(html).not.toContain("当天没有日程");
});
