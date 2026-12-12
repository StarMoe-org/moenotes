"use client";

import { memo, useEffect, useRef, useState } from "react";
import Slider from "@mui/material/Slider";
import Switch from "@mui/material/Switch";
import {
  PROFILE_ELEMENT_MAX_SCALE,
  PROFILE_ELEMENT_MIN_SCALE,
} from "@/lib/profile-maker/constants";
import type { ProfileCanvasConfigPatch } from "@/lib/profile-maker/store";
import type {
  ProfileDocument,
  ProfileDocumentMeta,
  ProfileEditorActions,
  ProfileEditorSnapshot,
  ProfileFontPreset,
  ProfileLayer,
  ProfileShapeKind,
  ProfileTextAlign,
} from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";

const SHAPE_KINDS: readonly ProfileShapeKind[] = [
  "circle",
  "square",
  "star",
  "heart",
  "speechBubble",
];

const TEXT_ALIGNS: readonly ProfileTextAlign[] = ["left", "center", "right"];
const FONT_PRESETS: readonly ProfileFontPreset[] = [0, 1, 2];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeHexColor(value: string, fallback = "#ffffff"): string {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

interface ColorControlProps {
  label: string;
  value: string;
  disabled?: boolean;
  onPreview: (color: string) => void;
  onCommit: (color: string) => void;
}

function ColorControl({
  label,
  value,
  disabled = false,
  onPreview,
  onCommit,
}: ColorControlProps) {
  const [textValue, setTextValue] = useState(value);

  useEffect(() => {
    setTextValue(value);
  }, [value]);

  const pickerValue = normalizeHexColor(value, "#ffffff");

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          disabled={disabled}
          value={pickerValue}
          onChange={(e) => {
            setTextValue(e.target.value);
            onPreview(e.target.value);
          }}
          onBlur={(e) => onCommit(e.target.value)}
          className="h-8 w-8 shrink-0 cursor-pointer rounded-[2px] border border-divider bg-paper p-0.5 disabled:cursor-not-allowed disabled:opacity-45"
        />
        <input
          type="text"
          aria-label={label}
          disabled={disabled}
          value={textValue}
          onChange={(e) => {
            const next = e.target.value;
            setTextValue(next);
            if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(next.trim())) {
              onPreview(next.trim());
            }
          }}
          onBlur={() => {
            const trimmed = textValue.trim();
            if (trimmed) {
              onCommit(trimmed);
            } else {
              setTextValue(value);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          className="text-field h-8 font-mono text-base sm:text-xs"
        />
      </div>
    </div>
  );
}

interface NumberInputProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onCommit: (nextValue: number) => void;
}

function NumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  onCommit,
}: NumberInputProps) {
  const formatted = Number.isInteger(value) ? String(value) : String(Math.round(value * 10000) / 10000);
  const [draft, setDraft] = useState(formatted);

  useEffect(() => {
    setDraft(formatted);
  }, [formatted]);

  const commitDraft = () => {
    if (draft === formatted) return;
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(formatted);
      return;
    }
    let next = parsed;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    setDraft(String(Math.round(next * 10000) / 10000));
    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-xs text-muted">{label}</span>
      <input
        type="number"
        disabled={disabled}
        value={draft}
        min={min}
        max={max}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
        className="text-field h-8 text-base sm:text-sm"
      />
    </label>
  );
}

export interface LayerInspectorPanelProps {
  document: ProfileDocument;
  selectedLayer: ProfileLayer | null;
  selectedLayerId: string | null;
  actions: ProfileEditorActions;
  previewCanvasConfig: (
    patch: ProfileCanvasConfigPatch,
    metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
  ) => void;
  updateCanvasConfig: (
    patch: ProfileCanvasConfigPatch,
    metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
    baseSnapshot?: ProfileEditorSnapshot,
  ) => void;
  strings: ProfileMakerStrings;
}

