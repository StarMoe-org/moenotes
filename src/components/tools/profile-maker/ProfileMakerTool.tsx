"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import Modal from "@/components/shared/Modal";
import Popover from "@/components/shared/Popover";
import { Icon } from "@/components/shared/icons";
import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { useProfileCatalog } from "@/lib/profile-maker/catalog-client";
import {
  PROFILE_CANVAS_HEIGHT,
  PROFILE_CANVAS_WIDTH,
  PROFILE_MAX_ITEMS,
  PROFILE_VIEWPORT_MAX_ZOOM,
  PROFILE_VIEWPORT_MIN_ZOOM,
  PROFILE_VIEWPORT_ZOOM_STEP,
} from "@/lib/profile-maker/constants";
import { ProfileImageLoader } from "@/lib/profile-maker/image-loader";
import { copyProfilePngToClipboard } from "@/lib/profile-maker/exporter";
import {
  clearDraftProfileDocument,
  loadDraftProfileDocument,
  saveDraftProfileDocument,
} from "@/lib/profile-maker/storage";
import { useProfileEditor } from "@/lib/profile-maker/store";
import { showToast } from "@/lib/toast/toast";
import type {
  ProfileAssetCategoryId,
  ProfileEditorSnapshot,
  ProfileFontPreset,
  ProfileLayer,
  ProfileServerCatalog,
  ProfileShapeKind,
  ProfileTextAlign,
} from "@/types/profile-maker";
import AssetPickerPanel from "./AssetPickerPanel";
import LayerInspectorPanel from "./LayerInspectorPanel";
import LayerListPanel from "./LayerListPanel";
import ProfileCanvasViewport from "./ProfileCanvasViewport";

const ExportImportDialog = dynamic(() => import("./ExportImportDialog"), {
  ssr: false,
});

export interface ProfileMakerStrings {
  toolbarAriaLabel: string;
  undo: string;
  redo: string;
  addText: string;
  addShape: string;
  previewMode: string;
  cornerMask: string;
  angleSnap: string;
  backgroundToBottom: string;
  zoomOut: string;
  zoomIn: string;
  zoomFit: string;
  resetCanvas: string;
  resetConfirmTitle: string;
  resetConfirmMessage: string;
  resetConfirmAction: string;
  cancel: string;
  close: string;
  exportImport: string;

  tabAssets: string;
  tabInspector: string;
  tabLayers: string;

  categories: Record<ProfileAssetCategoryId, string>;
  shapes: Record<ProfileShapeKind, string>;
  fontPresets: Record<ProfileFontPreset, string>;
  alignments: Record<ProfileTextAlign, string>;

  assetsHeading: string;
  searchPlaceholder: string;
  allCharacters: string;
  allBands: string;
  noAssetsFound: string;
  loadMoreAssets: string;

  layersHeading: string;
  showAllLayers: string;
  unlockAllLayers: string;
  noLayers: string;
  layerVisible: string;
  layerHidden: string;
  layerLocked: string;
  layerUnlocked: string;
  duplicateLayer: string;
  deleteLayer: string;
  bringToFront: string;
  moveForward: string;
  moveBackward: string;
  sendToBack: string;
  layerKindImage: string;
  layerKindText: string;
  layerKindShape: string;

  inspectorHeading: string;
  canvasSettingsHeading: string;
  canvasEmptyHint: string;
  documentTitle: string;
  backgroundColor: string;
  layerLockedNotice: string;
  unlockLayer: string;
  layerName: string;
  positionX: string;
  positionY: string;
  width: string;
  height: string;
  scaleX: string;
  scaleY: string;
  rotation: string;
  opacity: string;
  preserveAspectRatio: string;
  flipX: string;
  flipY: string;
  textContent: string;
  fontSize: string;
  lineSpacing: string;
  textAlign: string;
  fontPreset: string;
  textColor: string;
  outlineColor: string;
  outlineThickness: string;
  shapeType: string;
  fillColor: string;

  canvasAriaLabel: string;
  cornerMaskIndicator: string;
  rotateHandleLabel: string;
  resizeHandleLabel: string;
  previewModeBadge: string;

