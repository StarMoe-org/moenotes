"use client";

import { useState } from "react";
import type { ChartPlayer } from "ournotes-player";
import type { AppLocale } from "@/config/locales";
import type { MusicViewModel } from "@/lib/music/data";
import { getChartManifestUrl, getChartPreviewHref } from "@/lib/music/chart-preview";
import type { ServerFaceted } from "@/lib/servers/facets";
import ChartPicker from "@/components/tools/ChartPicker";
import ChartQuickSettings from "@/components/tools/ChartQuickSettings";
import ChartStage from "@/components/tools/ChartStage";

interface Props {
  locale: AppLocale;
  songs: ServerFaceted<MusicViewModel>[];
}

export default function ChartPreview3D({ locale, songs }: Props) {
  const [player, setPlayer] = useState<ChartPlayer | null>(null);
  return (
    <ChartPicker locale={locale} songs={songs} getHref={getChartPreviewHref}>
      {(song, difficulty) => (
        <>
          <ChartStage locale={locale} manifestUrl={getChartManifestUrl({ musicId: song.id, difficulty })} onPlayer={setPlayer} />
          {player && <ChartQuickSettings locale={locale} player={player} />}
        </>
      )}
    </ChartPicker>
  );
}