export default memo(function LayerInspectorPanel({
  document: doc,
  selectedLayer,
  selectedLayerId,
  actions,
  previewCanvasConfig,
  updateCanvasConfig,
  strings,
}: LayerInspectorPanelProps) {
  const pendingLayerRef = useRef<{
    layerId: string;
    fieldKey: string;
    baseSnapshot: ProfileEditorSnapshot;
    latestPatch: Partial<ProfileLayer> | null;
  } | null>(null);
  const pendingCanvasBgRef = useRef<{
    baseSnapshot: ProfileEditorSnapshot;
    color: string | null;
  } | null>(null);
  const [titleDraft, setTitleDraft] = useState(doc.meta.title);

  const docRef = useRef(doc);
  docRef.current = doc;
  const selectedLayerIdRef = useRef(selectedLayerId);
  selectedLayerIdRef.current = selectedLayerId;

  useEffect(() => {
    setTitleDraft(doc.meta.title);
  }, [doc.meta.title]);

  const flushPendingLayerEdit = () => {
    const pending = pendingLayerRef.current;
    pendingLayerRef.current = null;
    if (pending?.latestPatch) {
      actions.commitLayerPatch(pending.layerId, pending.latestPatch, pending.baseSnapshot);
    }
  };

  const flushPendingCanvasBg = () => {
    const pending = pendingCanvasBgRef.current;
    pendingCanvasBgRef.current = null;
    if (pending?.color !== null && pending?.color !== undefined) {
      updateCanvasConfig({ backgroundColor: pending.color }, undefined, pending.baseSnapshot);
    }
  };

  useEffect(() => {
    return () => {
      flushPendingLayerEdit();
      flushPendingCanvasBg();
    };
    // Flush uncommitted slider/text/color previews before switching layers or unmounting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLayer?.id]);

  const captureSnapshot = (): ProfileEditorSnapshot => ({
    document: docRef.current,
    selectedLayerId: selectedLayerIdRef.current,
  });

  const beginLivePatch = (
    layerId: string,
    fieldKey: string,
    patch: Partial<ProfileLayer>,
  ) => {
    const current = pendingLayerRef.current;
    if (current && (current.layerId !== layerId || current.fieldKey !== fieldKey)) {
      flushPendingLayerEdit();
    }
    if (!pendingLayerRef.current) {
      pendingLayerRef.current = {
        layerId,
        fieldKey,
        baseSnapshot: captureSnapshot(),
        latestPatch: patch,
      };
    } else {
      pendingLayerRef.current.latestPatch = patch;
    }
    actions.previewLayerPatch(layerId, patch);
  };

  const commitLivePatch = (
    layerId: string,
    fieldKey: string,
    patch: Partial<ProfileLayer>,
  ) => {
    const current = pendingLayerRef.current;
    if (current && (current.layerId !== layerId || current.fieldKey !== fieldKey)) {
      flushPendingLayerEdit();
    }
    const base = pendingLayerRef.current?.baseSnapshot;
    pendingLayerRef.current = null;
    actions.commitLayerPatch(layerId, patch, base);
  };

  const beginTextEdit = (layerId: string, fieldKey: string) => {
    const current = pendingLayerRef.current;
    if (current && (current.layerId !== layerId || current.fieldKey !== fieldKey)) {
      flushPendingLayerEdit();
    }
    if (!pendingLayerRef.current) {
      pendingLayerRef.current = {
        layerId,
        fieldKey,
        baseSnapshot: captureSnapshot(),
        latestPatch: null,
      };
    }
  };

  const previewTextEdit = (
    layerId: string,
    fieldKey: string,
    patch: Partial<ProfileLayer>,
  ) => {
    beginTextEdit(layerId, fieldKey);
    if (pendingLayerRef.current) {
      pendingLayerRef.current.latestPatch = patch;
    }
    actions.previewLayerPatch(layerId, patch);
  };

  const commitTextEdit = (
    layerId: string,
    fieldKey: string,
    patch: Partial<ProfileLayer>,
  ) => {
    const current = pendingLayerRef.current;
    if (current && (current.layerId !== layerId || current.fieldKey !== fieldKey)) {
      flushPendingLayerEdit();
    }
    const base = pendingLayerRef.current?.baseSnapshot;
    pendingLayerRef.current = null;
    actions.commitLayerPatch(layerId, patch, base);
  };

  if (!selectedLayer) {
    return (
      <section
        aria-label={strings.canvasSettingsHeading}
        className="outlined-card flex min-h-0 flex-col overflow-hidden"
      >
        <div className="border-b border-divider px-2.5 py-1.5 lg:px-3 lg:py-2">
          <h2 className="text-label font-medium text-ink">
            {strings.canvasSettingsHeading}
          </h2>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto p-2.5 pb-4 lg:gap-4 lg:p-3">
          <p className="text-xs text-muted">{strings.canvasEmptyHint}</p>

          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">{strings.documentTitle}</span>
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                const nextTitle = titleDraft.trim() || doc.meta.title;
                setTitleDraft(nextTitle);
                if (nextTitle !== doc.meta.title) {
                  updateCanvasConfig({}, { title: nextTitle });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              className="text-field h-9 text-base sm:text-sm"
            />
          </label>

          <ColorControl
            label={strings.backgroundColor}
            value={doc.canvas.backgroundColor}
            onPreview={(color) => {
              if (!pendingCanvasBgRef.current) {
                pendingCanvasBgRef.current = {
                  baseSnapshot: captureSnapshot(),
                  color,
                };
              } else {
                pendingCanvasBgRef.current.color = color;
              }
              if (color !== doc.canvas.backgroundColor) {
                previewCanvasConfig({ backgroundColor: color });
              }
            }}
            onCommit={(color) => {
              const base = pendingCanvasBgRef.current?.baseSnapshot;
              pendingCanvasBgRef.current = null;
              if (color !== doc.canvas.backgroundColor || base) {
                updateCanvasConfig({ backgroundColor: color }, undefined, base);
              }
            }}
          />
        </div>
      </section>
    );
  }

  const disabled = selectedLayer.locked;

  return (
    <section
      aria-label={strings.inspectorHeading}
      className="outlined-card flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-divider px-2.5 py-1 lg:px-3 lg:py-1.5">
        <h2 className="hidden text-label font-medium text-ink lg:block">
          {strings.inspectorHeading}
        </h2>
        <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 lg:flex-none lg:justify-end">
          <span className="truncate text-xs font-medium text-ink lg:font-normal lg:text-muted">
            {selectedLayer.name}
          </span>
          <button
            type="button"
            onClick={() => actions.selectLayer(null)}
            title={strings.canvasSettingsButton}
            className="button button-outline button-small shrink-0 px-1.5 py-0.5 text-[11px] leading-4"
          >
            {strings.canvasSettingsButton}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2.5 pb-4 lg:gap-3 lg:p-3">
        {disabled && (
          <div className="flex items-center justify-between gap-2 rounded-[2px] border border-divider bg-subtle px-2.5 py-2 text-xs text-muted">
            <span>{strings.layerLockedNotice}</span>
            <button
              type="button"
              onClick={() => actions.toggleLayerLock(selectedLayer.id)}
              className="button button-outline button-small text-xs"
            >
              {strings.unlockLayer}
            </button>
          </div>
        )}

        <label className="flex flex-col gap-0.5">
          <span className="text-xs text-muted">{strings.layerName}</span>
          <input
            type="text"
            disabled={disabled}
            value={selectedLayer.name}
            onFocus={() => beginTextEdit(selectedLayer.id, "name")}
            onChange={(e) => {
              previewTextEdit(selectedLayer.id, "name", { name: e.target.value });
            }}
            onBlur={(e) =>
              commitTextEdit(selectedLayer.id, "name", { name: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
            className="text-field h-8 text-base sm:text-sm"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <NumberInput
            label={strings.positionX}
            value={selectedLayer.x}
            disabled={disabled}
            onCommit={(x) => actions.commitLayerPatch(selectedLayer.id, { x })}
          />
          <NumberInput
            label={strings.positionY}
            value={selectedLayer.y}
            disabled={disabled}
            onCommit={(y) => actions.commitLayerPatch(selectedLayer.id, { y })}
          />
          <NumberInput
            label={strings.width}
            value={selectedLayer.width}
            min={1}
            disabled={disabled}
            onCommit={(width) =>
              actions.commitLayerPatch(selectedLayer.id, { width })
            }
          />
          <NumberInput
            label={strings.height}
            value={selectedLayer.height}
            min={1}
            disabled={disabled}
            onCommit={(height) =>
              actions.commitLayerPatch(selectedLayer.id, { height })
            }
          />
          <NumberInput
            label={strings.scaleX}
            value={selectedLayer.scaleX}
            min={PROFILE_ELEMENT_MIN_SCALE}
            max={PROFILE_ELEMENT_MAX_SCALE}
            step={0.05}
            disabled={disabled}
            onCommit={(scaleX) => {
              if (selectedLayer.preserveAspectRatio && selectedLayer.scaleX !== 0) {
                const ratio = scaleX / selectedLayer.scaleX;
                const scaleY = clamp(
                  selectedLayer.scaleY * ratio,
                  PROFILE_ELEMENT_MIN_SCALE,
                  PROFILE_ELEMENT_MAX_SCALE,
                );
                actions.commitLayerPatch(selectedLayer.id, { scaleX, scaleY });
              } else {
                actions.commitLayerPatch(selectedLayer.id, { scaleX });
              }
            }}
          />
          <NumberInput
            label={strings.scaleY}
            value={selectedLayer.scaleY}
            min={PROFILE_ELEMENT_MIN_SCALE}
            max={PROFILE_ELEMENT_MAX_SCALE}
            step={0.05}
            disabled={disabled}
            onCommit={(scaleY) => {
              if (selectedLayer.preserveAspectRatio && selectedLayer.scaleY !== 0) {
                const ratio = scaleY / selectedLayer.scaleY;
                const scaleX = clamp(
                  selectedLayer.scaleX * ratio,
                  PROFILE_ELEMENT_MIN_SCALE,
                  PROFILE_ELEMENT_MAX_SCALE,
                );
                actions.commitLayerPatch(selectedLayer.id, { scaleX, scaleY });
              } else {
                actions.commitLayerPatch(selectedLayer.id, { scaleY });
              }
            }}
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">{strings.rotation}</span>
            <span className="text-ink">{`${Math.round(selectedLayer.rotation)}\u00b0`}</span>
          </div>
          <div className="px-2 sm:px-1.5">
            <Slider
              size="small"
              disabled={disabled}
              min={-180}
              max={180}
              step={1}
              value={clamp(selectedLayer.rotation, -180, 180)}
              aria-label={strings.rotation}
              onChange={(_, val) => {
                const rotation = Array.isArray(val) ? (val[0] ?? 0) : val;
                beginLivePatch(selectedLayer.id, "rotation", { rotation });
              }}
              onChangeCommitted={(_, val) => {
                const rotation = Array.isArray(val) ? (val[0] ?? 0) : val;
                commitLivePatch(selectedLayer.id, "rotation", { rotation });
              }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">{strings.opacity}</span>
            <span className="text-ink">{`${Math.round(selectedLayer.opacity * 100)}%`}</span>
          </div>
          <div className="px-2 sm:px-1.5">
            <Slider
              size="small"
              disabled={disabled}
              min={0}
              max={1}
              step={0.01}
              value={clamp(selectedLayer.opacity, 0, 1)}
              aria-label={strings.opacity}
              onChange={(_, val) => {
                const opacity = Array.isArray(val) ? (val[0] ?? 1) : val;
                beginLivePatch(selectedLayer.id, "opacity", { opacity });
              }}
              onChangeCommitted={(_, val) => {
                const opacity = Array.isArray(val) ? (val[0] ?? 1) : val;
                commitLivePatch(selectedLayer.id, "opacity", { opacity });
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-ink">{strings.preserveAspectRatio}</span>
          <Switch
            size="small"
            disabled={disabled}
            checked={selectedLayer.preserveAspectRatio}
            slotProps={{ input: { "aria-label": strings.preserveAspectRatio } }}
            onChange={(_, checked) =>
              actions.commitLayerPatch(selectedLayer.id, {
                preserveAspectRatio: checked,
              })
            }
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              actions.commitLayerPatch(selectedLayer.id, {
                x: Math.round((doc.canvas.width / 2) * 100) / 100,
                y: Math.round((doc.canvas.height / 2) * 100) / 100,
              })
            }
            className="button button-outline button-small text-xs"
          >
            {strings.centerLayer}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const w = Math.max(1, selectedLayer.width);
              const h = Math.max(1, selectedLayer.height);
              const sx = clamp(
                Math.round((doc.canvas.width / w) * 10000) / 10000,
                PROFILE_ELEMENT_MIN_SCALE,
                PROFILE_ELEMENT_MAX_SCALE,
              );
              const sy = clamp(
                Math.round((doc.canvas.height / h) * 10000) / 10000,
                PROFILE_ELEMENT_MIN_SCALE,
                PROFILE_ELEMENT_MAX_SCALE,
              );
              if (selectedLayer.preserveAspectRatio) {
                const uniform = clamp(
                  Math.max(doc.canvas.width / w, doc.canvas.height / h),
                  PROFILE_ELEMENT_MIN_SCALE,
                  PROFILE_ELEMENT_MAX_SCALE,
                );
                const rounded = Math.round(uniform * 10000) / 10000;
                actions.commitLayerPatch(selectedLayer.id, {
                  x: Math.round((doc.canvas.width / 2) * 100) / 100,
                  y: Math.round((doc.canvas.height / 2) * 100) / 100,
                  scaleX: rounded,
                  scaleY: rounded,
                });
              } else {
                actions.commitLayerPatch(selectedLayer.id, {
                  x: Math.round((doc.canvas.width / 2) * 100) / 100,
                  y: Math.round((doc.canvas.height / 2) * 100) / 100,
                  scaleX: sx,
                  scaleY: sy,
                });
              }
            }}
            className="button button-outline button-small text-xs"
          >
            {strings.fitCanvasCover}
          </button>
        </div>

        {selectedLayer.kind === "image" && (
          <div className="flex flex-col gap-2 border-t border-divider pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-ink">{strings.flipX}</span>
              <Switch
                size="small"
                disabled={disabled}
                checked={Boolean(selectedLayer.flipX)}
                slotProps={{ input: { "aria-label": strings.flipX } }}
                onChange={(_, checked) =>
                  actions.commitLayerPatch(selectedLayer.id, { flipX: checked })
                }
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-ink">{strings.flipY}</span>
              <Switch
                size="small"
                disabled={disabled}
                checked={Boolean(selectedLayer.flipY)}
                slotProps={{ input: { "aria-label": strings.flipY } }}
                onChange={(_, checked) =>
                  actions.commitLayerPatch(selectedLayer.id, { flipY: checked })
                }
              />
            </div>
          </div>
        )}

        {selectedLayer.kind === "text" && (
          <div className="flex flex-col gap-3 border-t border-divider pt-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">{strings.textContent}</span>
              <textarea
                rows={3}
                disabled={disabled}
                value={selectedLayer.text}
                onFocus={() => beginTextEdit(selectedLayer.id, "text")}
                onChange={(e) => {
                  previewTextEdit(selectedLayer.id, "text", {
                    text: e.target.value,
                  });
                }}
                onBlur={(e) =>
                  commitTextEdit(selectedLayer.id, "text", { text: e.target.value })
                }
                className="w-full rounded-[2px] border border-control bg-transparent p-2 text-base text-ink focus:border-primary focus:outline-none disabled:opacity-45 sm:text-sm"
              />
            </label>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.fontSize}</span>
                <span className="text-ink">{selectedLayer.fontSize}</span>
              </div>
              <div className="px-2 sm:px-1.5">
                <Slider
                  size="small"
                  disabled={disabled}
                  min={10}
                  max={160}
                  step={1}
                  value={clamp(selectedLayer.fontSize, 10, 160)}
                  aria-label={strings.fontSize}
                  onChange={(_, val) => {
                    const fontSize = Array.isArray(val) ? (val[0] ?? 36) : val;
                    beginLivePatch(selectedLayer.id, "fontSize", { fontSize });
                  }}
                  onChangeCommitted={(_, val) => {
                    const fontSize = Array.isArray(val) ? (val[0] ?? 36) : val;
                    commitLivePatch(selectedLayer.id, "fontSize", { fontSize });
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.lineSpacing}</span>
                <span className="text-ink">{selectedLayer.lineSpacing}</span>
              </div>
              <div className="px-2 sm:px-1.5">
                <Slider
                  size="small"
                  disabled={disabled}
                  min={-20}
                  max={60}
                  step={1}
                  value={clamp(selectedLayer.lineSpacing, -20, 60)}
                  aria-label={strings.lineSpacing}
                  onChange={(_, val) => {
                    const lineSpacing = Array.isArray(val) ? (val[0] ?? 0) : val;
                    beginLivePatch(selectedLayer.id, "lineSpacing", { lineSpacing });
                  }}
                  onChangeCommitted={(_, val) => {
                    const lineSpacing = Array.isArray(val) ? (val[0] ?? 0) : val;
                    commitLivePatch(selectedLayer.id, "lineSpacing", { lineSpacing });
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">{strings.textAlign}</span>
              <div className="toggle-group w-full">
                {TEXT_ALIGNS.map((align) => (
                  <button
                    key={align}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selectedLayer.align === align}
                    onClick={() =>
                      actions.commitLayerPatch(selectedLayer.id, { align })
                    }
                    className="toggle-button min-h-[34px] text-xs"
                  >
                    {strings.alignments[align]}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">{strings.fontPreset}</span>
              <select
                disabled={disabled}
                value={selectedLayer.fontPreset}
                onChange={(e) =>
                  actions.commitLayerPatch(selectedLayer.id, {
                    fontPreset: Number(e.target.value) as ProfileFontPreset,
                  })
                }
                className="select-field w-full text-base sm:text-sm"
              >
                {FONT_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {strings.fontPresets[preset]}
                  </option>
                ))}
              </select>
            </label>

            <ColorControl
              label={strings.textColor}
              value={selectedLayer.color}
              disabled={disabled}
              onPreview={(color) => {
                previewTextEdit(selectedLayer.id, "textColor", { color });
              }}
              onCommit={(color) =>
                commitTextEdit(selectedLayer.id, "textColor", { color })
              }
            />

            <ColorControl
              label={strings.outlineColor}
              value={selectedLayer.outlineColor}
              disabled={disabled}
              onPreview={(outlineColor) => {
                previewTextEdit(selectedLayer.id, "textOutlineColor", { outlineColor });
              }}
              onCommit={(outlineColor) =>
                commitTextEdit(selectedLayer.id, "textOutlineColor", { outlineColor })
              }
            />

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.outlineThickness}</span>
                <span className="text-ink">
                  {`${Math.round(selectedLayer.outlineThickness * 100)}%`}
                </span>
              </div>
              <div className="px-2 sm:px-1.5">
                <Slider
                  size="small"
                  disabled={disabled}
                  min={0}
                  max={1}
                  step={0.02}
                  value={clamp(selectedLayer.outlineThickness, 0, 1)}
                  aria-label={strings.outlineThickness}
                  onChange={(_, val) => {
                    const outlineThickness = Array.isArray(val) ? (val[0] ?? 0) : val;
                    beginLivePatch(selectedLayer.id, "textOutlineThickness", { outlineThickness });
                  }}
                  onChangeCommitted={(_, val) => {
                    const outlineThickness = Array.isArray(val) ? (val[0] ?? 0) : val;
                    commitLivePatch(selectedLayer.id, "textOutlineThickness", { outlineThickness });
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {selectedLayer.kind === "shape" && (
          <div className="flex flex-col gap-3 border-t border-divider pt-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">{strings.shapeType}</span>
              <select
                disabled={disabled}
                value={selectedLayer.shape}
                onChange={(e) =>
                  actions.commitLayerPatch(selectedLayer.id, {
                    shape: e.target.value as ProfileShapeKind,
                  })
                }
                className="select-field w-full text-base sm:text-sm"
              >
                {SHAPE_KINDS.map((shape) => (
                  <option key={shape} value={shape}>
                    {strings.shapes[shape]}
                  </option>
                ))}
              </select>
            </label>

            <ColorControl
              label={strings.fillColor}
              value={selectedLayer.fillColor}
              disabled={disabled}
              onPreview={(fillColor) => {
                previewTextEdit(selectedLayer.id, "shapeFillColor", { fillColor });
              }}
              onCommit={(fillColor) =>
                commitTextEdit(selectedLayer.id, "shapeFillColor", { fillColor })
              }
            />

            <ColorControl
              label={strings.outlineColor}
              value={selectedLayer.outlineColor}
              disabled={disabled}
              onPreview={(outlineColor) => {
                previewTextEdit(selectedLayer.id, "shapeOutlineColor", { outlineColor });
              }}
              onCommit={(outlineColor) =>
                commitTextEdit(selectedLayer.id, "shapeOutlineColor", { outlineColor })
              }
            />

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.outlineThickness}</span>
                <span className="text-ink">
                  {`${Math.round(selectedLayer.outlineThickness * 100)}%`}
                </span>
              </div>
              <div className="px-2 sm:px-1.5">
                <Slider
                  size="small"
                  disabled={disabled}
                  min={0}
                  max={1}
                  step={0.02}
                  value={clamp(selectedLayer.outlineThickness, 0, 1)}
                  aria-label={strings.outlineThickness}
                  onChange={(_, val) => {
                    const outlineThickness = Array.isArray(val) ? (val[0] ?? 0) : val;
                    beginLivePatch(selectedLayer.id, "shapeOutlineThickness", { outlineThickness });
                  }}
                  onChangeCommitted={(_, val) => {
                    const outlineThickness = Array.isArray(val) ? (val[0] ?? 0) : val;
                    commitLivePatch(selectedLayer.id, "shapeOutlineThickness", { outlineThickness });
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
});
