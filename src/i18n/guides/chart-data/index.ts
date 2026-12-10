import { FALLBACK_LOCALE, type AppLocale } from "@/config/locales";
import { enUS } from "./en-US";
import { jaJP } from "./ja-JP";
import { koKR } from "./ko-KR";
import { zhCN } from "./zh-CN";
import { zhTW } from "./zh-TW";

/**
 * The chart data tool's guide: the definitions, derivations and conditions behind every figure. It is a long
 * document, so it lives here rather than in the UI message packs; like them, each core locale has a file and every
 * other locale reads the English one.
 *
 * Sections are `{title, body: [paragraph], items: [list item], links: [{label, href}], image: {src, alt, width},
 * note, math: [formula], after: [paragraph], defs: [[term, text]]}`, rendered in that order. A list item is either
 * a string or `{text, lines, image, note}`, so a screenshot can sit inside the step it belongs to. Numbers, formulas,
 * table and field names are the same in every language.
 */
export interface ChartDataGuideImage {
  src: string;
  alt: string;
  /** A width cap in px, for screenshots that should render smaller than the guide's column. */
  width?: number;
}

export interface ChartDataGuideItem {
  text: string;
  /** Extra plain paragraphs under this item, e.g. one per server. */
  lines?: readonly string[];
  /** A screenshot shown right under this item. */
  image?: ChartDataGuideImage;
  /** A short callout shown right under this item's screenshot. */
  note?: string;
}

export interface ChartDataGuideSection {
  /** A stable anchor for links into the guide; sections without one are numbered. */
  id?: string;
  title: string;
  body?: readonly string[];
  /** A bullet or ordered list below the paragraphs. */
  items?: readonly (string | ChartDataGuideItem)[];
  ordered?: boolean;
  /** External or site links below the list, e.g. downloads. */
  links?: ReadonlyArray<{ label: string; href: string }>;
  /** A screenshot or diagram below the list. */
  image?: ChartDataGuideImage;
  /** A short callout below the image. */
  note?: string;
  math?: readonly string[];
  after?: readonly string[];
  defs?: ReadonlyArray<readonly [string, string]>;
  table?: { headers: readonly string[]; rows: ReadonlyArray<readonly string[]>; caption?: string };
}

export interface ChartDataGuide {
  title: string;
  lead: string;
  reminder?: { title: string; text: string; priority?: string };
  method?: { title: string; text: string };
  contentsLabel?: string;
  methodsLabel?: string;
  sections: readonly ChartDataGuideSection[];
}

const guides: Partial<Record<AppLocale, ChartDataGuide>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  "ja-JP": jaJP,
  "en-US": enUS,
  "ko-KR": koKR,
};

export function getChartDataGuide(locale: AppLocale): ChartDataGuide {
  return guides[locale] ?? guides[FALLBACK_LOCALE] ?? enUS;
}

/** The locales with a guide of their own (the core locales). */
export const CHART_DATA_GUIDE_LOCALES = Object.keys(guides) as AppLocale[];
