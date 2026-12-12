"use client";

import type { CSSProperties, ReactNode } from "react";

export interface FilterButtonProps {
  active: boolean;
  onClick: () => void;
  activeBg?: string;
  activeColor?: string;
  children: ReactNode;
}

export default function FilterButton({ active, onClick, activeBg, activeColor, children }: FilterButtonProps) {
  const style: CSSProperties | undefined = active && activeBg ? { background: activeBg, color: activeColor ?? "var(--on-primary)", borderColor: "transparent" } : undefined;
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="filter-option" style={style}>
      {children}
    </button>
  );
}
