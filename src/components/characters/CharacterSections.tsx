"use client";

import { useEffect, useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import LevelSwitch from "@/components/shared/LevelSwitch";
import RewardChip from "@/components/shared/RewardChip";
import { getCostumeIconUrl } from "@/lib/assets/costume";
import { getLive2DViewerHref } from "@/lib/live2d/models";
import { readQueryParam, replaceQueryParam } from "@/lib/route/url-state";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import type { CostumeViewModel, RankRewardGroup } from "@/lib/characters/data";
import type { RewardViewModel } from "@/lib/rewards/resources";

export const CHARACTER_SECTIONS = ["profile", "costumes", "voices", "bonds", "missions", "related"] as const;
export type CharacterSection = typeof CHARACTER_SECTIONS[number];

export function useCharacterSection(): [CharacterSection, (section: CharacterSection) => void] {
  const [section, setSection] = useState<CharacterSection>("profile");
  useEffect(() => {
    const requested = readQueryParam("section");
    if (requested && (CHARACTER_SECTIONS as readonly string[]).includes(requested)) setSection(requested as CharacterSection);
  }, []);
  const pick = (next: CharacterSection) => {
    setSection(next);
    replaceQueryParam("section", next === "profile" ? null : next);
  };
  return [section, pick];
}

export function CharacterSectionTabs({ locale, value, onChange }: { locale: AppLocale; value: CharacterSection; onChange: (section: CharacterSection) => void }) {
  return (
    <div className="tabs" role="tablist" aria-label={t(locale, "characters.sections.label")}>
      {CHARACTER_SECTIONS.map((section) => (
        <button
          key={section}
          type="button"
          role="tab"
          aria-selected={section === value}
          onClick={() => onChange(section)}
          className="tab"
        >
          {t(locale, `characters.sections.${section}`)}
        </button>
      ))}
    </div>
  );
}

export function Panel({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-1.5">
        <h2 className="text-subtitle">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="py-2 text-center text-sm text-muted">{text}</p>;
}

export function RankRewardsPanel({ locale, title, groups }: { locale: AppLocale; title: string; groups: RankRewardGroup[] }) {
  const ranks = useMemo(() => groups.map((group) => group.rank), [groups]);
  const [rank, setRank] = useState<number>(ranks[0] ?? 0);
  const current = groups.find((group) => group.rank === rank) ?? groups[0];
  return (
    <Panel title={title}>
      {!current ? <Empty text={t(locale, "characters.rewards.empty")} /> : (
        <div className="space-y-2">
          <LevelSwitch label={t(locale, "characters.rewards.rank")} value={current.rank} options={ranks} onChange={setRank} variant="slider" />
          <ul className="flex flex-wrap gap-1">
            {current.rewards.map((reward, index) => (
              <li key={`${reward.kind}:${reward.id}:${index}`}><RewardChip locale={locale} reward={reward as RewardViewModel} /></li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function costumeModelId(costume: CostumeViewModel): string {
  return costume.live2dPath.split("/").filter(Boolean).at(-1) ?? "";
}

export function CostumesPanel({ locale, costumes }: { locale: AppLocale; costumes: CostumeViewModel[] }) {
  const assetUrl = useAssetUrl();
  const groups = useMemo(() => {
    const seen = new Map<number, CostumeViewModel>();
    for (const costume of costumes) if (costume.iconPath && !seen.has(costume.groupId)) seen.set(costume.groupId, costume);
    return [...seen.values()];
  }, [costumes]);
  return (
    <Panel title={t(locale, "characters.sections.costumes")}>
      {groups.length === 0 ? <Empty text={t(locale, "characters.costumes.empty")} /> : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {groups.map((costume) => {
            const modelId = costumeModelId(costume);
            const body = (
              <>
                <img className="mx-auto h-24 w-24 object-contain" src={assetUrl(getCostumeIconUrl(costume.iconPath, locale))} alt="" loading="lazy" />
                <span className="mt-1 block text-center text-caption [overflow-wrap:anywhere]">{costume.name}</span>
              </>
            );
            return (
              <li key={costume.groupId}>
                {modelId
                  ? <a href={getLive2DViewerHref(locale, modelId)} title={t(locale, "characters.costumes.openViewer")} className="block list-card h-full p-2 hover:text-primary">{body}</a>
                  : <div className="list-card h-full p-2">{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
