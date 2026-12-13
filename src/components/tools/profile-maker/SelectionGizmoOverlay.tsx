"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  PROFILE_ELEMENT_MAX_SCALE,
  PROFILE_ELEMENT_MIN_SCALE,
  PROFILE_ROTATION_SNAP_DEGREES,
  PROFILE_ROTATION_SNAP_THRESHOLD,
} from "@/lib/profile-maker/constants";
import type {
  ProfileDocument,
  ProfileEditorSnapshot,
  ProfileLayer,
} from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";

type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

const HANDLE_SIGNS: Record<ResizeHandle, { sx: -1 | 0 | 1; sy: -1 | 0 | 1 }> = {
  nw: { sx: -1, sy: -1 },
  n: { sx: 0, sy: -1 },
  ne: { sx: 1, sy: -1 },
  e: { sx: 1, sy: 0 },
  se: { sx: 1, sy: 1 },
  s: { sx: 0, sy: 1 },
  sw: { sx: -1, sy: 1 },
  w: { sx: -1, sy: 0 },
};

const HANDLE_POSITIONS: Array<{
  id: ResizeHandle;
  left: string;
  top: string;
  ox: -1 | 0 | 1;
  oy: -1 | 0 | 1;
  cursor: string;
}> = [
  { id: "nw", left: "0%", top: "0%", ox: -1, oy: -1, cursor: "nwse-resize" },
  { id: "n", left: "50%", top: "0%", ox: 0, oy: -1, cursor: "ns-resize" },
  { id: "ne", left: "100%", top: "0%", ox: 1, oy: -1, cursor: "nesw-resize" },
  { id: "e", left: "100%", top: "50%", ox: 1, oy: 0, cursor: "ew-resize" },
  { id: "se", left: "100%", top: "100%", ox: 1, oy: 1, cursor: "nwse-resize" },
  { id: "s", left: "50%", top: "100%", ox: 0, oy: 1, cursor: "ns-resize" },
  { id: "sw", left: "0%", top: "100%", ox: -1, oy: 1, cursor: "nesw-resize" },
  { id: "w", left: "0%", top: "50%", ox: -1, oy: 0, cursor: "ew-resize" },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function normalizeDegrees(deg: number): number {
  let result = deg % 360;
  if (result > 180) result -= 360;
  if (result <= -180) result += 360;
  return result === 0 ? 0 : result;
}

export interface SelectionGizmoOverlayProps {
  layer: ProfileLayer;
  zoom: number;
  snapAngles: boolean;
  snapshotSource: { document: ProfileDocument; selectedLayerId: string | null };
  stageToCanvas: (clientX: number, clientY: number) => { x: number; y: number };
  onPreviewPatch: (id: string, patch: Partial<ProfileLayer>) => void;
  onCommitPatch: (
    id: string,
    patch: Partial<ProfileLayer>,
    baseSnapshot?: ProfileEditorSnapshot,
  ) => void;
  strings: ProfileMakerStrings;
}

interface ResizeSession {
  kind: "resize";
  pointerId: number;
  handle: ResizeHandle;
  startCanvas: { x: number; y: number };
  initX: number;
  initY: number;
  initWidth: number;
  initHeight: number;
  initScaleX: number;
  initScaleY: number;
  signX: -1 | 1;
  signY: -1 | 1;
  initRotation: number;
  preserveAspectRatio: boolean;
  baseSnapshot: ProfileEditorSnapshot;
  latestPatch: Partial<ProfileLayer> | null;
}

interface RotateSession {
  kind: "rotate";
  pointerId: number;
  centerX: number;
  centerY: number;
  baseSnapshot: ProfileEditorSnapshot;
  latestPatch: Partial<ProfileLayer> | null;
}

type GizmoSession = ResizeSession | RotateSession;

export default function SelectionGizmoOverlay({
  layer,
  zoom,
  snapAngles,
  snapshotSource,
  stageToCanvas,
  onPreviewPatch,
  onCommitPatch,
  strings,
}: SelectionGizmoOverlayProps) {
  const sessionRef = useRef<GizmoSession | null>(null);
  const [snapGuideAngle, setSnapGuideAngle] = useState<number | null>(null);
  const [activeRotation, setActiveRotation] = useState<number | null>(null);

  const safeZoom = Math.max(0.05, zoom);
  const invScale = 1 / safeZoom;
  const effWidth = Math.max(1, Math.abs(layer.width * layer.scaleX));
  const effHeight = Math.max(1, Math.abs(layer.height * layer.scaleY));
  const screenW = effWidth * safeZoom;
  const screenH = effHeight * safeZoom;
  const showSideHandles = screenW >= 72 && screenH >= 72;
  const isTinyBox = screenW < 44 || screenH < 44;
  const isCompactBox = !isTinyBox && (screenW < 84 || screenH < 84);
  const handleHitSize = isTinyBox ? 32 : isCompactBox ? 36 : 44;
  const outwardScreenPx = isTinyBox ? 14 : isCompactBox ? 10 : 0;
  const rotateStemPx = 30 + outwardScreenPx;
  const rotateCenterPx = 36 + outwardScreenPx;
  const visibleHandles = showSideHandles
    ? HANDLE_POSITIONS
    : HANDLE_POSITIONS.filter((h) => h.id.length === 2);

  const startResize = (
    handle: ResizeHandle,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (layer.locked) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const startCanvas = stageToCanvas(event.clientX, event.clientY);
    sessionRef.current = {
      kind: "resize",
      pointerId: event.pointerId,
      handle,
      startCanvas,
      initX: layer.x,
      initY: layer.y,
      initWidth: Math.max(1, layer.width),
      initHeight: Math.max(1, layer.height),
      initScaleX: Math.max(PROFILE_ELEMENT_MIN_SCALE, Math.abs(layer.scaleX)),
      initScaleY: Math.max(PROFILE_ELEMENT_MIN_SCALE, Math.abs(layer.scaleY)),
      signX: layer.scaleX < 0 ? -1 : 1,
      signY: layer.scaleY < 0 ? -1 : 1,
      initRotation: layer.rotation,
      preserveAspectRatio: layer.preserveAspectRatio,
      baseSnapshot: {
        document: snapshotSource.document,
        selectedLayerId: snapshotSource.selectedLayerId,
      },
      latestPatch: null,
    };
  };

  const startRotate = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (layer.locked) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    sessionRef.current = {
      kind: "rotate",
      pointerId: event.pointerId,
      centerX: layer.x,
      centerY: layer.y,
      baseSnapshot: {
        document: snapshotSource.document,
        selectedLayerId: snapshotSource.selectedLayerId,
      },
      latestPatch: null,
    };
    setActiveRotation(Math.round(layer.rotation));
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;

    const current = stageToCanvas(event.clientX, event.clientY);

    if (session.kind === "resize") {
      const { sx, sy } = HANDLE_SIGNS[session.handle];
      const dx = current.x - session.startCanvas.x;
      const dy = current.y - session.startCanvas.y;
      const negRad = (-session.initRotation * Math.PI) / 180;
      const cosN = Math.cos(negRad);
      const sinN = Math.sin(negRad);
      const localDx = dx * cosN - dy * sinN;
      const localDy = dx * sinN + dy * cosN;

      const oldW = session.initWidth * session.initScaleX;
      const oldH = session.initHeight * session.initScaleY;
      const targetW = sx !== 0 ? Math.max(1, oldW + sx * localDx) : oldW;
      const targetH = sy !== 0 ? Math.max(1, oldH + sy * localDy) : oldH;

      let nextScaleX = clamp(
        targetW / session.initWidth,
        PROFILE_ELEMENT_MIN_SCALE,
        PROFILE_ELEMENT_MAX_SCALE,
      );
      let nextScaleY = clamp(
        targetH / session.initHeight,
        PROFILE_ELEMENT_MIN_SCALE,
        PROFILE_ELEMENT_MAX_SCALE,
      );

      if (sx !== 0 && sy !== 0 && session.preserveAspectRatio) {
        const rx = targetW / oldW;
        const ry = targetH / oldH;
        const ratio = Math.abs(rx - 1) >= Math.abs(ry - 1) ? rx : ry;
        const minR = Math.max(
          PROFILE_ELEMENT_MIN_SCALE / session.initScaleX,
          PROFILE_ELEMENT_MIN_SCALE / session.initScaleY,
        );
        const maxR = Math.min(
          PROFILE_ELEMENT_MAX_SCALE / session.initScaleX,
          PROFILE_ELEMENT_MAX_SCALE / session.initScaleY,
        );
        const clampedRatio = clamp(ratio, minR, maxR);
        nextScaleX = session.initScaleX * clampedRatio;
        nextScaleY = session.initScaleY * clampedRatio;
      }

      const newW = session.initWidth * nextScaleX;
      const newH = session.initHeight * nextScaleY;
      const shiftLocalX = sx !== 0 ? (sx * (newW - oldW)) / 2 : 0;
      const shiftLocalY = sy !== 0 ? (sy * (newH - oldH)) / 2 : 0;

      const posRad = (session.initRotation * Math.PI) / 180;
      const cosP = Math.cos(posRad);
      const sinP = Math.sin(posRad);
      const nextX = session.initX + (shiftLocalX * cosP - shiftLocalY * sinP);
      const nextY = session.initY + (shiftLocalX * sinP + shiftLocalY * cosP);

      const patch: Partial<ProfileLayer> = {
        x: round2(nextX),
        y: round2(nextY),
        scaleX: round4(nextScaleX * session.signX),
        scaleY: round4(nextScaleY * session.signY),
      };
      session.latestPatch = patch;
      onPreviewPatch(layer.id, patch);
      return;
    }

    let deg =
      (Math.atan2(current.y - session.centerY, current.x - session.centerX) * 180) /
        Math.PI +
      90;
    deg = normalizeDegrees(deg);

    let snapped: number | null = null;
    if (snapAngles && !event.altKey) {
      const nearest =
        Math.round(deg / PROFILE_ROTATION_SNAP_DEGREES) *
        PROFILE_ROTATION_SNAP_DEGREES;
      if (Math.abs(deg - nearest) <= PROFILE_ROTATION_SNAP_THRESHOLD) {
        deg = normalizeDegrees(nearest);
        snapped = deg;
      }
    }

    setSnapGuideAngle(snapped);
    setActiveRotation(Math.round(deg));
    const patch: Partial<ProfileLayer> = { rotation: round2(deg) };
    session.latestPatch = patch;
    onPreviewPatch(layer.id, patch);
  };

  const endSession = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    sessionRef.current = null;
    setSnapGuideAngle(null);
    setActiveRotation(null);

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore capture release errors on detached elements.
    }

    if (session.latestPatch) {
      onCommitPatch(layer.id, session.latestPatch, session.baseSnapshot);
    }
  };

  return (
    <div className="pointer-events-none absolute inset-0 overflow-visible">
      {snapGuideAngle !== null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{
            left: layer.x,
            top: layer.y,
            width: 2400,
            height: 0,
            borderTop: `${Math.max(1, invScale)}px dashed var(--primary)`,
            transform: `translate(-50%, -50%) rotate(${snapGuideAngle - 90}deg)`,
          }}
        />
      )}

      <div
        className="pointer-events-none absolute"
        style={{
          left: layer.x,
          top: layer.y,
          width: effWidth,
          height: effHeight,
          transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
          border: `${Math.max(1.5, 1.5 * invScale)}px ${
            layer.locked ? "dashed" : "solid"
          } var(--primary)`,
        }}
      >
        {!layer.locked && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 bg-primary"
              style={{
                width: Math.max(1.5, 1.5 * invScale),
                height: rotateStemPx * invScale,
                top: -rotateStemPx * invScale,
                transform: "translateX(-50%)",
              }}
            />

            <button
              type="button"
              aria-label={strings.rotateHandleLabel}
              title={strings.rotateHandleLabel}
              onPointerDown={startRotate}
              onPointerMove={handlePointerMove}
              onPointerUp={endSession}
              onPointerCancel={endSession}
              className="pointer-events-auto absolute left-1/2 flex items-center justify-center bg-transparent p-0 text-primary"
              style={{
                width: 44,
                height: 44,
                top: -rotateCenterPx * invScale,
                transform: `translate(-50%, -50%) scale(${invScale})`,
                cursor: "grab",
                touchAction: "none",
              }}
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-primary bg-paper shadow-sm">
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
              </span>
            </button>

            {activeRotation !== null && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 rounded-[2px] bg-inverse px-1.5 py-0.5 text-xs font-medium text-inverse-ink"
                style={{
                  top: -(rotateCenterPx + 32) * invScale,
                  transform: `translate(-50%, -50%) scale(${invScale})`,
                  whiteSpace: "nowrap",
                }}
              >
                {`${activeRotation}\u00b0`}
              </div>
            )}

            {visibleHandles.map((handle) => {
              const offsetX = handle.ox * outwardScreenPx * invScale;
              const offsetY = handle.oy * outwardScreenPx * invScale;
              return (
                <button
                  key={handle.id}
                  type="button"
                  aria-label={`${strings.resizeHandleLabel}: ${handle.id}`}
                  onPointerDown={(e) => startResize(handle.id, e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endSession}
                  onPointerCancel={endSession}
                  className="pointer-events-auto absolute flex items-center justify-center bg-transparent p-0"
                  style={{
                    left: handle.left,
                    top: handle.top,
                    width: handleHitSize,
                    height: handleHitSize,
                    transform: `translate(${offsetX}px, ${offsetY}px) translate(-50%, -50%) scale(${invScale})`,
                    cursor: handle.cursor,
                    touchAction: "none",
                  }}
                >
                  <span className="block h-3 w-3 rounded-[2px] border border-primary bg-paper shadow-sm" />
                </button>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
