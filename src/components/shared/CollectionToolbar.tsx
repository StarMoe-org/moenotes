"use client";

import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { useQuickFilterState } from "@/lib/filter/use-quick-filter";
import { Icon } from "./icons";

interface FilterControl {
  expanded: boolean;
  onToggle: () => void;
  controls: string;
}

interface Props {
  locale: AppLocale;
  leading?: ReactNode;
  children?: ReactNode;
  filter?: FilterControl | false;
}

export default function CollectionToolbar({ locale, leading, children, filter }: Props) {
  return (
    <div className="collection-toolbar mb-2 flex min-w-0 flex-wrap items-center gap-2">
      {leading}
      <div className="ml-auto flex min-w-0 max-w-full items-center justify-end gap-2">
        {children}
        {filter !== false && <CollectionFilter locale={locale} filter={filter} />}
      </div>
    </div>
  );
}

export function CollectionFilter({ locale, filter }: { locale: AppLocale; filter?: FilterControl | undefined }) {
  const drawer = useQuickFilterState();
  const expanded = filter ? filter.expanded : drawer.isOpen;
  const label = t(locale, "filter.title");
  return (
    <button
      type="button"
      className="button button-outline collection-filter"
      onClick={filter ? filter.onToggle : drawer.toggle}
      aria-controls={filter ? filter.controls : expanded ? "filter-drawer" : undefined}
      aria-expanded={expanded}
      aria-label={label}
      title={label}
    >
      <Icon name="filter" />
    </button>
  );
}
