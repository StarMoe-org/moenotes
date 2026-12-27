import { useEffect, useState } from "react";
import { musicDataSiteFor } from "@/config/assets";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { fetchMusicMetricsPayload } from "@/lib/chart-data/client";
import { useContentServerScope } from "@/lib/servers/use-content-server";
import { buildMetricsIndex, EMPTY_METRICS_INDEX, type ChartMetricsIndex } from "./metrics";

export type ChartMetricsStatus = "loading" | "ready" | "error";

/** A server change must not display the previous server's metrics while the new site loads. */
export function useChartMetrics(locale: AppLocale, server?: GameServer): { index: ChartMetricsIndex; status: ChartMetricsStatus } {
  const scope = useContentServerScope();
  const site = musicDataSiteFor(server ?? scope.server, locale);
  const [state, setState] = useState<{ site: string; index: ChartMetricsIndex; status: ChartMetricsStatus }>();
  useEffect(() => {
    const controller = new AbortController();
    fetchMusicMetricsPayload(controller.signal, site)
      .then((data) => {
        if (!controller.signal.aborted) setState({ site, index: buildMetricsIndex(data), status: "ready" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ site, index: EMPTY_METRICS_INDEX, status: "error" });
      });
    return () => controller.abort();
  }, [site]);
  return state?.site === site ? state : { index: EMPTY_METRICS_INDEX, status: "loading" };
}
