"use client";

import type { CSSProperties, ReactNode } from "react";

interface Props {
  title: ReactNode;
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  strap?: { main: string; sub?: string | undefined } | null | undefined;
  media?: ReactNode;
  long?: boolean;
  children?: ReactNode;
}

export default function DetailHero({ title, eyebrow, subtitle, strap, media, long = false, children }: Props) {
  const strapStyle = strap ? ({ "--mn-strap-main": strap.main, "--mn-strap-sub": strap.sub || strap.main } as CSSProperties) : undefined;
  return (
    <header className={`flex min-w-0 items-center gap-4 ${strap ? "mn-detail-hero pl-3" : ""}`} style={strapStyle}>
      {media}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {eyebrow && <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-label text-muted">{eyebrow}</div>}
        <h1 className={`text-heading break-words ${long ? "text-balance" : ""}`}>{title}</h1>
        {subtitle && subtitle !== title && <div className="text-sm text-muted">{subtitle}</div>}
        {children}
      </div>
    </header>
  );
}
