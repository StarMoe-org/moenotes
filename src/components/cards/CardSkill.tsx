import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { SkillLevelViewModel, SkillViewModel } from "@/lib/cards/skills";

interface Props {
  locale: AppLocale;
  skill: SkillViewModel;
  kind: string;
  current: SkillLevelViewModel;
  children?: ReactNode;
}

export default function CardSkill({ locale, skill, kind, current, children }: Props) {
  return (
    <article className="space-y-2 p-3 [overflow-wrap:anywhere]">
      <div className="flex items-start gap-2">
        {skill.iconUrl && <img className="size-11 shrink-0 object-contain" src={skill.iconUrl} alt="" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-caption">
            <span className="text-primary">{kind}</span>
            <span className="text-muted">{t(locale, "cards.skillMeta", { level: current.level, id: skill.id })}</span>
          </div>
          <h3 className="text-label">{skill.name}</h3>
        </div>
      </div>
      {children}
      <p className="whitespace-pre-line text-sm">{current.description || fallbackSkillDescription(current, locale)}</p>
    </article>
  );
}

function fallbackSkillDescription(skill: SkillLevelViewModel, locale: AppLocale): string {
  const values = skill.effects.map((effect) => {
    const value = effect.effectType < 10000 ? `${(effect.value / 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%` : effect.value.toLocaleString(locale);
    return effect.duration === undefined ? value : `${effect.duration.toFixed(1)}s · ${value}`;
  }).join(" / ");
  return t(locale, "cards.skillFallback", { values });
}
