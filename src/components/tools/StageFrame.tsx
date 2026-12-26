import type { ReactNode, RefObject } from "react";
import type { FullscreenMode } from "@/lib/browser/use-stage-fullscreen";

const FRAME_CLASSES: Record<FullscreenMode, string> = {
  off: "overflow-hidden rounded-[2px] bg-black",
  native: "flex items-center justify-center bg-black",
  page: "fixed inset-0 z-[1300] m-0 flex items-center justify-center bg-black",
};
const PAGE_PADDING = "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
const FULLSCREEN_WIDTH = "min(100%, calc((100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom)) * 16 / 9))";

interface StageFrameProps {
  frameRef: RefObject<HTMLDivElement | null>;
  label: string;
  fullscreen: FullscreenMode;
  /** Nothing in it can be selected. */
  still?: boolean;
  /** Fullscreen takes the screen's own shape instead of 16:9. */
  fill?: boolean;
  children: ReactNode;
}

export default function StageFrame({ frameRef, label, fullscreen, still = false, fill = false, children }: StageFrameProps) {
  const filled = fill && fullscreen !== "off";
  return (
    <>
      {fullscreen === "page" && <div className="aspect-video w-full" aria-hidden="true" />}
      <div
        ref={frameRef}
        role="region"
        aria-label={label}
        className={`${FRAME_CLASSES[fullscreen]} touch-manipulation [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] ${still ? "select-none" : ""}`}
        style={fullscreen === "page" ? { padding: PAGE_PADDING } : undefined}
      >
        <div
          className={`relative w-full ${filled ? "h-full" : "aspect-video"}`}
          style={fullscreen === "off" || filled ? undefined : { width: FULLSCREEN_WIDTH }}
        >
          {children}
        </div>
      </div>
    </>
  );
}

export function StageMessage({ children, dim = false }: { children: ReactNode; dim?: boolean }) {
  return (
    <div className={`absolute inset-0 z-10 flex flex-col items-center justify-center-safe overflow-y-auto overscroll-contain p-2 text-center [&>*]:shrink-0 [&_.loader-label]:text-white! ${dim ? "bg-black/75" : ""}`}>
      {children}
    </div>
  );
}

export function StageProgress({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemax={max} aria-valuenow={Math.min(value, max)} className="mt-2 h-1 w-48 max-w-full overflow-hidden bg-white/20">
      <div className="h-full bg-primary" style={{ width: `${Math.min(100, Math.round((value / max) * 100))}%` }} />
    </div>
  );
}
