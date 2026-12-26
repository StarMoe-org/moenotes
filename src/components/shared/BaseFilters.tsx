"use client";

import Collapse from "@mui/material/Collapse";
import SortControl, { type SortControlProps } from "./SortControl";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";

export { default as FilterButton } from "@/components/shared/FilterButton";
export type { FilterButtonProps } from "@/components/shared/FilterButton";
export * from "@/components/shared/filters";

export interface BaseFiltersProps {
  variant?: "card" | "plain";
  locale?: AppLocale;
  sort?: SortControlProps;
  title?: string;
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchLabel?: string;
  searchPlaceholder?: string;
  resultCount?: number;
  totalCount?: number;
  hasActiveFilters?: boolean;
  onReset?: () => void;
  resetLabel?: string;
  expandLabel?: string;
  children: ReactNode;
  disableCollapse?: boolean;
  /** Hide the built-in search when the caller already renders its own. */
  hideSearch?: boolean;
}

export interface FilterSectionProps {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}

export interface FilterToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

export function FilterSection({ title, aside, children }: FilterSectionProps) {
  return (
    <div>
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3">
        <span className="block text-label text-muted">{title}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

export function FilterToggle({ checked, onChange, label }: FilterToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="interactive flex min-h-12 w-full items-center justify-between gap-4 rounded px-4 text-left text-base text-ink"
    >
      <span className="min-w-0">{label}</span>
      <span aria-hidden="true" className={`switch ${checked ? "switch-on" : ""}`}>
        <span className="switch-thumb" />
      </span>
    </button>
  );
}

interface FilterSearchInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function FilterSearchInput({ id, value, onChange, placeholder }: FilterSearchInputProps) {
  const [localValue, setLocalValue] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  const isComposingRef = useRef(false);

  if (value !== prevValue) {
    setPrevValue(value);
    setLocalValue(value);
  }

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true;
  }, []);

  const handleCompositionEnd = useCallback(
    (e: React.CompositionEvent<HTMLInputElement>) => {
      isComposingRef.current = false;
      const nextValue = e.currentTarget.value;
      setLocalValue(nextValue);
      onChange(nextValue);
    },
    [onChange]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextValue = e.target.value;
      setLocalValue(nextValue);
      if (!isComposingRef.current) {
        onChange(nextValue);
      }
    },
    [onChange]
  );

  return (
    <input
      id={id}
      type="search"
      placeholder={placeholder}
      value={localValue}
      onChange={handleChange}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      className="text-field h-11 pl-10 pr-2"
    />
  );
}

export default function BaseFilters({
  variant = "plain",
  locale,
  sort,
  title = "",
  searchValue,
  onSearchChange,
  searchLabel = "",
  searchPlaceholder,
  resultCount,
  totalCount,
  hasActiveFilters = false,
  onReset,
  resetLabel = "",
  expandLabel = "",
  children,
  disableCollapse = false,
  hideSearch = false,
}: BaseFiltersProps) {
  const [collapsed, setCollapsed] = useState(!disableCollapse);
  const [isDesktop, setIsDesktop] = useState(false);
  const contentId = useId();
  const isExpanded = disableCollapse || isDesktop || !collapsed;

  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const handleChange = () => setIsDesktop(query.matches);
    handleChange();
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);

  const filtering = resultCount !== undefined && resultCount !== totalCount;
  const count = totalCount === undefined ? null
    : locale ? t(locale, filtering ? "filter.count" : "filter.total", { filtered: resultCount ?? totalCount, total: totalCount })
    : filtering ? `${resultCount} / ${totalCount}` : `${totalCount}`;

  const filterControls = (
    <div className="space-y-4">
      {!hideSearch && <div className="relative">
        <label className="sr-only" htmlFor={`${contentId}-search`}>{searchLabel || searchPlaceholder}</label>
        <Icon name="search" className="pointer-events-none absolute left-1 top-1/2 h-6 w-6 -translate-y-1/2 text-muted" />
        <FilterSearchInput id={`${contentId}-search`} placeholder={searchPlaceholder ?? searchLabel} value={searchValue} onChange={onSearchChange} />
      </div>}

      {(totalCount !== undefined || hasActiveFilters) && (
        <div className="flex min-h-10 items-center justify-between gap-3 px-1" aria-live="polite">
          <span className="text-label text-muted">{count}</span>
          {hasActiveFilters && onReset && (
            <button
              type="button"
              className="button button-flat"
              onClick={() => {
                if (!hideSearch) document.getElementById(`${contentId}-search`)?.focus({ preventScroll: true });
                onReset();
              }}
            >
              {resetLabel}
            </button>
          )}
        </div>
      )}

      {sort && <SortControl {...sort} />}

      <div className="space-y-4">{children}</div>
    </div>
  );

  if (variant === "plain") {
    return <div className="w-full">{filterControls}</div>;
  }

  return (
    <div className="w-full max-w-full overflow-hidden rounded border border-divider bg-page">
      <button
        type="button"
        className={`interactive flex min-h-12 w-full select-none items-center justify-between gap-3 px-4 text-left ${disableCollapse ? "cursor-default" : "lg:cursor-default"}`}
        onClick={() => !disableCollapse && !isDesktop && setCollapsed((value) => !value)}
        disabled={disableCollapse}
        aria-expanded={isExpanded}
        aria-controls={contentId}
      >
        <span className="flex min-w-0 items-center gap-3 text-subtitle text-ink">
          <Icon name="filter" className="h-6 w-6 shrink-0 text-muted" />
          <span className="truncate">{title}</span>
          {hasActiveFilters && collapsed && <span className="h-2 w-2 shrink-0 rounded-full bg-primary lg:hidden" />}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {count !== null && <span className="text-label text-muted">{count}</span>}
          {!disableCollapse && <Icon name="chevronDown" className={`h-6 w-6 text-muted transition-transform duration-200 lg:hidden ${isExpanded ? "rotate-180" : ""}`} />}
        </span>
      </button>

      <Collapse id={contentId} in={isExpanded} inert={!isExpanded}>
        <div className="border-t border-divider p-4 sm:p-5">{filterControls}</div>
      </Collapse>

      {collapsed && !disableCollapse && (
        <button
          type="button"
          className="interactive flex min-h-10 w-full items-center justify-center gap-1 border-t border-divider text-label text-primary lg:hidden"
          onClick={() => setCollapsed(false)}
          aria-expanded={isExpanded}
          aria-controls={contentId}
        >
          <Icon name="chevronDown" className="h-[18px] w-[18px]" />
          {expandLabel}
        </button>
      )}
    </div>
  );
}
