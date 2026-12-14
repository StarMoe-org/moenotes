"use client";

import { useState } from "react";
import RewardChip from "@/components/shared/RewardChip";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { MusicLiveDropRewards } from "@/lib/masterdata/build-music";
import type { LiveDropModeId, LiveDropRewardGroupModel } from "@/lib/music/live-rewards";

interface Props {
  locale: AppLocale;
  rewards: MusicLiveDropRewards;
}

const gekisouRewardTypes: Record<number, string> = {
  1: "total",
  2: "combo",
  3: "just",
  4: "luck",
};

function probabilityLabel(locale: AppLocale, probabilityPercent: number): string {
  const rate = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(probabilityPercent);
  return t(locale, "music.dropRewards.probability", { rate });
}

function groupLabel(locale: AppLocale, group: LiveDropRewardGroupModel): string {
  if (group.type === undefined) return t(locale, "music.dropRewards.group", { group: group.group });
  const typeKey = gekisouRewardTypes[group.type];
  const type = typeKey ? t(locale, `music.dropRewards.gekisouTypes.${typeKey}`) : `#${group.type}`;
  return t(locale, "music.dropRewards.gekisouGroup", { group: group.group, type });
}

export default function MusicDropRewards({ locale, rewards }: Props) {
  const [selectedModeId, setSelectedModeId] = useState<LiveDropModeId | null>(null);
  const selectedMode = rewards.modes.find((mode) => mode.id === selectedModeId) ?? rewards.modes[0];
  if (!selectedMode) return null;

  return (
    <div className="paper overflow-hidden">
      <div className="border-b border-divider px-3 py-2">
        <h2 className="text-subtitle">{t(locale, "music.dropRewards.title")}</h2>
      </div>
      <div className="space-y-3 p-3">
        <p className="text-caption text-muted">{t(locale, "music.dropRewards.hint")}</p>
        <div className="toggle-group w-fit" role="group" aria-label={t(locale, "music.dropRewards.modeLabel")}>
          {rewards.modes.map((mode) => (
            <button
              key={mode.id}
              type="button"
              aria-pressed={mode.id === selectedMode.id}
              onClick={() => setSelectedModeId(mode.id)}
              className="toggle-button"
            >
              {t(locale, `music.dropRewards.modes.${mode.id}`)}
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-divider text-sm">
            <thead className="bg-subtle text-left text-caption text-muted">
              <tr>
                <th scope="col" className="w-16 px-3 py-2">{t(locale, "music.dropRewards.rank")}</th>
                <th scope="col" className="px-3 py-2">{t(locale, "music.dropRewards.drops")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {selectedMode.ranks.map((rank) => (
                <tr key={rank.liveScoreRank}>
                  <th scope="row" className="px-3 py-2 text-left align-top font-medium text-primary">{rank.rank}</th>
                  <td className="px-3 py-2">
                    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 2xl:grid-cols-3">
                      {rank.groups.map((group) => (
                        <section key={`${group.group}:${group.type ?? ""}`} className="min-w-0">
                          <h3 className="text-caption text-muted">{groupLabel(locale, group)}</h3>
                          <ul className="mt-1 space-y-1.5">
                            {group.rewards.map((entry, index) => (
                              <li key={`${entry.reward.kind}:${entry.reward.id}:${index}`} className="flex min-w-0 items-center gap-2">
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <RewardChip reward={entry.reward} locale={locale} variant="row" />
                                </div>
                                <span className="shrink-0 font-mono text-caption tabular-nums text-muted">
                                  {probabilityLabel(locale, entry.probabilityPercent)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </section>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
