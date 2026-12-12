"use client";

import { useEffect, useMemo, useState } from "react";
import { FilterButton } from "@/components/shared/BaseFilters";
import DataTable, { type DataTableColumn } from "@/components/shared/DataTable";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import {
  calculateExpGap,
  hasProgressionData,
  type ExpRankStepViewModel,
  type ProgressionReferenceViewModel,
} from "@/lib/progression/data";

interface Props {
  locale: AppLocale;
  data: ProgressionReferenceViewModel | undefined;
  query: string;
  expSource: ExpSource;
  onExpSourceChange: (next: ExpSource) => void;
  milestonesOnly: boolean;
  onMilestonesOnlyChange: (next: boolean) => void;
}

export const EXP_SOURCES = ["player", "character", "friendship"] as const;
export type ExpSource = (typeof EXP_SOURCES)[number];

const rankTables = { player: "playerRanks", character: "characterRanks", friendship: "friendshipRanks" } as const;

export default function ProgressionReferenceView({
  locale,
  data,
  query,
  expSource,
  onExpSourceChange,
  milestonesOnly,
  onMilestonesOnlyChange,
}: Props) {
  const [fromRank, setFromRank] = useState(1);
  const [toRank, setToRank] = useState(50);
  const [carryExp, setCarryExp] = useState(0);
  const numberFmt = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const percentFmt = useMemo(() => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }), [locale]);
  const sources = EXP_SOURCES.filter((source) => data?.[rankTables[source]].length);
  const source = sources.includes(expSource) ? expSource : sources[0];
  const rows = source && data ? data[rankTables[source]] : [];
  const min = rows[0]?.rank ?? 1;
  const max = rows.at(-1)?.rank ?? min;

  useEffect(() => {
    if (source && source !== expSource) onExpSourceChange(source);
  }, [source, expSource, onExpSourceChange]);

  useEffect(() => {
    if (!source) return;
    setFromRank((rank) => Math.min(max, Math.max(min, rank)));
    setToRank((rank) => Math.min(max, Math.max(min, rank)));
  }, [source, min, max]);

  if (!data || !hasProgressionData(data)) {
    return <p role="status" className="p-4 text-sm text-muted">{t(locale, "progressionRef.empty")}</p>;
  }

  const needle = query.trim().toLocaleLowerCase();
  const visibleRows = rows.filter(({ rank }) => {
    if (needle) return `lv.${rank}`.includes(needle);
    return !milestonesOnly || rows.length <= 25 || rank === 1 || rank % 5 === 0 || rank === max;
  });
  const expCalc = calculateExpGap(rows, fromRank, toRank, carryExp);
  const expColumns: DataTableColumn<ExpRankStepViewModel>[] = [
    { key: "rank", header: t(locale, "progressionRef.expColumns.rank"), render: (row) => `Lv.${row.rank}` },
    { key: "deltaExp", header: t(locale, "progressionRef.expColumns.delta"), numeric: true, render: (row) => numberFmt.format(row.deltaExp) },
    { key: "cumulativeExp", header: t(locale, "progressionRef.expColumns.cumulative"), numeric: true, render: (row) => numberFmt.format(row.cumulativeExp) },
  ];
  if (source === "character" && rows.some((row) => (row.bonus ?? 0) > 0)) {
    expColumns.push({
      key: "bonus",
      header: t(locale, "progressionRef.expColumns.bonus"),
      numeric: true,
      render: (row) => row.bonus ? `+${numberFmt.format(row.bonus)}` : "—",
    });
  }
  const formatRating = (value: number | null) => value === null ? "—" : numberFmt.format(value);
  const tableClass = "shadow-none!";
  const heading = "flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-2 text-subtitle";
  const hasRatings = data.bandRatings.length > 0 || data.highScoreRatings.length > 0;

  return (
    <div className="min-w-0 divide-y divide-divider">
      {rows.length > 1 && expCalc && (
        <section className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-subtitle">{t(locale, "progressionRef.calcHeading")}</h2>
            {sources.length > 1 && (
              <div className="tabs" role="group" aria-label={t(locale, "progressionRef.calcSource")}>
                {sources.map((src) => (
                  <button key={src} type="button" aria-pressed={source === src} onClick={() => onExpSourceChange(src)} className="tab">
                    {t(locale, `progressionRef.expTabs.${src}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 items-end gap-4 sm:grid-cols-3">
            <label className="flex min-w-0 flex-col text-caption text-muted">
              {t(locale, "progressionRef.calcFrom")}
              <input className="text-field tabular-nums" type="number" min={min} max={max} value={fromRank} onChange={(e) => setFromRank(Number(e.target.value) || 1)} />
            </label>
            <label className="flex min-w-0 flex-col text-caption text-muted">
              {t(locale, "progressionRef.calcTo")}
              <input className="text-field tabular-nums" type="number" min={min} max={max} value={toRank} onChange={(e) => setToRank(Number(e.target.value) || 1)} />
            </label>
            <label className="col-span-2 flex min-w-0 flex-col text-caption text-muted sm:col-span-1">
              {t(locale, "progressionRef.calcCarry")}
              <input className="text-field tabular-nums" type="number" min={0} value={carryExp} onChange={(e) => setCarryExp(Math.max(0, Number(e.target.value) || 0))} />
            </label>
          </div>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 tabular-nums sm:grid-cols-3" aria-live="polite">
            {[
              { key: "calcRequired", value: numberFmt.format(expCalc.requiredExp) },
              { key: "calcRemaining", value: numberFmt.format(expCalc.remainingExp) },
              { key: "calcProgress", value: percentFmt.format(expCalc.progressFraction) },
            ].map(({ key, value }) => (
              <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-2 sm:block">
                <dt className="text-caption text-muted">{t(locale, `progressionRef.${key}`)}</dt>
                <dd className={`text-subtitle ${key === "calcRemaining" ? "text-primary" : ""}`}>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <div className={`grid min-w-0 divide-y divide-divider ${rows.length && hasRatings ? "xl:grid-cols-2 xl:divide-x xl:divide-y-0" : ""}`}>
        {rows.length > 0 && (
          <section className="min-w-0">
            <div className={heading}>
              <h2>{t(locale, "progressionRef.expHeading")}</h2>
              {rows.length > 25 && (
                <FilterButton active={!milestonesOnly} onClick={() => onMilestonesOnlyChange(!milestonesOnly)}>
                  {milestonesOnly
                    ? t(locale, "progressionRef.showAllRanks", { count: rows.length })
                    : t(locale, "progressionRef.milestonesOnly")}
                </FilterButton>
              )}
            </div>
            <DataTable
              dense
              className={tableClass}
              caption={t(locale, "progressionRef.expHeading")}
              maxHeight="38rem"
              rows={visibleRows}
              rowKey={(row) => row.rank}
              columns={expColumns}
              empty={<p role="status" className="p-4 text-sm text-muted">{t(locale, "help.noResults")}</p>}
            />
          </section>
        )}
        {hasRatings && (
          <div className="min-w-0 divide-y divide-divider">
            {data.bandRatings.length > 0 && (
              <section>
                <h2 className={heading}>{t(locale, "progressionRef.bandRatingHeading")}</h2>
                <DataTable
                  dense
                  className={tableClass}
                  caption={t(locale, "progressionRef.bandRatingHeading")}
                  maxHeight="18rem"
                  rows={data.bandRatings}
                  rowKey={(row) => row.rank}
                  columns={[
                    { key: "rank", header: t(locale, "progressionRef.bandColumns.rank"), render: (row) => `#${row.rank}` },
                    { key: "totalRating", header: t(locale, "progressionRef.bandColumns.total"), numeric: true, render: (row) => formatRating(row.totalRating) },
                    { key: "singleRating", header: t(locale, "progressionRef.bandColumns.single"), numeric: true, render: (row) => formatRating(row.singleRating) },
                  ]}
                />
              </section>
            )}
            {data.highScoreRatings.length > 0 && (
              <section>
                <h2 className={heading}>{t(locale, "progressionRef.highScoreHeading")}</h2>
                <DataTable
                  dense
                  className={tableClass}
                  caption={t(locale, "progressionRef.highScoreHeading")}
                  maxHeight="20rem"
                  rows={data.highScoreRatings}
                  rowKey={(row) => row.key}
                  columns={[
                    {
                      key: "grade",
                      header: t(locale, "progressionRef.highScoreColumns.grade"),
                      render: (row) => `${t(locale, `progressionRef.grades.${row.gradeKind}`)} ${row.romanStep}`.trim(),
                    },
                    { key: "bandRating", header: t(locale, "progressionRef.highScoreColumns.band"), numeric: true, render: (row) => formatRating(row.bandRating) },
                    { key: "totalRating", header: t(locale, "progressionRef.highScoreColumns.total"), numeric: true, render: (row) => formatRating(row.totalRating) },
                  ]}
                />
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
