import type { ReactNode } from "react";

export function DetailList({ children }: { children: ReactNode }) {
  return <dl className="paper divide-y divide-divider px-3 sm:px-4">{children}</dl>;
}

export function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5 text-sm [overflow-wrap:anywhere]">
      <dt className="min-w-0 max-w-[45%] text-muted">{label}</dt>
      <dd className="min-w-0 text-right">{value}</dd>
    </div>
  );
}
