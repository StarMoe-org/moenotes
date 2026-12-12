"use client";

import Slider from "@mui/material/Slider";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { PuzzleOverlayMode } from "./PuzzleStage";

interface PuzzleControlsProps {
  locale: AppLocale;
  currentStep: number;
  totalSteps: number;
  isPlaying: boolean;
  speed: number;
  overlayMode: PuzzleOverlayMode;
  onPlayPause: () => void;
  onSeek: (step: number) => void;
  onSpeedChange: (speed: number) => void;
  onOverlayModeChange: (mode: PuzzleOverlayMode) => void;
}

const modes = [
  ["picture", "modePicture"],
  ["numbered", "modeNumbered"],
  ["numbersOnly", "modeNumbersOnly"],
] as const;

function StepButton({ label, path, disabled, onClick }: { label: string; path: string; disabled: boolean; onClick: () => void }) {
  return (
    <IconButton onClick={onClick} disabled={disabled} title={label} aria-label={label}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={path} />
      </svg>
    </IconButton>
  );
}

export default function PuzzleControls({
  locale, currentStep, totalSteps, isPlaying, speed, overlayMode,
  onPlayPause, onSeek, onSpeedChange, onOverlayModeChange,
}: PuzzleControlsProps) {
  const atStart = currentStep <= 0;
  const atEnd = currentStep >= totalSteps;
  const progress = t(locale, "songPuzzle.stepProgress");
  const playLabel = t(locale, isPlaying ? "songPuzzle.pause" : "songPuzzle.play");

  return (
    <div className="min-w-0 p-2 sm:px-4">
      <div className="flex items-center justify-between gap-2 text-label">
        <span>{progress}</span>
        <span className="tabular-nums text-muted">{currentStep} / {totalSteps}</span>
      </div>
      <div className="mx-2">
        <Slider
          value={currentStep}
          min={0}
          max={Math.max(1, totalSteps)}
          step={1}
          disabled={totalSteps <= 0}
          onChange={(_, value) => { if (typeof value === "number") onSeek(value); }}
          aria-label={progress}
        />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-between">
        <div className="flex max-w-full items-center justify-center">
          <StepButton label={t(locale, "songPuzzle.reset")} path="M19 20 9 12l10-8v16zM5 19V5" disabled={atStart} onClick={() => onSeek(0)} />
          <StepButton label={t(locale, "songPuzzle.prevStep")} path="m15 18-6-6 6-6" disabled={atStart} onClick={() => onSeek(currentStep - 1)} />
          <Button variant="contained" onClick={onPlayPause} disabled={!totalSteps} aria-label={playLabel} title={playLabel}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d={isPlaying ? "M6 19h4V5H6v14zm8-14v14h4V5h-4z" : "M8 5v14l11-7z"} />
            </svg>
          </Button>
          <StepButton label={t(locale, "songPuzzle.nextStep")} path="m9 18 6-6-6-6" disabled={atEnd} onClick={() => onSeek(currentStep + 1)} />
          <StepButton label={t(locale, "songPuzzle.jumpToEnd")} path="m5 4 10 8-10 8V4zM19 5v14" disabled={atEnd} onClick={() => onSeek(totalSteps)} />
        </div>
        <div className="toggle-group" role="group" aria-label={t(locale, "storyPlayer.controls.speed")}>
          {[0.5, 1, 2, 4].map((value) => (
            <button key={value} type="button" className="toggle-button px-2" aria-pressed={speed === value} onClick={() => onSpeedChange(value)}>
              {value}×
            </button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={t(locale, "songPuzzle.displayMode")} className="toggle-group mt-2 w-full">
        {modes.map(([mode, key]) => (
          <button key={mode} type="button" className="toggle-button px-2" aria-pressed={overlayMode === mode} onClick={() => onOverlayModeChange(mode)}>
            {t(locale, `songPuzzle.${key}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
