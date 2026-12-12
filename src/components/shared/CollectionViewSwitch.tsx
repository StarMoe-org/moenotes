"use client";

import type { ReactNode } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { CollectionView } from "@/lib/collection/use-collection-view";

export { useCollectionView, collectionViews, type CollectionView, type CollectionViewOptions } from "@/lib/collection/use-collection-view";

const ICONS: Record<CollectionView, ReactNode> = {
  card: <><rect x="1" y="1" width="6" height="8" rx="1" /><rect x="9" y="1" width="6" height="8" rx="1" /><rect x="1" y="11" width="6" height="4" rx="1" /><rect x="9" y="11" width="6" height="4" rx="1" /></>,
  square: <><rect x="1" y="1" width="4" height="4" rx=".8" /><rect x="6" y="1" width="4" height="4" rx=".8" /><rect x="11" y="1" width="4" height="4" rx=".8" /><rect x="1" y="6" width="4" height="4" rx=".8" /><rect x="6" y="6" width="4" height="4" rx=".8" /><rect x="11" y="6" width="4" height="4" rx=".8" /><rect x="1" y="11" width="4" height="4" rx=".8" /><rect x="6" y="11" width="4" height="4" rx=".8" /><rect x="11" y="11" width="4" height="4" rx=".8" /></>,
  grid: <><rect x="1" y="1" width="6" height="6" rx="1.2" /><rect x="9" y="1" width="6" height="6" rx="1.2" /><rect x="1" y="9" width="6" height="6" rx="1.2" /><rect x="9" y="9" width="6" height="6" rx="1.2" /></>,
  list: <><rect x="1" y="2" width="3" height="3" rx=".8" /><rect x="5.5" y="2.5" width="9.5" height="2" rx="1" /><rect x="1" y="6.5" width="3" height="3" rx=".8" /><rect x="5.5" y="7" width="9.5" height="2" rx="1" /><rect x="1" y="11" width="3" height="3" rx=".8" /><rect x="5.5" y="11.5" width="9.5" height="2" rx="1" /></>,
  table: <><rect x="1" y="1.5" width="14" height="3" rx=".8" /><rect x="1" y="6" width="4" height="2.5" rx=".6" /><rect x="6" y="6" width="9" height="2.5" rx=".6" /><rect x="1" y="10" width="4" height="2.5" rx=".6" /><rect x="6" y="10" width="9" height="2.5" rx=".6" /></>,
  progress: <><path d="M2 8.2 5.4 11.6 14 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><rect x="1.5" y="13" width="13" height="1.8" rx=".9" /></>,
};

export interface CollectionViewSwitchProps<V extends CollectionView> {
  locale: AppLocale;
  views: readonly V[];
  value: V;
  onChange: (view: V) => void;
  label?: string;
  labels?: Partial<Record<V, string>>;
}

export default function CollectionViewSwitch<V extends CollectionView>({ locale, views, value, onChange, label, labels }: CollectionViewSwitchProps<V>) {
  return (
    <div className="toggle-group collection-views" role="group" aria-label={label ?? t(locale, "collectionView.label")}>
      {views.map((view) => {
        const text = labels?.[view] ?? t(locale, `collectionView.${view}`);
        return (
          <button
            key={view}
            type="button"
            onClick={() => onChange(view)}
            aria-pressed={view === value}
            aria-label={text}
            title={text}
            className="toggle-button"
          >
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">{ICONS[view]}</svg>
          </button>
        );
      })}
    </div>
  );
}
