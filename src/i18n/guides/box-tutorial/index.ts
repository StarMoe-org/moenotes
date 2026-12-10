import { FALLBACK_LOCALE, type AppLocale } from "@/config/locales";
import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { enUS } from "./en-US";
import { jaJP } from "./ja-JP";
import { koKR } from "./ko-KR";
import { zhCN } from "./zh-CN";
import { zhTW } from "./zh-TW";

/**
 * The StarMoe Box guide: how to read a 1.3.1+ save in an Android virtual machine when the phone is not rooted.
 * It shares the chart data guide's shape and view; each core locale has a file and every other locale reads the
 * English one.
 */
const guides: Partial<Record<AppLocale, ChartDataGuide>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  "ja-JP": jaJP,
  "en-US": enUS,
  "ko-KR": koKR,
};

export function getBoxTutorial(locale: AppLocale): ChartDataGuide {
  return guides[locale] ?? guides[FALLBACK_LOCALE] ?? enUS;
}
