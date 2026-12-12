"use client";

import type { KeyboardEvent, ReactNode } from "react";

export function rovingStep(key: string, index: number, count: number): number | null {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  return step === 0 ? null : (Math.max(index, 0) + step + count) % count;
}

export interface PrimaryTab<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
}

interface PrimaryTabsProps<T extends string> {
  tabs: ReadonlyArray<PrimaryTab<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  tabId: (value: T) => string;
  panelId: string;
  className?: string;
}

export default function PrimaryTabs<T extends string>({ tabs, value, onChange, label, tabId, panelId, className = "" }: PrimaryTabsProps<T>) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = rovingStep(event.key, tabs.findIndex((tab) => tab.value === value), tabs.length);
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next]!.value;
    onChange(tab);
    document.getElementById(tabId(tab))?.focus();
  };

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={`tabs ${className}`}>
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={tabId(tab.value)}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.value)}
            className={`tab flex-1 ${tab.icon ? "h-16" : "h-12"}`}
          >
            <span className="flex flex-col items-center gap-1">
              {tab.icon}
              {tab.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