  exportImportTitle: string;
  tabExportPng: string;
  tabExportJson: string;
  tabImportJson: string;
  exportScale: string;
  exportScale1x: string;
  exportScale2x: string;
  applyCornerRadius: string;
  downloadPng: string;
  copyPng: string;
  copyPngSuccess: string;
  copyPngUnsupported: string;
  copyPngFailed: string;
  exportPngFailed: string;
  exporting: string;
  exportProgress: string;
  exportEncoding: string;
  exportPartialWarning: string;
  exportDocumentJson: string;
  exportDocumentJsonHint: string;
  exportGameSaveJson: string;
  exportGameSaveJsonHint: string;
  importFromFile: string;
  importJsonLabel: string;
  importJsonPlaceholder: string;
  importButton: string;
  importSuccess: string;
  importInvalidError: string;
  importWarningsHeading: string;
  draftSaveQuotaWarning: string;
}

export interface ProfileMakerToolProps {
  locale: AppLocale;
  servers: readonly GameServer[];
  catalog: ProfileServerCatalog;
  strings: ProfileMakerStrings;
}

type MobileTab = "assets" | "inspector" | "layers";

const SHAPE_OPTIONS: readonly ProfileShapeKind[] = [
  "circle",
  "square",
  "star",
  "heart",
  "speechBubble",
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function ShapeMenuIcon({ shape }: { shape: ProfileShapeKind }) {
  const paths: Record<ProfileShapeKind, ReactNode> = {
    circle: <circle cx="12" cy="12" r="8" />,
    square: <rect x="4" y="4" width="16" height="16" rx="1.5" />,
    star: (
      <polygon points="12 3 14.9 8.8 21.3 9.7 16.6 14.2 17.7 20.6 12 17.6 6.3 20.6 7.4 14.2 2.7 9.7 9.1 8.8" />
    ),
    heart: (
      <path d="M12 20s-7.5-4.8-9-9.5C1.9 7 4.4 4 7.7 4c1.9 0 3.5 1 4.3 2.4C12.8 5 14.4 4 16.3 4 19.6 4 22.1 7 21 10.5 19.5 15.2 12 20 12 20Z" />
    ),
    speechBubble: (
      <path d="M4 5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
    ),
  };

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
      {paths[shape]}
    </svg>
  );
}

