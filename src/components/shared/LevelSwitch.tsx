"use client";

import { useId, type ReactNode } from "react";

export interface LevelSwitchProps {
  label: string;
  value: number;
  options: readonly number[];
  formatOption?: (option: number, index: number) => string;
  onChange: (value: number) => void;
  variant?: "segmented" | "slider";
  formatValue?: (value: number, index: number) => ReactNode;
  decreaseLabel?: string;
  increaseLabel?: string;
  maxLabel?: string;
}

export function levelIndex(options: readonly number[], value: number): number {
  const exact = options.indexOf(value);
  if (exact >= 0 || options.length === 0) return exact < 0 ? 0 : exact;
  let best = 0;
  options.forEach((option, index) => {
    if (Math.abs(option - value) < Math.abs((options[best] ?? option) - value)) best = index;
  });
  return best;
}

export default function LevelSwitch(props: LevelSwitchProps) {
  return props.variant === "slider" ? <SliderSwitch {...props} /> : <SegmentedSwitch {...props} />;
}

function SegmentedSwitch({ label, value, options, formatOption = String, onChange }: LevelSwitchProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className="text-label text-muted">{label}</span>
      <div role="group" aria-label={label} className="mn-level-switch toggle-group">
        {options.map((option, index) => (
          <button key={option} type="button" onClick={() => onChange(option)} aria-pressed={value === option} className="toggle-button tabular-nums">
            {formatOption(option, index)}
          </button>
        ))}
      </div>
    </div>
  );
}

function SliderSwitch({ label, value, options, formatOption = String, formatValue, onChange, decreaseLabel, increaseLabel, maxLabel }: LevelSwitchProps) {
  const labelId = useId();
  const last = options.length - 1;
  const index = levelIndex(options, value);
  const progress = last > 0 ? (index / last) * 100 : 100;
  const pick = (next: number) => {
    const option = options[Math.min(Math.max(next, 0), last)];
    if (option !== undefined && option !== value) onChange(option);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="text-label text-muted">{label}</span>
        <span className="text-label tabular-nums text-ink">{formatValue ? formatValue(value, index) : formatOption(options[index] ?? value, index)}</span>
      </div>
      <div className="flex items-center gap-2">
        <RoundButton label={decreaseLabel ?? ""} disabled={index <= 0} onClick={() => pick(index - 1)}>
          <path d="M5 12h14" />
        </RoundButton>
        <input
          type="range"
          min={0}
          max={Math.max(last, 0)}
          step={1}
          value={index}
          onChange={(event) => pick(Number(event.target.value))}
          aria-labelledby={labelId}
          aria-valuetext={formatOption(options[index] ?? value, index)}
          className="range min-w-0 flex-1"
          style={{ "--range-progress": `${progress}%` } as React.CSSProperties}
        />
        <RoundButton label={increaseLabel ?? ""} disabled={index >= last} onClick={() => pick(index + 1)}>
          <path d="M12 5v14M5 12h14" />
        </RoundButton>
        {maxLabel ? (
          <button type="button" disabled={index >= last} onClick={() => pick(last)} className="button button-flat">
            {maxLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function RoundButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="icon-button button-secondary"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}
