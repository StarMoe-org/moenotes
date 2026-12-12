"use client";

import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { SLIDE_PUZZLE_GRIDS, type SlidePuzzleIndexItem, type SlidePuzzleMeta } from "@/lib/song-puzzle/types";

interface PuzzleMetaCardProps {
  locale: AppLocale;
  currentGrid: number;
  availableGrids: readonly number[];
  meta: SlidePuzzleMeta | SlidePuzzleIndexItem | null;
  onGridChange: (grid: number) => void;
}

export default function PuzzleMetaCard({ locale, currentGrid, availableGrids, meta, onGridChange }: PuzzleMetaCardProps) {
  const label = t(locale, "songPuzzle.gridSize");
  const quality = meta?.quality === "optimal" ? "qualityOptimal" : meta?.quality === "near-optimal" ? "qualityNearOptimal" : "qualityHeuristic";

  return (
    <div className="space-y-2 p-2 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-label text-ink">{label}</span>
        <div className="toggle-group" role="group" aria-label={label}>
          {SLIDE_PUZZLE_GRIDS.map((grid) => (
            <button
              key={grid}
              type="button"
              disabled={!availableGrids.includes(grid)}
              aria-pressed={grid === currentGrid}
              onClick={() => onGridChange(grid)}
              className="toggle-button px-2"
            >
              {grid}×{grid}
            </button>
          ))}
        </div>
      </div>
      {meta && (
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted">
          <span className="text-primary">{t(locale, `songPuzzle.${quality}`)}</span>
          {meta.solver && <span className="font-mono [overflow-wrap:anywhere]">{meta.solver}</span>}
          <span className="ml-auto tabular-nums">{meta.solutionLength} {t(locale, "songPuzzle.stepsUnit")}</span>
        </div>
      )}
    </div>
  );
}
