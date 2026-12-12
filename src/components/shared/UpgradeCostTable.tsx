"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";

export interface UpgradeCost {
  name: string;
  imageUrl: string;
  count: number;
  href?: string;
  id?: string | number;
}

export interface UpgradeStep {
  from: string | number;
  to: string | number;
  costs: readonly UpgradeCost[];
}

export interface UpgradeCostTableProps {
  locale: AppLocale;
  steps: readonly UpgradeStep[];
  stepHeader?: string;
  costHeader?: string;
  formatStep?: (step: UpgradeStep) => string;
  emptyText?: string;
  cumulative?: boolean;
  defaultCumulative?: boolean;
}

export function cumulativeUpgradeSteps(steps: readonly UpgradeStep[]): UpgradeStep[] {
  const totals = new Map<string | number, UpgradeCost>();
  return steps.map((step) => {
    for (const cost of step.costs) {
      const key = cost.id ?? cost.name;
      const previous = totals.get(key);
      totals.set(key, previous ? { ...previous, count: previous.count + cost.count } : { ...cost });
    }
    return { ...step, costs: [...totals.values()].map((cost) => ({ ...cost })) };
  });
}

export default function UpgradeCostTable({
  locale,
  steps,
  stepHeader,
  costHeader,
  formatStep = (step) => `${step.from} → ${step.to}`,
  emptyText,
  cumulative = false,
  defaultCumulative = false,
}: UpgradeCostTableProps) {
  const [showTotal, setShowTotal] = useState(defaultCumulative);
  const visible = useMemo(() => steps.filter((step) => step.costs.length > 0), [steps]);
  const rows = useMemo(() => (cumulative && showTotal ? cumulativeUpgradeSteps(visible) : visible), [cumulative, showTotal, visible]);
  if (visible.length === 0) {
    return <p className="text-sm text-muted">{emptyText ?? t(locale, "designSystem.upgrade.empty")}</p>;
  }
  const toggle = cumulative ? (
        <div className="mb-2 flex justify-end">
          <button
            type="button"
            aria-pressed={showTotal}
            onClick={() => setShowTotal((value) => !value)}
            className="filter-option"
          >
            {t(locale, "designSystem.upgrade.cumulative")}
          </button>
        </div>
      ) : null;
  const table = (
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-label text-muted">
            <th scope="col" className="py-2 pr-3">{stepHeader ?? t(locale, "designSystem.upgrade.step")}</th>
            <th scope="col" className="py-2">{costHeader ?? t(locale, "designSystem.upgrade.cost")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {rows.map((step) => (
            <tr key={`${step.from}-${step.to}`}>
              <th scope="row" className="py-2 pr-3 align-top whitespace-nowrap text-label text-ink">
                {formatStep(step)}
              </th>
              <td className="py-2">
                <ul className="flex flex-wrap gap-2">
                  {step.costs.map((cost) => {
                    const body = (
                      <>
                        {cost.imageUrl ? <img src={cost.imageUrl} alt="" loading="lazy" className="h-6 w-6 object-contain" /> : null}
                        <span className="font-medium text-ink">{cost.name}</span>
                        <span className="tabular-nums text-muted">×{cost.count.toLocaleString(locale)}</span>
                      </>
                    );
                    const chip = "flex min-h-8 items-center gap-2 rounded border border-divider px-2";
                    return (
                      <li key={cost.id ?? cost.name} className={cost.href ? undefined : chip} title={cost.name}>
                        {cost.href ? (
                          <a href={localizePath(cost.href, locale)} className={`${chip} interactive`}>{body}</a>
                        ) : body}
                      </li>
                    );
                  })}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
  );
  // Without the toggle the table is the root element, as the band item overlay always had it.
  return toggle ? <div>{toggle}{table}</div> : table;
}