export default function ProfileMakerTool({
  locale,
  servers,
  catalog,
  strings,
}: ProfileMakerToolProps) {
  const { server, resolvedCatalog, characters, bands, resolveSourceUrl } =
    useProfileCatalog(catalog, servers, locale);

  const {
    state,
    selectedLayer,
    canUndo,
    canRedo,
    actions,
    setViewport,
    setPreviewMode,
    previewCanvasConfig,
    updateCanvasConfig,
    ensureBackgroundBottom,
    markSaved,
  } = useProfileEditor();

  const imageLoader = useMemo(() => new ProfileImageLoader(), []);
  useEffect(() => () => imageLoader.dispose(), [imageLoader]);

  const [mobileTab, setMobileTab] = useState<MobileTab>("assets");
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [exportImportOpen, setExportImportOpen] = useState(false);
  const [quickCopying, setQuickCopying] = useState(false);
  const viewportSizeRef = useRef<{ width: number; height: number }>({
    width: 800,
    height: 500,
  });
  const draftLoadedRef = useRef(false);
  const quotaWarnedRef = useRef(false);

  // Restore draft once on client mount
  useEffect(() => {
    const draft = loadDraftProfileDocument();
    if (draft) {
      actions.replaceDocument(draft, true);
      markSaved();
    }
    draftLoadedRef.current = true;
  }, [actions, markSaved]);

  const persistDraftNow = useCallback(() => {
    if (!draftLoadedRef.current || !stateRef.current.dirty) return;
    const result = saveDraftProfileDocument(stateRef.current.document);
    if (result.ok) {
      quotaWarnedRef.current = false;
      markSaved();
    } else if (result.quotaExceeded && !quotaWarnedRef.current) {
      quotaWarnedRef.current = true;
      showToast({
        id: "profile-maker-storage-quota",
        title: strings.draftSaveQuotaWarning,
        icon: "warning",
        durationMs: 5000,
      });
    }
  }, [markSaved, strings.draftSaveQuotaWarning]);

  // Debounced auto-save when document has unsaved edits
  useEffect(() => {
    if (!draftLoadedRef.current || !state.dirty) return;
    const timer = window.setTimeout(() => {
      persistDraftNow();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [state.dirty, state.document, persistDraftNow]);

  // Flush unsaved edits when leaving/hiding the page before the 500ms debounce fires
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        persistDraftNow();
      }
    };
    window.addEventListener("pagehide", persistDraftNow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", persistDraftNow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      persistDraftNow();
    };
  }, [persistDraftNow]);

  const handleViewportSizeChange = useCallback(
    (size: { width: number; height: number }) => {
      viewportSizeRef.current = size;
    },
    [],
  );

  const handleZoomFit = useCallback(() => {
    const { width, height } = viewportSizeRef.current;
    const pad = width < 640 ? 16 : 32;
    const canvasW = state.document.canvas.width || PROFILE_CANVAS_WIDTH;
    const canvasH = state.document.canvas.height || PROFILE_CANVAS_HEIGHT;
    const fitZoom = clamp(
      Math.min((width - pad) / canvasW, (height - pad) / canvasH),
      PROFILE_VIEWPORT_MIN_ZOOM,
      PROFILE_VIEWPORT_MAX_ZOOM,
    );
    setViewport({ zoom: fitZoom, panX: 0, panY: 0 });
  }, [
    setViewport,
    state.document.canvas.height,
    state.document.canvas.width,
  ]);

  const handleZoomStep = useCallback(
    (delta: number) => {
      setViewport((prev) => ({
        zoom: clamp(
          Math.round((prev.zoom + delta) * 100) / 100,
          PROFILE_VIEWPORT_MIN_ZOOM,
          PROFILE_VIEWPORT_MAX_ZOOM,
        ),
      }));
    },
    [setViewport],
  );

  const stateRef = useRef(state);
  stateRef.current = state;
  const selectedLayerRef = useRef(selectedLayer);
  selectedLayerRef.current = selectedLayer;
  const nudgeRef = useRef<{
    layerId: string;
    x: number;
    y: number;
    baseSnapshot: ProfileEditorSnapshot;
    timer: number | null;
  } | null>(null);

  const flushNudge = useCallback(() => {
    const active = nudgeRef.current;
    if (!active) return;
    if (active.timer !== null) {
      window.clearTimeout(active.timer);
    }
    nudgeRef.current = null;
    actions.commitLayerPatch(
      active.layerId,
      { x: active.x, y: active.y },
      active.baseSnapshot,
    );
  }, [actions]);

  useEffect(() => {
    if (nudgeRef.current && nudgeRef.current.layerId !== selectedLayer?.id) {
      flushNudge();
    }
  }, [flushNudge, selectedLayer?.id]);

  // Global keyboard shortcuts (Undo/Redo, Delete, Arrow nudge)
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };

    const isArrowKey = (key: string) =>
      key === "ArrowLeft" ||
      key === "ArrowRight" ||
      key === "ArrowUp" ||
      key === "ArrowDown";

    const onKeyDown = (event: KeyboardEvent) => {
      if (resetConfirmOpen || exportImportOpen) return;
      if (isEditableTarget(event.target)) return;

      const mod = event.ctrlKey || event.metaKey;
      const lowerKey = event.key.toLowerCase();

      if (mod && !event.shiftKey && lowerKey === "z") {
        event.preventDefault();
        flushNudge();
        actions.undo();
        return;
      }

      if (
        (mod && event.shiftKey && lowerKey === "z") ||
        (mod && !event.shiftKey && lowerKey === "y")
      ) {
        event.preventDefault();
        flushNudge();
        actions.redo();
        return;
      }

      const layer = selectedLayerRef.current;
      if (stateRef.current.isPreviewMode || !layer || layer.locked) return;

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        nudgeRef.current = null;
        actions.removeLayer(layer.id);
        return;
      }

      if (!isArrowKey(event.key)) return;
      event.preventDefault();

      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;

      if (nudgeRef.current && nudgeRef.current.layerId !== layer.id) {
        flushNudge();
      }

      if (!nudgeRef.current) {
        nudgeRef.current = {
          layerId: layer.id,
          x: layer.x + dx,
          y: layer.y + dy,
          baseSnapshot: {
            document: stateRef.current.document,
            selectedLayerId: stateRef.current.selectedLayerId,
          },
          timer: null,
        };
      } else {
        nudgeRef.current.x += dx;
        nudgeRef.current.y += dy;
        if (nudgeRef.current.timer !== null) {
          window.clearTimeout(nudgeRef.current.timer);
        }
      }

      const currentNudge = nudgeRef.current;
      actions.previewLayerPatch(currentNudge.layerId, {
        x: currentNudge.x,
        y: currentNudge.y,
      });
      currentNudge.timer = window.setTimeout(flushNudge, 250);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (isArrowKey(event.key)) {
        flushNudge();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", flushNudge);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", flushNudge);
      flushNudge();
    };
  }, [actions, exportImportOpen, flushNudge, resetConfirmOpen]);

  const handleSelectAsset = useCallback(
    (asset: Parameters<typeof actions.addImageLayer>[0]) => {
      actions.addImageLayer(asset);
    },
    [actions],
  );

  const handleImportDocument = useCallback(
    (doc: Parameters<typeof actions.replaceDocument>[0]) => {
      actions.replaceDocument(doc, false);
    },
    [actions],
  );

  const handleCloseExportImport = useCallback(() => {
    setExportImportOpen(false);
  }, []);

  const handleQuickCopyPng = useCallback(async () => {
    if (quickCopying) return;
    setQuickCopying(true);
    try {
      const result = await copyProfilePngToClipboard(
        stateRef.current.document,
        imageLoader,
        {
          scale: 2,
          applyCornerRadius: stateRef.current.viewport.showCornerMask,
        },
        resolveSourceUrl,
      );
      if (result.status === "copied") {
        const warningSuffix =
          result.failedUrls.length > 0
            ? ` ${strings.exportPartialWarning.replace("{count}", String(result.failedUrls.length))}`
            : "";
        showToast({
          id: "profile-maker-copy-png",
          title: `${strings.copyPngSuccess}${warningSuffix}`,
          icon: result.failedUrls.length > 0 ? "warning" : "success",
          durationMs: 3000,
        });
      } else {
        showToast({
          id: "profile-maker-copy-png",
          title:
            result.status === "unsupported"
              ? strings.copyPngUnsupported
              : strings.copyPngFailed,
          icon: "warning",
          durationMs: 3500,
        });
      }
    } finally {
      setQuickCopying(false);
    }
  }, [
    imageLoader,
    quickCopying,
    resolveSourceUrl,
    strings.copyPngFailed,
    strings.copyPngSuccess,
    strings.copyPngUnsupported,
    strings.exportPartialWarning,
  ]);

  const atLayerLimit = state.document.layers.length >= PROFILE_MAX_ITEMS;
  const zoomPercent = Math.round(state.viewport.zoom * 100);

  return (
    <div className="flex flex-col gap-3">
      {/* Compact top toolbar */}
      <div
        role="toolbar"
        aria-label={strings.toolbarAriaLabel}
        className="outlined-card flex flex-wrap items-center gap-1.5 px-2.5 py-2"
      >
        <button
          type="button"
          onClick={actions.undo}
          disabled={!canUndo}
          title={strings.undo}
          aria-label={strings.undo}
          className="button button-outline button-small text-xs"
        >
          <Icon name="arrowBack" className="h-4 w-4" strokeWidth={1.75} />
          <span className="hidden sm:inline">{strings.undo}</span>
        </button>

        <button
          type="button"
          onClick={actions.redo}
          disabled={!canRedo}
          title={strings.redo}
          aria-label={strings.redo}
          className="button button-outline button-small text-xs"
        >
          <Icon name="arrowForward" className="h-4 w-4" strokeWidth={1.75} />
          <span className="hidden sm:inline">{strings.redo}</span>
        </button>

        <div className="mx-0.5 h-5 w-px bg-divider" aria-hidden="true" />

        <button
          type="button"
          onClick={() => actions.addTextLayer()}
          disabled={atLayerLimit}
          className="button button-outline button-small text-xs"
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
            <path d="M4 7V4h16v3" />
            <path d="M9 20h6" />
            <path d="M12 4v16" />
          </svg>
          <span>{strings.addText}</span>
        </button>

        <Popover
          minWidth={176}
          trigger={({ ref, onClick, ...aria }) => (
            <button
              ref={ref}
              type="button"
              onClick={onClick}
              disabled={atLayerLimit}
              className="button button-outline button-small text-xs"
              {...aria}
            >
              <ShapeMenuIcon shape="star" />
              <span>{strings.addShape}</span>
              <Icon name="chevronDown" className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        >
          {({ close }) => (
            <div className="flex flex-col">
              {SHAPE_OPTIONS.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    actions.addShapeLayer(shape);
                    close();
                  }}
                  className="menu-item min-h-[40px] gap-3 text-sm"
                >
                  <ShapeMenuIcon shape={shape} />
                  <span>{strings.shapes[shape]}</span>
                </button>
              ))}
            </div>
          )}
        </Popover>

        <div className="mx-0.5 h-5 w-px bg-divider" aria-hidden="true" />

        <button
          type="button"
          aria-pressed={state.isPreviewMode}
          onClick={() => setPreviewMode((prev) => !prev)}
          className="button button-outline button-small text-xs"
        >
          <span>{strings.previewMode}</span>
        </button>

        <button
          type="button"
          aria-pressed={state.viewport.showCornerMask}
          onClick={() =>
            setViewport((prev) => ({ showCornerMask: !prev.showCornerMask }))
          }
          className="button button-outline button-small text-xs"
        >
          <span>{strings.cornerMask}</span>
        </button>

        <button
          type="button"
          aria-pressed={state.viewport.snapAngles}
          onClick={() =>
            setViewport((prev) => ({ snapAngles: !prev.snapAngles }))
          }
          className="button button-outline button-small text-xs"
        >
          <span>{strings.angleSnap}</span>
        </button>

        <button
          type="button"
          onClick={ensureBackgroundBottom}
          disabled={state.document.layers.length < 2}
          className="button button-outline button-small text-xs"
        >
          <span>{strings.backgroundToBottom}</span>
        </button>

        <div className="mx-0.5 h-5 w-px bg-divider" aria-hidden="true" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleZoomStep(-PROFILE_VIEWPORT_ZOOM_STEP)}
            title={strings.zoomOut}
            aria-label={strings.zoomOut}
            className="button button-outline button-small px-2 text-xs"
          >
            -
          </button>
          <span className="min-w-[44px] text-center text-xs text-muted">
            {`${zoomPercent}%`}
          </span>
          <button
            type="button"
            onClick={() => handleZoomStep(PROFILE_VIEWPORT_ZOOM_STEP)}
            title={strings.zoomIn}
            aria-label={strings.zoomIn}
            className="button button-outline button-small px-2 text-xs"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleZoomFit}
            className="button button-outline button-small text-xs"
          >
            {strings.zoomFit}
          </button>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setResetConfirmOpen(true)}
            className="button button-outline button-small text-xs text-error"
          >
            {strings.resetCanvas}
          </button>

          <button
            type="button"
            disabled={quickCopying}
            onClick={handleQuickCopyPng}
            className="button button-outline button-small text-xs"
          >
            {quickCopying ? strings.exporting : strings.copyPng}
          </button>

          <button
            type="button"
            onClick={() => setExportImportOpen(true)}
            className="button button-primary button-small text-xs"
          >
            {strings.exportImport}
          </button>
        </div>
      </div>

      {/* Responsive 3-column desktop / sticky-canvas + tabbed mobile workbench */}
      <div className="flex flex-col gap-3 lg:grid lg:h-[calc(100vh-170px)] lg:min-h-[600px] lg:grid-cols-[280px_minmax(0,1fr)_300px] xl:grid-cols-[312px_minmax(0,1fr)_324px]">
        {/* Center canvas viewport (sticky on mobile, center column on desktop) */}
        <div className="sticky top-0 z-10 h-[36vh] min-h-[240px] max-h-[360px] bg-page lg:static lg:order-2 lg:h-full lg:max-h-none lg:min-h-0">
          <ProfileCanvasViewport
            document={state.document}
            selectedLayer={selectedLayer}
            viewport={state.viewport}
            isPreviewMode={state.isPreviewMode}
            imageLoader={imageLoader}
            resolveSourceUrl={resolveSourceUrl}
            actions={actions}
            setViewport={setViewport}
            onViewportSizeChange={handleViewportSizeChange}
            strings={strings}
          />
        </div>

        {/* Mobile bottom panel switcher (< lg) */}
        <div
          role="tablist"
          aria-label={strings.toolbarAriaLabel}
          className="tabs rounded-[2px] border border-divider bg-paper lg:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "assets"}
            onClick={() => setMobileTab("assets")}
            className="tab flex-1 min-h-[44px]"
          >
            {strings.tabAssets}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "inspector"}
            onClick={() => setMobileTab("inspector")}
            className="tab flex-1 min-h-[44px]"
          >
            {strings.tabInspector}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "layers"}
            onClick={() => setMobileTab("layers")}
            className="tab flex-1 min-h-[44px]"
          >
            {strings.tabLayers}
          </button>
        </div>

        {/* Left column: Asset picker */}
        <div
          className={`${
            mobileTab === "assets" ? "flex h-[460px]" : "hidden"
          } min-h-0 flex-col lg:order-1 lg:flex lg:h-full`}
        >
          <AssetPickerPanel
            catalog={resolvedCatalog}
            characters={characters}
            bands={bands}
            onSelectAsset={handleSelectAsset}
            strings={strings}
          />
        </div>

        {/* Right column: Layer list + Layer inspector */}
        <div
          className={`${
            mobileTab === "layers" || mobileTab === "inspector"
              ? "flex"
              : "hidden"
          } min-h-0 flex-col gap-3 lg:order-3 lg:flex lg:h-full`}
        >
          <div
            className={`${
              mobileTab === "layers" ? "flex h-[420px]" : "hidden"
            } min-h-0 flex-col lg:flex lg:h-auto lg:max-h-[42%] lg:shrink-0`}
          >
            <LayerListPanel
              layers={state.document.layers}
              selectedLayerId={state.selectedLayerId}
              actions={actions}
              strings={strings}
            />
          </div>

          <div
            className={`${
              mobileTab === "inspector" ? "flex min-h-[360px]" : "hidden"
            } min-h-0 flex-1 flex-col lg:flex`}
          >
            <LayerInspectorPanel
              document={state.document}
              selectedLayer={selectedLayer}
              selectedLayerId={state.selectedLayerId}
              actions={actions}
              previewCanvasConfig={previewCanvasConfig}
              updateCanvasConfig={updateCanvasConfig}
              strings={strings}
            />
          </div>
        </div>
      </div>

      {/* Reset Canvas confirmation dialog */}
      <Modal
        isOpen={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title={strings.resetConfirmTitle}
        closeLabel={strings.close}
        size="sm"
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink">{strings.resetConfirmMessage}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetConfirmOpen(false)}
              className="button button-outline"
            >
              {strings.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                actions.resetCanvas();
                clearDraftProfileDocument();
                handleZoomFit();
                setResetConfirmOpen(false);
              }}
              className="button button-primary"
            >
              {strings.resetConfirmAction}
            </button>
          </div>
        </div>
      </Modal>

      {/* Export / Import dialog (lazy-loaded on demand) */}
      {exportImportOpen && (
        <ExportImportDialog
          isOpen={exportImportOpen}
          onClose={handleCloseExportImport}
          document={state.document}
          imageLoader={imageLoader}
          resolvedCatalog={resolvedCatalog}
          server={server}
          resolveSourceUrl={resolveSourceUrl}
          onImportDocument={handleImportDocument}
          strings={strings}
        />
      )}
    </div>
  );
}
