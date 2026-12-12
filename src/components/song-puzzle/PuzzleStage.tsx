"use client";

import { getTileBackgroundPosition, getTileDisplayNumber } from "@/lib/song-puzzle/math";
import type { SlidePuzzleStep } from "@/lib/song-puzzle/types";

export type PuzzleOverlayMode = "picture" | "numbered" | "numbersOnly";

interface PuzzleStageProps {
  jacketUrl: string;
  grid: number;
  board: number[][];
  goal: number[][];
  isSolved: boolean;
  overlayMode: PuzzleOverlayMode;
  lastStep: SlidePuzzleStep | null;
}

export default function PuzzleStage({ jacketUrl, grid, board, goal, isSolved, overlayMode, lastStep }: PuzzleStageProps) {
  const tracks = `repeat(${grid}, minmax(0, 1fr))`;
  const showPicture = overlayMode !== "numbersOnly";
  return (
    <div
      className="mx-auto grid aspect-square w-full max-w-[500px] select-none gap-0.5 overflow-hidden rounded-[2px] bg-divider p-0.5"
      style={{ gridTemplateColumns: tracks, gridTemplateRows: tracks }}
    >
      {board.flat().map((value, index) => {
        const row = Math.floor(index / grid);
        const col = index % grid;
        const target = goal[row]?.[col];
        const blank = value < 0;
        if (blank && (!isSolved || !showPicture)) {
          return (
            <span key={index} className="grid place-items-center bg-page text-caption text-muted">
              {target !== -1 && index + 1}
            </span>
          );
        }

        const home = value === target;
        const number = getTileDisplayNumber(value, grid);
        // Tile values start at the bottom left, while the board starts at the top left.
        const slice = blank ? (grid - row - 1) * grid + col : value;
        return (
          <span
            key={index}
            className={`relative grid place-items-center bg-subtle bg-no-repeat ${home ? "text-primary" : "text-ink"} ${lastStep?.tile === value ? "outline-2 -outline-offset-2 outline-primary" : home ? "outline-1 -outline-offset-1 outline-primary/60" : ""}`}
            style={showPicture ? {
              backgroundImage: `url("${jacketUrl}")`,
              backgroundSize: `${grid * 100}% ${grid * 100}%`,
              backgroundPosition: getTileBackgroundPosition(slice, grid).css,
            } : undefined}
          >
            {!blank && overlayMode === "numbered" && (
              <span className={`absolute bottom-0 right-0 rounded-[2px] px-1 text-caption tabular-nums ${home ? "bg-primary text-on-primary" : "bg-page text-ink"}`}>
                {number}
              </span>
            )}
            {!showPicture && <span className="text-subtitle tabular-nums">{number}</span>}
          </span>
        );
      })}
    </div>
  );
}
