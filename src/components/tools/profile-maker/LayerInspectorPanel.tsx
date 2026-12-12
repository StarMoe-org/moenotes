"use client";

import { useEffect, useRef, useState } from "react";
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
          className="text-field h-8 text-xs font-mono"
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
  const formatted = Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
  const [draft, setDraft] = useState(formatted);

  useEffect(() => {
    setDraft(formatted);
  }, [formatted]);

  const commitDraft = () => {
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(formatted);
      return;
    }
    let next = parsed;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    setDraft(String(Math.round(next * 1000) / 1000));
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
        className="text-field h-8 text-sm"
      />
    </label>
  );
}

export interface LayerInspectorPanelProps {
  document: ProfileDocument;
  selectedLayer: ProfileLayer | null;
  selectedLayerId: string | null;
  actions: ProfileEditorActions;
  updateCanvasConfig: (
    patch: ProfileCanvasConfigPatch,
    metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
  ) => void;
  strings: ProfileMakerStrings;
}

export default function LayerInspectorPanel({
  document: doc,
  selectedLayer,
  selectedLayerId,
  actions,
  updateCanvasConfig,
  strings,
}: LayerInspectorPanelProps) {
  const sliderBaseRef = useRef<ProfileEditorSnapshot | null>(null);
  const textBaseRef = useRef<ProfileEditorSnapshot | null>(null);
  const [titleDraft, setTitleDraft] = useState(doc.meta.title);

  useEffect(() => {
    setTitleDraft(doc.meta.title);
  }, [doc.meta.title]);

  useEffect(() => {
    sliderBaseRef.current = null;
    textBaseRef.current = null;
  }, [selectedLayer?.id]);

  const captureSnapshot = (): ProfileEditorSnapshot => ({
    document: doc,
    selectedLayerId,
  });

  const beginLivePatch = (layerId: string, patch: Partial<ProfileLayer>) => {
    if (!sliderBaseRef.current) {
      sliderBaseRef.current = captureSnapshot();
    }
    actions.previewLayerPatch(layerId, patch);
  };

  const commitLivePatch = (layerId: string, patch: Partial<ProfileLayer>) => {
    const base = sliderBaseRef.current;
    sliderBaseRef.current = null;
    actions.commitLayerPatch(layerId, patch, base ?? undefined);
  };

  const beginTextEdit = () => {
    if (!textBaseRef.current) {
      textBaseRef.current = captureSnapshot();
    }
  };

  const commitTextEdit = (layerId: string, patch: Partial<ProfileLayer>) => {
    const base = textBaseRef.current;
    textBaseRef.current = null;
    actions.commitLayerPatch(layerId, patch, base ?? undefined);
  };

  if (!selectedLayer) {
    return (
      <section
        aria-label={strings.canvasSettingsHeading}
        className="outlined-card flex min-h-0 flex-col overflow-hidden"
      >
        <div className="border-b border-divider px-3 py-2">
          <h2 className="text-label font-medium text-ink">
            {strings.canvasSettingsHeading}
          </h2>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto p-3">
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
              className="text-field h-9 text-sm"
            />
          </label>

          <ColorControl
            label={strings.backgroundColor}
            value={doc.canvas.backgroundColor}
            onPreview={(color) => {
              if (color !== doc.canvas.backgroundColor) {
                updateCanvasConfig({ backgroundColor: color });
              }
            }}
            onCommit={(color) => {
              if (color !== doc.canvas.backgroundColor) {
                updateCanvasConfig({ backgroundColor: color });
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
      className="outlined-card flex min-h-0 flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-divider px-3 py-2">
        <h2 className="text-label font-medium text-ink">
          {strings.inspectorHeading}
        </h2>
        <span className="truncate text-xs text-muted">{selectedLayer.name}</span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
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
            onFocus={beginTextEdit}
            onChange={(e) => {
              beginTextEdit();
              actions.previewLayerPatch(selectedLayer.id, { name: e.target.value });
            }}
            onBlur={(e) =>
              commitTextEdit(selectedLayer.id, { name: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
            className="text-field h-8 text-sm"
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
              beginLivePatch(selectedLayer.id, { rotation });
            }}
            onChangeCommitted={(_, val) => {
              const rotation = Array.isArray(val) ? (val[0] ?? 0) : val;
              commitLivePatch(selectedLayer.id, { rotation });
            }}
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">{strings.opacity}</span>
            <span className="text-ink">{`${Math.round(selectedLayer.opacity * 100)}%`}</span>
          </div>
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
              beginLivePatch(selectedLayer.id, { opacity });
            }}
            onChangeCommitted={(_, val) => {
              const opacity = Array.isArray(val) ? (val[0] ?? 1) : val;
              commitLivePatch(selectedLayer.id, { opacity });
            }}
          />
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
                onFocus={beginTextEdit}
                onChange={(e) => {
                  beginTextEdit();
                  actions.previewLayerPatch(selectedLayer.id, {
                    text: e.target.value,
                  });
                }}
                onBlur={(e) =>
                  commitTextEdit(selectedLayer.id, { text: e.target.value })
                }
                className="w-full rounded-[2px] border border-control bg-transparent p-2 text-sm text-ink focus:border-primary focus:outline-none disabled:opacity-45"
              />
            </label>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.fontSize}</span>
                <span className="text-ink">{selectedLayer.fontSize}</span>
              </div>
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
                  beginLivePatch(selectedLayer.id, { fontSize });
                }}
                onChangeCommitted={(_, val) => {
                  const fontSize = Array.isArray(val) ? (val[0] ?? 36) : val;
                  commitLivePatch(selectedLayer.id, { fontSize });
                }}
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.lineSpacing}</span>
                <span className="text-ink">{selectedLayer.lineSpacing}</span>
              </div>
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
                  beginLivePatch(selectedLayer.id, { lineSpacing });
                }}
                onChangeCommitted={(_, val) => {
                  const lineSpacing = Array.isArray(val) ? (val[0] ?? 0) : val;
                  commitLivePatch(selectedLayer.id, { lineSpacing });
                }}
              />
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
                className="select-field w-full text-sm"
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
                beginTextEdit();
                actions.previewLayerPatch(selectedLayer.id, { color });
              }}
              onCommit={(color) =>
                commitTextEdit(selectedLayer.id, { color })
              }
            />

            <ColorControl
              label={strings.outlineColor}
              value={selectedLayer.outlineColor}
              disabled={disabled}
              onPreview={(outlineColor) => {
                beginTextEdit();
                actions.previewLayerPatch(selectedLayer.id, { outlineColor });
              }}
              onCommit={(outlineColor) =>
                commitTextEdit(selectedLayer.id, { outlineColor })
              }
            />

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.outlineThickness}</span>
                <span className="text-ink">
                  {`${Math.round(selectedLayer.outlineThickness * 100)}%`}
                </span>
              </div>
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
                  beginLivePatch(selectedLayer.id, { outlineThickness });
                }}
                onChangeCommitted={(_, val) => {
                  const outlineThickness = Array.isArray(val) ? (val[0] ?? 0) : val;
                  commitLivePatch(selectedLayer.id, { outlineThickness });
                }}
              />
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
                className="select-field w-full text-sm"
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
                beginTextEdit();
                actions.previewLayerPatch(selectedLayer.id, { fillColor });
              }}
              onCommit={(fillColor) =>
                commitTextEdit(selectedLayer.id, { fillColor })
              }
            />

            <ColorControl
              label={strings.outlineColor}
              value={selectedLayer.outlineColor}
              disabled={disabled}
              onPreview={(outlineColor) => {
                beginTextEdit();
                actions.previewLayerPatch(selectedLayer.id, { outlineColor });
              }}
              onCommit={(outlineColor) =>
                commitTextEdit(selectedLayer.id, { outlineColor })
              }
            />

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{strings.outlineThickness}</span>
                <span className="text-ink">
                  {`${Math.round(selectedLayer.outlineThickness * 100)}%`}
                </span>
              </div>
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
                  beginLivePatch(selectedLayer.id, { outlineThickness });
                }}
                onChangeCommitted={(_, val) => {
                  const outlineThickness = Array.isArray(val) ? (val[0] ?? 0) : val;
                  commitLivePatch(selectedLayer.id, { outlineThickness });
                }}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
