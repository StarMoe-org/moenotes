"use client";

import {
  memo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Icon } from "@/components/shared/icons";
import { PROFILE_MAX_ITEMS } from "@/lib/profile-maker/constants";
import type {
  ProfileEditorActions,
  ProfileImageSourceRef,
  ProfileLayer,
  ProfileShapeLayer,
} from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";

export interface LayerListPanelProps {
  layers: readonly ProfileLayer[];
  selectedLayerId: string | null;
  actions: ProfileEditorActions;
  resolveSourceUrl: (source: ProfileImageSourceRef) => string | null;
  strings: ProfileMakerStrings;
}

const WHITE_THUMB_STYLE = {
  backgroundColor: "#394150",
  backgroundImage:
    "conic-gradient(#475163 25%, transparent 0 50%, #475163 0 75%, transparent 0)",
  backgroundSize: "10px 10px",
} as const;

function ShapeThumbSvg({ layer }: { layer: ProfileShapeLayer }) {
  const fill = layer.fillColor || "currentColor";
  const stroke = layer.outlineThickness > 0 ? layer.outlineColor : "none";
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      {layer.shape === "circle" && (
        <circle cx="12" cy="12" r="8.5" fill={fill} stroke={stroke} strokeWidth="2" />
      )}
      {layer.shape === "square" && (
        <rect x="4" y="4" width="16" height="16" rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />
      )}
      {layer.shape === "star" && (
        <polygon
          points="12 3 14.9 8.8 21.3 9.7 16.6 14.2 17.7 20.6 12 17.6 6.3 20.6 7.4 14.2 2.7 9.7 9.1 8.8"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}
      {layer.shape === "heart" && (
        <path
          d="M12 20s-7.5-4.8-9-9.5C1.9 7 4.4 4 7.7 4c1.9 0 3.5 1 4.3 2.4C12.8 5 14.4 4 16.3 4 19.6 4 22.1 7 21 10.5 19.5 15.2 12 20 12 20Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.5"
        />
      )}
      {layer.shape === "speechBubble" && (
        <path
          d="M4 5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function LayerPreviewThumb({
  layer,
  resolveSourceUrl,
  kindLabel,
}: {
  layer: ProfileLayer;
  resolveSourceUrl: (source: ProfileImageSourceRef) => string | null;
  kindLabel: string;
}) {
  if (layer.kind === "image") {
    const src = resolveSourceUrl(layer.source);
    const isWhite = layer.source.variant === "white";
    return (
      <span
        className={`${
          isWhite ? "" : "transparency-grid"
        } relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-divider`}
        style={isWhite ? WHITE_THUMB_STYLE : undefined}
        title={kindLabel}
      >
        {src ? (
          <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-contain"
          />
        ) : (
          <svg
            className="h-3.5 w-3.5 text-muted"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
          </svg>
        )}
      </span>
    );
  }

  if (layer.kind === "text") {
    return (
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-divider bg-subtle text-xs font-semibold"
        style={{ color: layer.color }}
        title={kindLabel}
      >
        T
      </span>
    );
  }

  return (
    <span
      className="transparency-grid flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-divider"
      title={kindLabel}
    >
      <ShapeThumbSvg layer={layer} />
    </span>
  );
}

interface DragReorderState {
  pointerId: number;
  layerId: string;
  fromRevIndex: number;
  insertSlot: number;
}

export default memo(function LayerListPanel({
  layers,
  selectedLayerId,
  actions,
  resolveSourceUrl,
  strings,
}: LayerListPanelProps) {
  const reversedLayers = [...layers].reverse();
  const count = layers.length;
  const atLayerLimit = count >= PROFILE_MAX_ITEMS;
  const selectedIndex =
    selectedLayerId !== null
      ? layers.findIndex((layer) => layer.id === selectedLayerId)
      : -1;
  const selectedLayer =
    selectedIndex >= 0 ? (layers[selectedIndex] ?? null) : null;
  const isAtTop = !selectedLayer || selectedIndex === count - 1;
  const isAtBottom = !selectedLayer || selectedIndex === 0;

  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  if (rowRefs.current.length > count) {
    rowRefs.current.length = count;
  }
  const dragRef = useRef<DragReorderState | null>(null);
  const [dragVisual, setDragVisual] = useState<{
    layerId: string;
    fromRevIndex: number;
    insertSlot: number;
  } | null>(null);

  const computeInsertSlot = (clientY: number): number => {
    for (let i = 0; i < count; i += 1) {
      const row = rowRefs.current[i];
      if (!row) continue;
      const rect = row.getBoundingClientRect();
      const midY = (rect.top + rect.bottom) / 2;
      if (clientY < midY) return i;
    }
    return count;
  };

  const handleGripPointerDown = (
    layerId: string,
    fromRevIndex: number,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (count <= 1 || event.button === 2) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    actions.selectLayer(layerId);

    const nextDrag: DragReorderState = {
      pointerId: event.pointerId,
      layerId,
      fromRevIndex,
      insertSlot: fromRevIndex,
    };
    dragRef.current = nextDrag;
    setDragVisual({
      layerId,
      fromRevIndex,
      insertSlot: fromRevIndex,
    });
  };

  const handleGripPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const listEl = listRef.current;
    if (listEl) {
      const listRect = listEl.getBoundingClientRect();
      if (event.clientY < listRect.top + 24) {
        listEl.scrollTop -= 8;
      } else if (event.clientY > listRect.bottom - 24) {
        listEl.scrollTop += 8;
      }
    }

    const nextSlot = computeInsertSlot(event.clientY);
    if (nextSlot !== drag.insertSlot) {
      drag.insertSlot = nextSlot;
      setDragVisual({
        layerId: drag.layerId,
        fromRevIndex: drag.fromRevIndex,
        insertSlot: nextSlot,
      });
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>, commit: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore capture release errors on detached elements.
    }

    dragRef.current = null;
    setDragVisual(null);

    if (!commit) return;
    const targetRevIndex =
      drag.insertSlot > drag.fromRevIndex
        ? drag.insertSlot - 1
        : drag.insertSlot;
    if (targetRevIndex === drag.fromRevIndex) return;

    const fromModelIndex = count - 1 - drag.fromRevIndex;
    const toModelIndex = count - 1 - targetRevIndex;
    actions.reorderLayers(fromModelIndex, toModelIndex);
  };

  return (
    <section
      aria-label={strings.layersHeading}
      className="outlined-card flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-2.5 py-1 lg:px-3 lg:py-1.5">
        <div className="flex items-center gap-2">
          <h2 className="hidden text-label font-medium text-ink lg:block">
            {strings.layersHeading}
          </h2>
          <span className="rounded-[2px] bg-subtle px-1.5 py-0.5 text-xs text-muted">
            {`${count} / ${PROFILE_MAX_ITEMS}`}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={actions.showAllLayers}
            disabled={layers.every((layer) => layer.visible)}
            className="button button-small text-xs"
          >
            {strings.showAllLayers}
          </button>
          <button
            type="button"
            onClick={actions.unlockAllLayers}
            disabled={layers.every((layer) => !layer.locked)}
            className="button button-small text-xs"
          >
            {strings.unlockAllLayers}
          </button>
        </div>
      </div>

      {/* Persistent layer order bar prevents list height jumps on selection change */}
      <div className="flex items-center justify-between gap-1 border-b border-divider bg-subtle px-2 py-0.5">
        <span className="min-w-0 truncate px-1 text-xs text-muted">
          {selectedLayer ? selectedLayer.name : strings.dragToReorder}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title={strings.bringToFront}
            aria-label={strings.bringToFront}
            disabled={!selectedLayer || isAtTop}
            onClick={() =>
              selectedLayer && actions.moveLayerStep(selectedLayer.id, "front")
            }
            className="icon-button icon-button-small"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 4h14" />
              <path d="M12 20V8" />
              <path d="m7 13 5-5 5 5" />
            </svg>
          </button>
          <button
            type="button"
            title={strings.moveForward}
            aria-label={strings.moveForward}
            disabled={!selectedLayer || isAtTop}
            onClick={() =>
              selectedLayer && actions.moveLayerStep(selectedLayer.id, "forward")
            }
            className="icon-button icon-button-small"
          >
            <Icon name="chevronUp" className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title={strings.moveBackward}
            aria-label={strings.moveBackward}
            disabled={!selectedLayer || isAtBottom}
            onClick={() =>
              selectedLayer && actions.moveLayerStep(selectedLayer.id, "backward")
            }
            className="icon-button icon-button-small"
          >
            <Icon name="chevronDown" className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title={strings.sendToBack}
            aria-label={strings.sendToBack}
            disabled={!selectedLayer || isAtBottom}
            onClick={() =>
              selectedLayer && actions.moveLayerStep(selectedLayer.id, "back")
            }
            className="icon-button icon-button-small"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 20h14" />
              <path d="M12 4v12" />
              <path d="m7 11 5 5 5-5" />
            </svg>
          </button>
        </div>
      </div>

      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto divide-y divide-divider"
      >
        {reversedLayers.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted">
            {strings.noLayers}
          </p>
        ) : (
          reversedLayers.map((layer, revIndex) => {
            const isSelected = layer.id === selectedLayerId;
            const isDragging = dragVisual?.layerId === layer.id;
            const isActiveDropNoop =
              dragVisual !== null &&
              (dragVisual.insertSlot === dragVisual.fromRevIndex ||
                dragVisual.insertSlot === dragVisual.fromRevIndex + 1);
            const dropLineTop =
              dragVisual !== null &&
              !isActiveDropNoop &&
              dragVisual.insertSlot === revIndex;
            const dropLineBottom =
              dragVisual !== null &&
              !isActiveDropNoop &&
              revIndex === count - 1 &&
              dragVisual.insertSlot === count;

            const kindLabel =
              layer.kind === "image"
                ? strings.layerKindImage
                : layer.kind === "text"
                  ? strings.layerKindText
                  : strings.layerKindShape;
            const opacityPct = Math.round(layer.opacity * 100);

            return (
              <div
                key={layer.id}
                ref={(el) => {
                  rowRefs.current[revIndex] = el;
                }}
                style={
                  dropLineTop
                    ? { boxShadow: "inset 0 2px 0 var(--primary)" }
                    : dropLineBottom
                      ? { boxShadow: "inset 0 -2px 0 var(--primary)" }
                      : undefined
                }
                className={`flex min-h-[44px] items-center gap-1.5 px-1.5 py-1 transition-opacity ${
                  isSelected
                    ? "bg-primary-light text-primary-text"
                    : "bg-paper text-ink hover:bg-subtle/60"
                } ${isDragging ? "opacity-45" : ""}`}
              >
                <button
                  type="button"
                  disabled={count <= 1}
                  title={strings.dragToReorder}
                  aria-label={strings.dragToReorder}
                  onPointerDown={(e) => handleGripPointerDown(layer.id, revIndex, e)}
                  onPointerMove={handleGripPointerMove}
                  onPointerUp={(e) => finishDrag(e, true)}
                  onPointerCancel={(e) => finishDrag(e, false)}
                  className="flex h-9 w-8 shrink-0 touch-none items-center justify-center rounded-[2px] text-muted hover:text-ink cursor-grab active:cursor-grabbing disabled:cursor-default disabled:opacity-25 sm:h-7 sm:w-6"
                >
                  <svg
                    className="h-3.5 w-3.5"
                    viewBox="0 0 16 16"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="5.5" cy="3.5" r="1.2" />
                    <circle cx="10.5" cy="3.5" r="1.2" />
                    <circle cx="5.5" cy="8" r="1.2" />
                    <circle cx="10.5" cy="8" r="1.2" />
                    <circle cx="5.5" cy="12.5" r="1.2" />
                    <circle cx="10.5" cy="12.5" r="1.2" />
                  </svg>
                </button>

                <button
                  type="button"
                  onClick={() => actions.selectLayer(layer.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <LayerPreviewThumb
                    layer={layer}
                    resolveSourceUrl={resolveSourceUrl}
                    kindLabel={kindLabel}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-xs font-medium leading-4 ${
                        layer.visible ? "" : "line-through opacity-50"
                      }`}
                    >
                      {layer.name}
                    </div>
                    <div className="text-[10px] leading-3.5 text-muted">
                      {opacityPct < 100 ? `${kindLabel} · ${opacityPct}%` : kindLabel}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => actions.toggleLayerVisibility(layer.id)}
                    aria-label={layer.visible ? strings.layerVisible : strings.layerHidden}
                    title={layer.visible ? strings.layerVisible : strings.layerHidden}
                    className={`icon-button icon-button-small !w-7 lg:!w-8 ${
                      layer.visible ? "!text-ink/80" : "!text-muted/45"
                    }`}
                  >
                    {layer.visible ? (
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    ) : (
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                        <path d="m3 3 18 18" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => actions.toggleLayerLock(layer.id)}
                    aria-label={layer.locked ? strings.layerLocked : strings.layerUnlocked}
                    title={layer.locked ? strings.layerLocked : strings.layerUnlocked}
                    className={`icon-button icon-button-small !w-7 lg:!w-8 ${
                      layer.locked ? "!text-primary" : "!text-muted/55"
                    }`}
                  >
                    {layer.locked ? (
                      <Icon name="lock" className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <svg
                        className="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="5" y="11" width="14" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 7.6-1.7" />
                      </svg>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => actions.duplicateLayer(layer.id)}
                    disabled={atLayerLimit}
                    aria-label={strings.duplicateLayer}
                    title={strings.duplicateLayer}
                    className="icon-button icon-button-small !w-7 !text-muted hover:!text-ink lg:!w-8"
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="9" y="9" width="11" height="11" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    onClick={() => actions.removeLayer(layer.id)}
                    aria-label={strings.deleteLayer}
                    title={strings.deleteLayer}
                    className="icon-button icon-button-small ml-0.5 !w-7 !text-error lg:!w-8"
                  >
                    <Icon name="close" className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
});
