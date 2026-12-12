"use client";

import { useEffect, useRef, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { getTileDirection, getTileDisplayNumber } from "@/lib/song-puzzle/math";
import type { SlidePuzzleStep } from "@/lib/song-puzzle/types";

interface PuzzleStepListProps {
  locale: AppLocale;
  grid: number;
  steps: readonly SlidePuzzleStep[];
  currentStep: number;
  onSelectStep: (step: number) => void;
}

export default function PuzzleStepList({ locale, grid, steps, currentStep, onSelectStep }: PuzzleStepListProps) {
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeItem = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = list.current;
    const item = activeItem.current;
    if (!container || !item) return;
    const bottom = item.offsetTop + item.offsetHeight;
    if (item.offsetTop < container.scrollTop) container.scrollTop = item.offsetTop;
    else if (bottom > container.scrollTop + container.clientHeight) container.scrollTop = bottom - container.clientHeight;
  }, [currentStep, steps]);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  async function copySteps() {
    const text = steps.map((step) => `${step.index}. #${getTileDisplayNumber(step.tile, grid)} ${getTileDirection(step).arrow}`).join(" ");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const row = (index: number, label: string) => (
    <button
      key={index}
      type="button"
      ref={currentStep === index ? activeItem : null}
      aria-current={currentStep === index ? "step" : undefined}
      onClick={() => onSelectStep(index)}
      className="interactive flex min-h-10 w-full items-center gap-2 px-2 text-left text-sm aria-[current=step]:bg-primary-light aria-[current=step]:text-primary-text sm:px-4"
    >
      <span className="w-10 shrink-0 text-caption tabular-nums">#{index}</span>
      {label}
    </button>
  );

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 sm:px-4">
        <h3 className="text-label">{t(locale, "songPuzzle.textSteps")}</h3>
        <button type="button" onClick={copySteps} className="button button-flat button-small" aria-live="polite">
          {t(locale, copied ? "songPuzzle.stepsCopied" : "songPuzzle.copySteps")}
        </button>
      </div>
      <div ref={list} className="relative max-h-52 divide-y divide-divider overflow-y-auto overscroll-contain">
        {row(0, t(locale, "songPuzzle.stepInitial"))}
        {steps.map((step) => {
          const { arrow, dirKey } = getTileDirection(step);
          return row(step.index, t(locale, "songPuzzle.stepAction", {
            tile: getTileDisplayNumber(step.tile, grid),
            dir: `${arrow} ${t(locale, dirKey)}`,
          }));
        })}
      </div>
    </section>
  );
}
