import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { CardParameters as Parameters } from "@/lib/cards/growth";

interface Props {
  locale: AppLocale;
  values: Parameters;
  max: number;
  isMaxBuild: boolean;
  children: ReactNode;
}

export default function CardParameters({ locale, values, max, isMaxBuild, children }: Props) {
  const stats = [
    { label: "performance", value: values.performancePower, color: "var(--primary)" },
    { label: "technique", value: values.technicPower, color: "var(--category2)" },
    { label: "visual", value: values.visualPower, color: "var(--success)" },
  ];

  return (
    <section className="paper min-w-0">
      <h2 className="border-b border-divider px-3 py-2 text-subtitle">{t(locale, "cards.parametersTitle")}</h2>
      {children}
      <dl className="space-y-2 p-3 tabular-nums">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-label">{t(locale, isMaxBuild ? "cards.detailPower" : "cards.growth.power")}</dt>
          <dd className="text-subtitle text-primary">{values.totalPower.toLocaleString(locale)}</dd>
        </div>
        {stats.map(({ label, value, color }) => (
          <div key={label} className="grid grid-cols-[32%_1fr] items-center gap-2 text-caption">
            <dt className="text-muted [overflow-wrap:anywhere]">{t(locale, `cards.parameters.${label}`)}</dt>
            <dd className="flex items-center gap-2">
              <span aria-hidden="true" className="h-1 flex-1 overflow-hidden bg-track">
                <span className="block h-full" style={{ width: max > 0 ? `${(value / max) * 100}%` : 0, backgroundColor: color }} />
              </span>
              <span className="min-w-[7ch] text-right">{value.toLocaleString(locale)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
