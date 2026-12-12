"use client";

import { memo } from "react";
import { Icon } from "@/components/shared/icons";
import { PROFILE_MAX_ITEMS } from "@/lib/profile-maker/constants";
import type { ProfileEditorActions, ProfileLayer } from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";

export interface LayerListPanelProps {
  layers: readonly ProfileLayer[];
  selectedLayerId: string | null;
  actions: ProfileEditorActions;
  strings: ProfileMakerStrings;
}

function LayerKindGlyph({ kind }: { kind: ProfileLayer["kind"] }) {
  if (kind === "image") {
    return (
      <svg
        className="h-4 w-4 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="9" cy="9" r="2" />
        <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
      </svg>
    );
  }
  if (kind === "text") {
    return (
      <svg
        className="h-4 w-4 shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 7V4h16v3" />
        <path d="M9 20h6" />
        <path d="M12 4v16" />
      </svg>
    );
  }
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8" />
    </svg>
  );
}

export default memo(function LayerListPanel({
  layers,
  selectedLayerId,
  actions,
  strings,
}: LayerListPanelProps) {
  const reversedLayers = [...layers].reverse();
  const atLayerLimit = layers.length >= PROFILE_MAX_ITEMS;
  const selectedIndex =
    selectedLayerId !== null
      ? layers.findIndex((layer) => layer.id === selectedLayerId)
      : -1;
  const selectedLayer =
    selectedIndex >= 0 ? (layers[selectedIndex] ?? null) : null;
  const isAtTop = selectedIndex === layers.length - 1;
  const isAtBottom = selectedIndex === 0;

  return (
    <section
      aria-label={strings.layersHeading}
      className="outlined-card flex min-h-0 flex-col overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-label font-medium text-ink">{strings.layersHeading}</h2>
          <span className="rounded-[2px] bg-subtle px-1.5 py-0.5 text-xs text-muted">
            {`${layers.length} / ${PROFILE_MAX_ITEMS}`}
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

      {selectedLayer && (
        <div className="flex items-center justify-between gap-1 border-b border-divider bg-subtle px-2 py-1">
          <span className="truncate px-1 text-xs text-muted">
            {selectedLayer.name}
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title={strings.bringToFront}
              aria-label={strings.bringToFront}
              disabled={isAtTop}
              onClick={() => actions.moveLayerStep(selectedLayer.id, "front")}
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
              disabled={isAtTop}
              onClick={() => actions.moveLayerStep(selectedLayer.id, "forward")}
              className="icon-button icon-button-small"
            >
              <Icon name="chevronUp" className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title={strings.moveBackward}
              aria-label={strings.moveBackward}
              disabled={isAtBottom}
              onClick={() => actions.moveLayerStep(selectedLayer.id, "backward")}
              className="icon-button icon-button-small"
            >
              <Icon name="chevronDown" className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title={strings.sendToBack}
              aria-label={strings.sendToBack}
              disabled={isAtBottom}
              onClick={() => actions.moveLayerStep(selectedLayer.id, "back")}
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
      )}

      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-divider">
        {reversedLayers.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted">
            {strings.noLayers}
          </p>
        ) : (
          reversedLayers.map((layer) => {
            const isSelected = layer.id === selectedLayerId;
            const kindLabel =
              layer.kind === "image"
                ? strings.layerKindImage
                : layer.kind === "text"
                  ? strings.layerKindText
                  : strings.layerKindShape;

            return (
              <div
                key={layer.id}
                className={`flex min-h-[42px] items-center gap-1 px-2 py-1 ${
                  isSelected ? "bg-primary-light text-primary-text" : "bg-paper text-ink"
                }`}
              >
                <button
                  type="button"
                  onClick={() => actions.selectLayer(layer.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span className="text-muted" title={kindLabel}>
                    <LayerKindGlyph kind={layer.kind} />
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-xs font-medium ${
                      layer.visible ? "" : "opacity-50"
                    }`}
                  >
                    {layer.name}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => actions.toggleLayerVisibility(layer.id)}
                  aria-label={layer.visible ? strings.layerVisible : strings.layerHidden}
                  aria-pressed={layer.visible}
                  title={layer.visible ? strings.layerVisible : strings.layerHidden}
                  className="icon-button icon-button-small"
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
                      className="h-4 w-4 opacity-55"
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
                  aria-pressed={layer.locked}
                  title={layer.locked ? strings.layerLocked : strings.layerUnlocked}
                  className="icon-button icon-button-small"
                >
                  {layer.locked ? (
                    <Icon name="lock" className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <svg
                      className="h-4 w-4 opacity-55"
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
                    <rect x="9" y="9" width="11" height="11" rx="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                </button>

                <button
                  type="button"
                  onClick={() => actions.removeLayer(layer.id)}
                  aria-label={strings.deleteLayer}
                  title={strings.deleteLayer}
                  className="icon-button icon-button-small text-error"
                >
                  <Icon name="close" className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
});
