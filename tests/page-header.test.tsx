import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import PageHeader from "../src/components/shell/PageHeader";
import BaseFilters from "../src/components/shared/BaseFilters";
import CollectionToolbar from "../src/components/shared/CollectionToolbar";
import CollectionViewSwitch from "../src/components/shared/CollectionViewSwitch";
import { t } from "../src/i18n";

for (const locale of ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"] as const) {
  test(`${locale} page title stays plain and keeps its actions`, () => {
    const title = t(locale, "seo.cards.title");
    const html = renderToStaticMarkup(<PageHeader locale={locale} titleKey="seo.cards.title" titleBadge={<button>+</button>} />);
    expect(title).not.toBe("");
    expect(html).toContain(`<h1>${title}</h1>`);
    expect(html).toContain("<button>+</button>");
    expect(html).not.toContain("<p>");
  });
}

test("details render their own heading once", () => {
  const html = renderToStaticMarkup(<PageHeader locale="en-US" titleKey="seo.cards.title" hideHeader><h1>Example</h1></PageHeader>);
  expect(html).toBe("<h1>Example</h1>");
});

test("a filtered list shows the count and one reset action", () => {
  const html = renderToStaticMarkup(
    <BaseFilters locale="en-US" searchValue="test" onSearchChange={() => {}} totalCount={10} resultCount={3}
      hasActiveFilters resetLabel="Reset" searchLabel="Search" onReset={() => {}}>{null}</BaseFilters>,
  );
  expect(html).toContain("3 of 10");
  expect(html.match(/>Reset</g)).toHaveLength(1);
});

test("list actions keep the view switch beside one filter button", () => {
  const html = renderToStaticMarkup(
    <CollectionToolbar locale="en-US" leading={<span>12 results</span>}>
      <CollectionViewSwitch locale="en-US" views={["grid", "list"]} value="grid" onChange={() => {}} />
    </CollectionToolbar>,
  );
  const filter = `aria-label="${t("en-US", "filter.title")}"`;
  expect(html.indexOf("12 results")).toBeLessThan(html.indexOf('role="group"'));
  expect(html.indexOf('role="group"')).toBeLessThan(html.indexOf(filter));
  expect(html.match(/<button /g)).toHaveLength(3);
  expect(html.replace(/<[^>]*>/g, "")).toBe("12 results");
  expect(html).toContain(`title="${t("en-US", "collectionView.grid")}"`);
  expect(html).toContain(`title="${t("en-US", "filter.title")}"`);
  expect(html).toContain('aria-expanded="false"');
  const single = renderToStaticMarkup(<PageHeader locale="en-US" titleKey="nav.items.items" showFilter />);
  expect(single).toContain(filter);
  expect(single).not.toContain('role="group"');
});

test("local filter toggles expose their own panel and can be omitted", () => {
  const html = renderToStaticMarkup(<CollectionToolbar locale="zh-CN" filter={{ expanded: true, controls: "local-filters", onToggle() {} }} />);
  expect(html).toContain('aria-controls="local-filters"');
  expect(html).toContain('aria-expanded="true"');
  expect(renderToStaticMarkup(<CollectionToolbar locale="zh-CN" filter={false} />)).not.toContain("<button");
});
