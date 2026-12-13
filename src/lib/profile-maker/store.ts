"use client";

import { useCallback, useMemo, useReducer } from "react";
import type {
  ProfileAssetItem,
  ProfileCanvasConfig,
  ProfileDocument,
  ProfileDocumentMeta,
  ProfileEditorActions,
  ProfileEditorSnapshot,
  ProfileEditorState,
  ProfileImageLayer,
  ProfileImageSourceRef,
  ProfileLayer,
  ProfileShapeKind,
  ProfileShapeLayer,
  ProfileTextLayer,
  ProfileViewportState,
} from "@/types/profile-maker";
import {
  PROFILE_CANVAS_HEIGHT,
  PROFILE_CANVAS_WIDTH,
  PROFILE_DEFAULT_BACKGROUND_COLOR,
  PROFILE_MAX_HISTORY,
  PROFILE_MAX_ITEMS,
  PROFILE_PREVIEW_CORNER_RADIUS,
  PROFILE_VIEWPORT_MAX_ZOOM,
  PROFILE_VIEWPORT_MIN_ZOOM,
} from "./constants";
import {
  createDefaultShapeLayer,
  createDefaultTextLayer,
  createEmptyProfileDocument,
  createImageLayerFromAsset,
  ensureBackgroundFirst,
} from "./document";

export type ProfileLayerPatch =
  | Partial<ProfileImageLayer>
  | Partial<ProfileTextLayer>
  | Partial<ProfileShapeLayer>;

export type ProfileCanvasConfigPatch = Partial<ProfileCanvasConfig> & {
  title?: string | undefined;
  server?: string | undefined;
};

export type ProfileViewportPatch =
  | Partial<ProfileViewportState>
  | ((prev: ProfileViewportState) => Partial<ProfileViewportState>);

export type ProfileEditorAction =
  | { type: "selectLayer"; id: string | null }
  | {
      type: "addImageLayer";
      asset: ProfileAssetItem;
      naturalSize?: { width: number; height: number } | undefined;
    }
  | { type: "addTextLayer"; preset?: Partial<ProfileTextLayer> | undefined }
  | { type: "addShapeLayer"; shape: ProfileShapeKind }
  | { type: "duplicateLayer"; id: string }
  | { type: "removeLayer"; id: string }
  | { type: "previewLayerPatch"; id: string; patch: ProfileLayerPatch; markDirty?: boolean | undefined }
  | {
      type: "commitLayerPatch";
      id: string;
      patch: ProfileLayerPatch;
      baseSnapshot?: ProfileEditorSnapshot | undefined;
    }
  | { type: "reorderLayers"; fromIndex: number; toIndex: number }
  | {
      type: "moveLayerStep";
      id: string;
      direction: "front" | "back" | "forward" | "backward";
    }
  | { type: "toggleLayerVisibility"; id: string }
  | { type: "toggleLayerLock"; id: string }
  | { type: "showAllLayers" }
  | { type: "unlockAllLayers" }
  | { type: "undo" }
  | { type: "redo" }
  | {
      type: "replaceDocument";
      doc: ProfileDocument;
      resetHistory?: boolean | undefined;
    }
  | { type: "resetCanvas" }
  | { type: "setViewport"; patch: ProfileViewportPatch }
  | {
      type: "setPreviewMode";
      isPreviewMode: boolean | ((prev: boolean) => boolean);
    }
  | {
      type: "previewCanvasConfig";
      patch: ProfileCanvasConfigPatch;
      metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">> | undefined;
    }
  | {
      type: "updateCanvasConfig";
      patch: ProfileCanvasConfigPatch;
      metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">> | undefined;
      baseSnapshot?: ProfileEditorSnapshot | undefined;
    }
  | { type: "ensureBackgroundBottom" }
  | { type: "markSaved" };

const DEFAULT_VIEWPORT_STATE: ProfileViewportState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  showCornerMask: true,
  snapAngles: true,
};

function createSnapshot(source: ProfileEditorSnapshot): ProfileEditorSnapshot {
  return {
    document: source.document,
    selectedLayerId: source.selectedLayerId,
  };
}

function pushHistorySnapshot(
  stack: readonly ProfileEditorSnapshot[],
  snapshot: ProfileEditorSnapshot,
): ProfileEditorSnapshot[] {
  const next = [...stack, snapshot];
  if (next.length > PROFILE_MAX_HISTORY) {
    return next.slice(next.length - PROFILE_MAX_HISTORY);
  }
  return next;
}

function touchMeta(meta: ProfileDocumentMeta): ProfileDocumentMeta {
  return {
    ...meta,
    updatedAt: new Date().toISOString(),
  };
}

function createDuplicateLayerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `layer-${crypto.randomUUID()}`;
  }
  return `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function clampOpacity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(PROFILE_VIEWPORT_MAX_ZOOM, Math.max(PROFILE_VIEWPORT_MIN_ZOOM, value));
}

function areImageSourcesEqual(a: ProfileImageSourceRef, b: ProfileImageSourceRef): boolean {
  return (
    a.assetKind === b.assetKind &&
    a.assetId === b.assetId &&
    a.assetPath === b.assetPath &&
    a.variant === b.variant
  );
}

function areLayersEqual(a: ProfileLayer, b: ProfileLayer): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  const aRecord = a as unknown as Record<string, unknown>;
  const bRecord = b as unknown as Record<string, unknown>;
  const keysA = Object.keys(aRecord);
  const keysB = Object.keys(bRecord);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (key === "source" && a.kind === "image" && b.kind === "image") {
      if (!areImageSourcesEqual(a.source, b.source)) return false;
      continue;
    }
    if (!Object.is(aRecord[key], bRecord[key])) return false;
  }
  return true;
}

const BASE_LAYER_KEYS = new Set([
  "name",
  "x",
  "y",
  "width",
  "height",
  "scaleX",
  "scaleY",
  "rotation",
  "opacity",
  "visible",
  "locked",
  "preserveAspectRatio",
]);

const IMAGE_LAYER_KEYS = new Set([...BASE_LAYER_KEYS, "source", "flipX", "flipY"]);

const TEXT_LAYER_KEYS = new Set([
  ...BASE_LAYER_KEYS,
  "text",
  "fontSize",
  "lineSpacing",
  "align",
  "fontPreset",
  "color",
  "outlineColor",
  "outlineThickness",
]);

const SHAPE_LAYER_KEYS = new Set([
  ...BASE_LAYER_KEYS,
  "shape",
  "fillColor",
  "outlineColor",
  "outlineThickness",
]);

function getAllowedKeysForKind(kind: ProfileLayer["kind"]): Set<string> {
  switch (kind) {
    case "image":
      return IMAGE_LAYER_KEYS;
    case "text":
      return TEXT_LAYER_KEYS;
    case "shape":
      return SHAPE_LAYER_KEYS;
  }
}

function applyLayerPatch(layer: ProfileLayer, patch: ProfileLayerPatch): ProfileLayer {
  const allowedKeys = getAllowedKeysForKind(layer.kind);
  const nextRecord: Record<string, unknown> = {
    ...(layer as unknown as Record<string, unknown>),
  };
  const patchRecord = patch as unknown as Record<string, unknown>;
  let mutated = false;

  for (const key of Object.keys(patchRecord)) {
    if (!allowedKeys.has(key)) continue;
    const rawValue = patchRecord[key];
    if (rawValue === undefined) continue;
    const nextValue =
      key === "opacity" && typeof rawValue === "number" ? clampOpacity(rawValue) : rawValue;
    if (!Object.is(nextRecord[key], nextValue)) {
      nextRecord[key] = nextValue;
      mutated = true;
    }
  }

  if (!mutated) return layer;
  return nextRecord as unknown as ProfileLayer;
}

function cloneLayerForDuplicate(source: ProfileLayer): ProfileLayer {
  const baseName = source.name.endsWith(" (Copy)") ? source.name : `${source.name} (Copy)`;
  const common = {
    id: createDuplicateLayerId(),
    name: baseName,
    x: source.x + 20,
    y: source.y + 20,
    locked: false,
  };
  if (source.kind === "image") {
    return {
      ...source,
      ...common,
      source: { ...source.source },
    };
  }
  return {
    ...source,
    ...common,
  };
}

function addLayerWithHistory(
  state: ProfileEditorState,
  newLayer: ProfileLayer,
  insertIndex?: number,
): ProfileEditorState {
  const nextLayers = [...state.document.layers];
  if (insertIndex === undefined || insertIndex < 0 || insertIndex >= nextLayers.length) {
    nextLayers.push(newLayer);
  } else {
    nextLayers.splice(insertIndex, 0, newLayer);
  }

  return {
    ...state,
    document: {
      ...state.document,
      layers: nextLayers,
      meta: touchMeta(state.document.meta),
    },
    selectedLayerId: newLayer.id,
    undoStack: pushHistorySnapshot(state.undoStack, createSnapshot(state)),
    redoStack: [],
    dirty: true,
  };
}

function commitLayersMutation(
  state: ProfileEditorState,
  nextLayers: ProfileLayer[],
  nextSelectedLayerId: string | null = state.selectedLayerId,
): ProfileEditorState {
  return {
    ...state,
    document: {
      ...state.document,
      layers: nextLayers,
      meta: touchMeta(state.document.meta),
    },
    selectedLayerId: nextSelectedLayerId,
    undoStack: pushHistorySnapshot(state.undoStack, createSnapshot(state)),
    redoStack: [],
    dirty: true,
  };
}

function resolveNextCanvasAndMeta(
  doc: ProfileDocument,
  patch: ProfileCanvasConfigPatch,
  metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
): {
  nextCanvas: ProfileCanvasConfig;
  nextTitle: string;
  nextServer: string | undefined;
  changed: boolean;
} {
  const nextCanvas: ProfileCanvasConfig = {
    width: patch.width !== undefined ? patch.width : doc.canvas.width,
    height: patch.height !== undefined ? patch.height : doc.canvas.height,
    cornerRadius:
      patch.cornerRadius !== undefined ? patch.cornerRadius : doc.canvas.cornerRadius,
    backgroundColor:
      patch.backgroundColor !== undefined
        ? patch.backgroundColor
        : doc.canvas.backgroundColor,
  };

  const nextTitle =
    metaPatch?.title !== undefined
      ? metaPatch.title
      : patch.title !== undefined
        ? patch.title
        : doc.meta.title;
  const nextServer =
    metaPatch?.server !== undefined
      ? metaPatch.server
      : patch.server !== undefined
        ? patch.server
        : doc.meta.server;

  const canvasChanged =
    nextCanvas.width !== doc.canvas.width ||
    nextCanvas.height !== doc.canvas.height ||
    nextCanvas.cornerRadius !== doc.canvas.cornerRadius ||
    nextCanvas.backgroundColor !== doc.canvas.backgroundColor;
  const metaChanged = nextTitle !== doc.meta.title || nextServer !== doc.meta.server;

  return {
    nextCanvas,
    nextTitle,
    nextServer,
    changed: canvasChanged || metaChanged,
  };
}

function areCanvasAndMetaEqual(
  a: ProfileDocument,
  bCanvas: ProfileCanvasConfig,
  bTitle: string,
  bServer: string | undefined,
): boolean {
  return (
    a.canvas.width === bCanvas.width &&
    a.canvas.height === bCanvas.height &&
    a.canvas.cornerRadius === bCanvas.cornerRadius &&
    a.canvas.backgroundColor === bCanvas.backgroundColor &&
    a.meta.title === bTitle &&
    a.meta.server === bServer
  );
}

/**
 * Create the initial editor state for an optional starting document.
 */
export function createInitialProfileEditorState(doc?: ProfileDocument): ProfileEditorState {
  return {
    document: doc ?? createEmptyProfileDocument(),
    selectedLayerId: null,
    undoStack: [],
    redoStack: [],
    viewport: { ...DEFAULT_VIEWPORT_STATE },
    isPreviewMode: false,
    dirty: false,
  };
}

/**
 * Pure immutable reducer driving all profile editor state transitions.
 */
export function profileEditorReducer(
  state: ProfileEditorState,
  action: ProfileEditorAction,
): ProfileEditorState {
  switch (action.type) {
    case "selectLayer": {
      if (action.id === null) {
        return state.selectedLayerId === null ? state : { ...state, selectedLayerId: null };
      }
      const exists = state.document.layers.some((layer) => layer.id === action.id);
      if (!exists || state.selectedLayerId === action.id) return state;
      return { ...state, selectedLayerId: action.id };
    }

    case "addImageLayer": {
      if (state.document.layers.length >= PROFILE_MAX_ITEMS) return state;
      const layer = createImageLayerFromAsset(action.asset, action.naturalSize);
      return addLayerWithHistory(state, layer);
    }

    case "addTextLayer": {
      if (state.document.layers.length >= PROFILE_MAX_ITEMS) return state;
      const layer = createDefaultTextLayer(action.preset);
      return addLayerWithHistory(state, layer);
    }

    case "addShapeLayer": {
      if (state.document.layers.length >= PROFILE_MAX_ITEMS) return state;
      const layer = createDefaultShapeLayer(action.shape);
      return addLayerWithHistory(state, layer);
    }

    case "duplicateLayer": {
      if (state.document.layers.length >= PROFILE_MAX_ITEMS) return state;
      const sourceIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (sourceIndex < 0) return state;
      const sourceLayer = state.document.layers[sourceIndex];
      if (!sourceLayer) return state;
      const duplicated = cloneLayerForDuplicate(sourceLayer);
      return addLayerWithHistory(state, duplicated, sourceIndex + 1);
    }

    case "removeLayer": {
      const targetIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (targetIndex < 0) return state;
      const nextLayers = state.document.layers.filter((layer) => layer.id !== action.id);
      const nextSelectedId = state.selectedLayerId === action.id ? null : state.selectedLayerId;
      return commitLayersMutation(state, nextLayers, nextSelectedId);
    }

    case "previewLayerPatch": {
      const targetIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (targetIndex < 0) return state;
      const currentLayer = state.document.layers[targetIndex];
      if (!currentLayer) return state;
      const patchUnlock = (action.patch as { locked?: boolean }).locked === false;
      if (currentLayer.locked && !patchUnlock) return state;

      const nextLayer = applyLayerPatch(currentLayer, action.patch);
      if (areLayersEqual(currentLayer, nextLayer)) return state;

      const nextLayers = [...state.document.layers];
      nextLayers[targetIndex] = nextLayer;
      return {
        ...state,
        document: {
          ...state.document,
          layers: nextLayers,
        },
        ...(action.markDirty ? { dirty: true } : {}),
      };
    }

    case "commitLayerPatch": {
      const targetIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (targetIndex < 0) return state;
      const currentLayer = state.document.layers[targetIndex];
      if (!currentLayer) return state;
      const patchUnlock = (action.patch as { locked?: boolean }).locked === false;
      if (currentLayer.locked && !patchUnlock) return state;

      const nextLayer = applyLayerPatch(currentLayer, action.patch);
      const comparisonSnapshot = action.baseSnapshot ?? createSnapshot(state);
      const baseLayer = comparisonSnapshot.document.layers.find((layer) => layer.id === action.id);
      const changedFromBase = !baseLayer || !areLayersEqual(baseLayer, nextLayer);

      const nextLayers = [...state.document.layers];
      nextLayers[targetIndex] = nextLayer;

      if (!changedFromBase) {
        if (areLayersEqual(currentLayer, nextLayer)) return state;
        return {
          ...state,
          document: {
            ...state.document,
            layers: nextLayers,
          },
        };
      }

      return {
        ...state,
        document: {
          ...state.document,
          layers: nextLayers,
          meta: touchMeta(state.document.meta),
        },
        undoStack: pushHistorySnapshot(state.undoStack, comparisonSnapshot),
        redoStack: [],
        dirty: true,
      };
    }

    case "reorderLayers": {
      const { fromIndex, toIndex } = action;
      const count = state.document.layers.length;
      if (
        !Number.isInteger(fromIndex) ||
        !Number.isInteger(toIndex) ||
        fromIndex < 0 ||
        fromIndex >= count ||
        toIndex < 0 ||
        toIndex >= count ||
        fromIndex === toIndex
      ) {
        return state;
      }

      const nextLayers = [...state.document.layers];
      const [moved] = nextLayers.splice(fromIndex, 1);
      if (!moved) return state;
      nextLayers.splice(toIndex, 0, moved);
      return commitLayersMutation(state, nextLayers);
    }

    case "moveLayerStep": {
      const count = state.document.layers.length;
      const fromIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (fromIndex < 0 || count <= 1) return state;

      let toIndex = fromIndex;
      switch (action.direction) {
        case "front":
          toIndex = count - 1;
          break;
        case "back":
          toIndex = 0;
          break;
        case "forward":
          toIndex = Math.min(count - 1, fromIndex + 1);
          break;
        case "backward":
          toIndex = Math.max(0, fromIndex - 1);
          break;
      }

      if (toIndex === fromIndex) return state;
      const nextLayers = [...state.document.layers];
      const [moved] = nextLayers.splice(fromIndex, 1);
      if (!moved) return state;
      nextLayers.splice(toIndex, 0, moved);
      return commitLayersMutation(state, nextLayers);
    }

    case "toggleLayerVisibility": {
      const targetIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (targetIndex < 0) return state;
      const targetLayer = state.document.layers[targetIndex];
      if (!targetLayer) return state;
      const nextLayers = [...state.document.layers];
      nextLayers[targetIndex] = { ...targetLayer, visible: !targetLayer.visible };
      return commitLayersMutation(state, nextLayers);
    }

    case "toggleLayerLock": {
      const targetIndex = state.document.layers.findIndex((layer) => layer.id === action.id);
      if (targetIndex < 0) return state;
      const targetLayer = state.document.layers[targetIndex];
      if (!targetLayer) return state;
      const nextLayers = [...state.document.layers];
      nextLayers[targetIndex] = { ...targetLayer, locked: !targetLayer.locked };
      return commitLayersMutation(state, nextLayers);
    }

    case "showAllLayers": {
      const hasHidden = state.document.layers.some((layer) => !layer.visible);
      if (!hasHidden) return state;
      const nextLayers = state.document.layers.map((layer) =>
        layer.visible ? layer : { ...layer, visible: true },
      );
      return commitLayersMutation(state, nextLayers);
    }

    case "unlockAllLayers": {
      const hasLocked = state.document.layers.some((layer) => layer.locked);
      if (!hasLocked) return state;
      const nextLayers = state.document.layers.map((layer) =>
        layer.locked ? { ...layer, locked: false } : layer,
      );
      return commitLayersMutation(state, nextLayers);
    }

    case "undo": {
      if (state.undoStack.length === 0) return state;
      const previous = state.undoStack[state.undoStack.length - 1];
      if (!previous) return state;
      return {
        ...state,
        document: previous.document,
        selectedLayerId: previous.selectedLayerId,
        undoStack: state.undoStack.slice(0, -1),
        redoStack: pushHistorySnapshot(state.redoStack, createSnapshot(state)),
        dirty: true,
      };
    }

    case "redo": {
      if (state.redoStack.length === 0) return state;
      const nextSnapshot = state.redoStack[state.redoStack.length - 1];
      if (!nextSnapshot) return state;
      return {
        ...state,
        document: nextSnapshot.document,
        selectedLayerId: nextSnapshot.selectedLayerId,
        undoStack: pushHistorySnapshot(state.undoStack, createSnapshot(state)),
        redoStack: state.redoStack.slice(0, -1),
        dirty: true,
      };
    }

    case "replaceDocument": {
      if (action.resetHistory) {
        return {
          ...state,
          document: action.doc,
          selectedLayerId: null,
          undoStack: [],
          redoStack: [],
          dirty: false,
        };
      }
      return {
        ...state,
        document: action.doc,
        selectedLayerId: null,
        undoStack: pushHistorySnapshot(state.undoStack, createSnapshot(state)),
        redoStack: [],
        dirty: true,
      };
    }

    case "resetCanvas": {
      const isAlreadyCleanDefault =
        state.document.layers.length === 0 &&
        state.document.canvas.width === PROFILE_CANVAS_WIDTH &&
        state.document.canvas.height === PROFILE_CANVAS_HEIGHT &&
        state.document.canvas.cornerRadius === PROFILE_PREVIEW_CORNER_RADIUS &&
        state.document.canvas.backgroundColor === PROFILE_DEFAULT_BACKGROUND_COLOR &&
        state.document.meta.title === "Untitled Profile";
      if (isAlreadyCleanDefault) {
        return state.selectedLayerId === null ? state : { ...state, selectedLayerId: null };
      }

      const emptyDoc = createEmptyProfileDocument(undefined, state.document.meta.server);
      return {
        ...state,
        document: emptyDoc,
        selectedLayerId: null,
        undoStack: pushHistorySnapshot(state.undoStack, createSnapshot(state)),
        redoStack: [],
        dirty: true,
      };
    }

    case "setViewport": {
      const patch =
        typeof action.patch === "function" ? action.patch(state.viewport) : action.patch;
      const nextViewport: ProfileViewportState = {
        zoom: patch.zoom !== undefined ? clampZoom(patch.zoom) : state.viewport.zoom,
        panX: patch.panX !== undefined ? patch.panX : state.viewport.panX,
        panY: patch.panY !== undefined ? patch.panY : state.viewport.panY,
        showCornerMask:
          patch.showCornerMask !== undefined
            ? patch.showCornerMask
            : state.viewport.showCornerMask,
        snapAngles:
          patch.snapAngles !== undefined ? patch.snapAngles : state.viewport.snapAngles,
      };
      if (
        nextViewport.zoom === state.viewport.zoom &&
        nextViewport.panX === state.viewport.panX &&
        nextViewport.panY === state.viewport.panY &&
        nextViewport.showCornerMask === state.viewport.showCornerMask &&
        nextViewport.snapAngles === state.viewport.snapAngles
      ) {
        return state;
      }
      return {
        ...state,
        viewport: nextViewport,
      };
    }

    case "setPreviewMode": {
      const nextPreviewMode =
        typeof action.isPreviewMode === "function"
          ? action.isPreviewMode(state.isPreviewMode)
          : action.isPreviewMode;
      if (nextPreviewMode === state.isPreviewMode) return state;
      return {
        ...state,
        isPreviewMode: nextPreviewMode,
      };
    }

    case "previewCanvasConfig": {
      const { nextCanvas, nextTitle, nextServer, changed } = resolveNextCanvasAndMeta(
        state.document,
        action.patch,
        action.metaPatch,
      );
      if (!changed) return state;

      const nextMeta: ProfileDocumentMeta = {
        ...state.document.meta,
        title: nextTitle,
        ...(nextServer !== undefined ? { server: nextServer } : {}),
      };

      return {
        ...state,
        document: {
          ...state.document,
          canvas: nextCanvas,
          meta: nextMeta,
        },
      };
    }

    case "updateCanvasConfig": {
      const { nextCanvas, nextTitle, nextServer, changed } = resolveNextCanvasAndMeta(
        state.document,
        action.patch,
        action.metaPatch,
      );
      const comparisonSnapshot = action.baseSnapshot ?? createSnapshot(state);
      const changedFromBase = !areCanvasAndMetaEqual(
        comparisonSnapshot.document,
        nextCanvas,
        nextTitle,
        nextServer,
      );

      if (!changedFromBase) {
        if (!changed) return state;
        const revertedMeta: ProfileDocumentMeta = {
          ...state.document.meta,
          title: nextTitle,
          ...(nextServer !== undefined ? { server: nextServer } : {}),
        };
        return {
          ...state,
          document: {
            ...state.document,
            canvas: nextCanvas,
            meta: revertedMeta,
          },
        };
      }

      const nextMeta: ProfileDocumentMeta = {
        ...state.document.meta,
        title: nextTitle,
        updatedAt: new Date().toISOString(),
        ...(nextServer !== undefined ? { server: nextServer } : {}),
      };

      return {
        ...state,
        document: {
          ...state.document,
          canvas: nextCanvas,
          meta: nextMeta,
        },
        undoStack: pushHistorySnapshot(state.undoStack, comparisonSnapshot),
        redoStack: [],
        dirty: true,
      };
    }

    case "ensureBackgroundBottom": {
      const reordered = ensureBackgroundFirst(state.document.layers);
      const changed =
        reordered.length === state.document.layers.length &&
        reordered.some((layer, idx) => layer.id !== state.document.layers[idx]?.id);
      if (!changed) return state;
      return commitLayersMutation(state, reordered);
    }

    case "markSaved": {
      return state.dirty ? { ...state, dirty: false } : state;
    }
  }
}

export interface UseProfileEditorResult {
  state: ProfileEditorState;
  selectedLayer: ProfileLayer | null;
  canUndo: boolean;
  canRedo: boolean;
  actions: ProfileEditorActions;
  setViewport: (patch: ProfileViewportPatch) => void;
  setPreviewMode: (isPreviewMode: boolean | ((prev: boolean) => boolean)) => void;
  previewCanvasConfig: (
    patch: ProfileCanvasConfigPatch,
    metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
  ) => void;
  updateCanvasConfig: (
    patch: ProfileCanvasConfigPatch,
    metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
    baseSnapshot?: ProfileEditorSnapshot,
  ) => void;
  ensureBackgroundBottom: () => void;
  markSaved: () => void;
}

/**
 * React hook managing profile editor state, undo/redo history, viewport, and layer actions.
 */
export function useProfileEditor(initialDocument?: ProfileDocument): UseProfileEditorResult {
  const [state, dispatch] = useReducer(
    profileEditorReducer,
    initialDocument,
    createInitialProfileEditorState,
  );

  const selectedLayer = useMemo(() => {
    if (state.selectedLayerId === null) return null;
    return state.document.layers.find((layer) => layer.id === state.selectedLayerId) ?? null;
  }, [state.document.layers, state.selectedLayerId]);

  const actions = useMemo<ProfileEditorActions>(
    () => ({
      selectLayer: (id) => dispatch({ type: "selectLayer", id }),
      addImageLayer: (asset, naturalSize) =>
        dispatch({ type: "addImageLayer", asset, naturalSize }),
      addTextLayer: (preset) => dispatch({ type: "addTextLayer", preset }),
      addShapeLayer: (shape) => dispatch({ type: "addShapeLayer", shape }),
      duplicateLayer: (id) => dispatch({ type: "duplicateLayer", id }),
      removeLayer: (id) => dispatch({ type: "removeLayer", id }),
      previewLayerPatch: (id, patch, markDirty) =>
        dispatch({ type: "previewLayerPatch", id, patch, markDirty }),
      commitLayerPatch: (id, patch, baseSnapshot) =>
        dispatch({ type: "commitLayerPatch", id, patch, baseSnapshot }),
      reorderLayers: (fromIndex, toIndex) =>
        dispatch({ type: "reorderLayers", fromIndex, toIndex }),
      moveLayerStep: (id, direction) => dispatch({ type: "moveLayerStep", id, direction }),
      toggleLayerVisibility: (id) => dispatch({ type: "toggleLayerVisibility", id }),
      toggleLayerLock: (id) => dispatch({ type: "toggleLayerLock", id }),
      showAllLayers: () => dispatch({ type: "showAllLayers" }),
      unlockAllLayers: () => dispatch({ type: "unlockAllLayers" }),
      undo: () => dispatch({ type: "undo" }),
      redo: () => dispatch({ type: "redo" }),
      replaceDocument: (doc, resetHistory) =>
        dispatch({ type: "replaceDocument", doc, resetHistory }),
      resetCanvas: () => dispatch({ type: "resetCanvas" }),
    }),
    [],
  );

  const setViewport = useCallback(
    (patch: ProfileViewportPatch) => dispatch({ type: "setViewport", patch }),
    [],
  );

  const setPreviewMode = useCallback(
    (isPreviewMode: boolean | ((prev: boolean) => boolean)) =>
      dispatch({ type: "setPreviewMode", isPreviewMode }),
    [],
  );

  const previewCanvasConfig = useCallback(
    (
      patch: ProfileCanvasConfigPatch,
      metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
    ) => dispatch({ type: "previewCanvasConfig", patch, metaPatch }),
    [],
  );

  const updateCanvasConfig = useCallback(
    (
      patch: ProfileCanvasConfigPatch,
      metaPatch?: Partial<Pick<ProfileDocumentMeta, "title" | "server">>,
      baseSnapshot?: ProfileEditorSnapshot,
    ) => dispatch({ type: "updateCanvasConfig", patch, metaPatch, baseSnapshot }),
    [],
  );

  const ensureBackgroundBottom = useCallback(
    () => dispatch({ type: "ensureBackgroundBottom" }),
    [],
  );

  const markSaved = useCallback(() => dispatch({ type: "markSaved" }), []);

  return {
    state,
    selectedLayer,
    canUndo: state.undoStack.length > 0,
    canRedo: state.redoStack.length > 0,
    actions,
    setViewport,
    setPreviewMode,
    previewCanvasConfig,
    updateCanvasConfig,
    ensureBackgroundBottom,
    markSaved,
  };
}
