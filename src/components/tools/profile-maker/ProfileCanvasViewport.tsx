"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  PROFILE_BASE_UNIT_HEIGHT,
  PROFILE_ELEMENT_MAX_SCALE,
  PROFILE_ELEMENT_MIN_SCALE,
  PROFILE_ROTATION_SNAP_DEGREES,
  PROFILE_ROTATION_SNAP_THRESHOLD,
  PROFILE_VIEWPORT_MAX_ZOOM,
  PROFILE_VIEWPORT_MIN_ZOOM,
  getDefaultAspectRatioForAssetKind,
} from "@/lib/profile-maker/constants";
import { computeBaseDimensionsForRatio } from "@/lib/profile-maker/document";
import type { ProfileImageLoader } from "@/lib/profile-maker/image-loader";
import { clearTextWrapCache, renderProfileDocument } from "@/lib/profile-maker/renderer";
import type { ProfileViewportPatch } from "@/lib/profile-maker/store";
import type {
  ProfileDocument,
  ProfileEditorActions,
  ProfileEditorSnapshot,
  ProfileImageSourceRef,
  ProfileLayer,
  ProfileViewportState,
} from "@/types/profile-maker";
import type { ProfileMakerStrings } from "./ProfileMakerTool";
import SelectionGizmoOverlay from "./SelectionGizmoOverlay";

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

function shortestAngleDiff(fromDeg: number, toDeg: number): number {
  let diff = (toDeg - fromDeg) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

function hitTestLayer(
  layer: ProfileLayer,
  px: number,
  py: number,
  padding = 0,
): boolean {
  if (!layer.visible) return false;
  const effW = Math.abs(layer.width * layer.scaleX);
  const effH = Math.abs(layer.height * layer.scaleY);
  if (effW <= 0 || effH <= 0) return false;

  const dx = px - layer.x;
  const dy = py - layer.y;
  const rad = (-layer.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  return Math.abs(localX) <= effW / 2 + padding && Math.abs(localY) <= effH / 2 + padding;
}

function findTopLayerAt(
  layers: readonly ProfileLayer[],
  px: number,
  py: number,
): ProfileLayer | null {
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (layer && hitTestLayer(layer, px, py)) {
      return layer;
    }
  }
  return null;
}

type GestureState =
  | {
      kind: "pan";
      pointerId: number;
      startClientX: number;
      startClientY: number;
      initPanX: number;
      initPanY: number;
      dragStarted?: boolean | undefined;
    }
  | {
      kind: "move";
      pointerId: number;
      layerId: string;
      startClientX: number;
      startClientY: number;
      startCanvasX: number;
      startCanvasY: number;
      initX: number;
      initY: number;
      baseSnapshot: ProfileEditorSnapshot;
      preservedPatch?: Partial<ProfileLayer> | undefined;
      latestPatch: Partial<ProfileLayer> | null;
      dragStarted?: boolean | undefined;
    }
  | {
      kind: "pinch-layer";
      layerId: string;
      initDist: number;
      initAngle: number;
      initMidX: number;
      initMidY: number;
      initX: number;
      initY: number;
      initScaleX: number;
      initScaleY: number;
      signX: -1 | 1;
      signY: -1 | 1;
      initRotation: number;
      initZoom: number;
      baseSnapshot: ProfileEditorSnapshot;
      latestPatch: Partial<ProfileLayer> | null;
    }
  | {
      kind: "pinch-viewport";
      initDist: number;
      initMidX: number;
      initMidY: number;
      initZoom: number;
      initPanX: number;
      initPanY: number;
    };

export interface ProfileCanvasViewportProps {
  document: ProfileDocument;
  selectedLayer: ProfileLayer | null;
  viewport: ProfileViewportState;
  isPreviewMode: boolean;
  isPanMode?: boolean;
  onExitPanMode?: () => void;
  imageLoader: ProfileImageLoader;
  resolveSourceUrl: (source: ProfileImageSourceRef) => string | null;
  actions: ProfileEditorActions;
  setViewport: (patch: ProfileViewportPatch) => void;
  onViewportSizeChange?: (size: { width: number; height: number }) => void;
  strings: ProfileMakerStrings;
}

export default function ProfileCanvasViewport({
  document: doc,
  selectedLayer,
  viewport,
  isPreviewMode,
  isPanMode = false,
  onExitPanMode,
  imageLoader,
  resolveSourceUrl,
  actions,
  setViewport,
  onViewportSizeChange,
  strings,
}: ProfileCanvasViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<GestureState | null>(null);
  const didInitialFitRef = useRef(false);
  const lastAutoFitZoomRef = useRef<number | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const selectedLayerRef = useRef(selectedLayer);
  selectedLayerRef.current = selectedLayer;

  const [renderVersion, setRenderVersion] = useState(0);
  const [spacePressed, setSpacePressed] = useState(false);

  const stageToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) return { x: doc.canvas.width / 2, y: doc.canvas.height / 2 };
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { x: doc.canvas.width / 2, y: doc.canvas.height / 2 };
      }
      return {
        x: ((clientX - rect.left) * doc.canvas.width) / rect.width,
        y: ((clientY - rect.top) * doc.canvas.height) / rect.height,
      };
    },
    [doc.canvas.width, doc.canvas.height],
  );

  const containerSizeRef = useRef<{ width: number; height: number }>({
    width: 800,
    height: 500,
  });

  const clampPan = useCallback(
    (panX: number, panY: number, zoom: number) => {
      const vw = containerSizeRef.current.width;
      const vh = containerSizeRef.current.height;
      const maxX = Math.max(120, (doc.canvas.width * zoom) / 2 + vw * 0.45);
      const maxY = Math.max(120, (doc.canvas.height * zoom) / 2 + vh * 0.45);
      return {
        panX: round2(clamp(panX, -maxX, maxX)),
        panY: round2(clamp(panY, -maxY, maxY)),
      };
    },
    [doc.canvas.height, doc.canvas.width],
  );

  // Track viewport size for initial auto-fit and toolbar Fit button
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      containerSizeRef.current = { width, height };
      onViewportSizeChange?.({ width, height });
      const pad = width < 640 || height < 280 ? 12 : 32;
      const fitZoom = clamp(
        Math.min(
          (width - pad) / doc.canvas.width,
          (height - pad) / doc.canvas.height,
        ),
        PROFILE_VIEWPORT_MIN_ZOOM,
        PROFILE_VIEWPORT_MAX_ZOOM,
      );
      if (!didInitialFitRef.current) {
        didInitialFitRef.current = true;
        lastAutoFitZoomRef.current = fitZoom;
        setViewport({ zoom: fitZoom, panX: 0, panY: 0 });
        return;
      }
      const curVp = viewportRef.current;
      if (
        lastAutoFitZoomRef.current !== null &&
        curVp.panX === 0 &&
        curVp.panY === 0 &&
        Math.abs(curVp.zoom - lastAutoFitZoomRef.current) < 0.01 &&
        Math.abs(fitZoom - curVp.zoom) >= 0.005
      ) {
        lastAutoFitZoomRef.current = fitZoom;
        setViewport({ zoom: fitZoom, panX: 0, panY: 0 });
      }
    };

    const rect = el.getBoundingClientRect();
    updateSize(el.clientWidth || rect.width, el.clientHeight || rect.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc.canvas.width, doc.canvas.height, onViewportSizeChange, setViewport]);

  // Preload visible image layer URLs with stable URL list so move/rotate frames don't re-run
  const visibleImageUrlsRef = useRef<string[]>([]);
  const visibleImageUrls = useMemo(() => {
    const urls = new Set<string>();
    for (const layer of doc.layers) {
      if (!layer.visible || layer.kind !== "image") continue;
      const url = resolveSourceUrl(layer.source) ?? layer.source.assetPath;
      if (url) urls.add(url);
    }
    const next = Array.from(urls);
    const prev = visibleImageUrlsRef.current;
    if (prev.length === next.length && prev.every((url, idx) => url === next[idx])) {
      return prev;
    }
    visibleImageUrlsRef.current = next;
    return next;
  }, [doc.layers, resolveSourceUrl]);

  const syncedLayerUrlsRef = useRef(new Set<string>());
  const layersRef = useRef(doc.layers);
  layersRef.current = doc.layers;

  const reconcileImageLayerAspects = useCallback(
    (url: string, loadedWidth: number, loadedHeight: number) => {
      if (loadedWidth <= 0 || loadedHeight <= 0) return;
      const naturalRatio = loadedWidth / loadedHeight;

      for (const layer of layersRef.current) {
        if (layer.kind !== "image" || !layer.preserveAspectRatio || layer.locked) {
          continue;
        }
        const layerUrl = resolveSourceUrl(layer.source) ?? layer.source.assetPath;
        if (layerUrl !== url) continue;

        const syncKey = `${layer.id}\0${url}`;
        if (syncedLayerUrlsRef.current.has(syncKey)) continue;
        syncedLayerUrlsRef.current.add(syncKey);

        const currentRatio = layer.height > 0 ? layer.width / layer.height : 1;
        if (Math.abs(currentRatio - naturalRatio) <= 0.015) continue;

        const defaultRatio = getDefaultAspectRatioForAssetKind(layer.source.assetKind);
        const looksLikePlaceholder =
          layer.height === PROFILE_BASE_UNIT_HEIGHT ||
          Math.abs(currentRatio - defaultRatio) <= 0.03 ||
          Math.abs(currentRatio - 1) <= 0.02;
        if (!looksLikePlaceholder) continue;

        const nextDims = computeBaseDimensionsForRatio(naturalRatio);
        actions.previewLayerPatch(layer.id, nextDims, true);
      }
    },
    [actions, resolveSourceUrl],
  );

  useEffect(() => {
    let active = true;
    imageLoader.setPinnedUrls(visibleImageUrls);
    for (const url of visibleImageUrls) {
      const cached = imageLoader.getCached(url);
      if (cached) {
        reconcileImageLayerAspects(url, cached.width, cached.height);
        continue;
      }
      imageLoader
        .load(url)
        .then((loaded) => {
          if (!active) return;
          reconcileImageLayerAspects(url, loaded.width, loaded.height);
          setRenderVersion((v) => v + 1);
        })
        .catch(() => {
          // Missing/failed image keeps placeholder state without crashing viewport.
        });
    }
    return () => {
      active = false;
    };
  }, [imageLoader, reconcileImageLayerAspects, visibleImageUrls]);

  // Re-render when document fonts finish loading so Canvas text metrics match loaded fonts
  useEffect(() => {
    if (typeof document === "undefined" || !("fonts" in document) || !document.fonts) return;
    let active = true;
    const handleFontsDone = () => {
      if (!active) return;
      clearTextWrapCache();
      setRenderVersion((v) => v + 1);
    };
    void document.fonts.ready.then(handleFontsDone);
    document.fonts.addEventListener?.("loadingdone", handleFontsDone);
    return () => {
      active = false;
      document.fonts.removeEventListener?.("loadingdone", handleFontsDone);
    };
  }, []);

  // Draw logical canvas with devicePixelRatio scaling, coalesced per animation frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rafId = window.requestAnimationFrame(() => {
      const dpr =
        typeof window !== "undefined" ? clamp(window.devicePixelRatio || 1, 1, 2) : 1;
      const targetW = Math.max(1, Math.round(doc.canvas.width * dpr));
      const targetH = Math.max(1, Math.round(doc.canvas.height * dpr));

      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      renderProfileDocument(
        ctx,
        doc,
        (url) => imageLoader.getCached(url),
        dpr,
        {
          applyCornerRadius: viewport.showCornerMask,
          resolveImageUrl: resolveSourceUrl,
        },
      );
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    doc,
    imageLoader,
    resolveSourceUrl,
    viewport.showCornerMask,
    renderVersion,
  ]);

  // Spacebar pan mode on desktop
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        tag === "A" ||
        target.isContentEditable
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" && !event.repeat && !isEditableTarget(event.target)) {
        event.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setSpacePressed(false);
      }
    };
    const onBlur = () => setSpacePressed(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Non-passive wheel zoom toward cursor
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const cur = viewportRef.current;
      const cursorOffsetX = event.clientX - (rect.left + rect.width / 2);
      const cursorOffsetY = event.clientY - (rect.top + rect.height / 2);

      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextZoom = clamp(
        cur.zoom * factor,
        PROFILE_VIEWPORT_MIN_ZOOM,
        PROFILE_VIEWPORT_MAX_ZOOM,
      );
      if (nextZoom === cur.zoom) return;

      const ratio = nextZoom / cur.zoom;
      const clampedPan = clampPan(
        cursorOffsetX - (cursorOffsetX - cur.panX) * ratio,
        cursorOffsetY - (cursorOffsetY - cur.panY) * ratio,
        nextZoom,
      );

      setViewport({
        zoom: round4(nextZoom),
        panX: clampedPan.panX,
        panY: clampedPan.panY,
      });
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [clampPan, setViewport]);

  const flushLayerGesture = useCallback(
    (gesture: GestureState | null) => {
      if (!gesture) return;
      if (
        (gesture.kind === "move" || gesture.kind === "pinch-layer") &&
        gesture.latestPatch
      ) {
        actions.commitLayerPatch(
          gesture.layerId,
          gesture.latestPatch,
          gesture.baseSnapshot,
        );
      }
    },
    [actions],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Allow middle click anywhere inside viewport; ignore right click
    if (event.button === 2) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const curDoc = docRef.current;
    const curSelected = selectedLayerRef.current;
    const curVp = viewportRef.current;

    if (activePointersRef.current.size === 2) {
      // Transition from any 1-finger gesture into a 2-finger pinch gesture
      const existing = gestureRef.current;
      const pointers = Array.from(activePointersRef.current.values());
      const p1 = pointers[0];
      const p2 = pointers[1];
      if (!p1 || !p2) return;

      const initDist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const initAngle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
      const initMidX = (p1.x + p2.x) / 2;
      const initMidY = (p1.y + p2.y) / 2;

      const targetLayer =
        existing?.kind === "move"
          ? curDoc.layers.find((l) => l.id === existing.layerId) ?? curSelected
          : curSelected;

      const midCanvas = stageToCanvas(initMidX, initMidY);
      const pinchHitsTarget =
        existing?.kind === "move" ||
        (targetLayer !== null &&
          hitTestLayer(
            targetLayer,
            midCanvas.x,
            midCanvas.y,
            32 / Math.max(0.05, curVp.zoom),
          ));

      if (!isPreviewMode && !isPanMode && targetLayer && !targetLayer.locked && pinchHitsTarget) {
        const baseSnapshot =
          existing?.kind === "move"
            ? existing.baseSnapshot
            : { document: curDoc, selectedLayerId: targetLayer.id };
        gestureRef.current = {
          kind: "pinch-layer",
          layerId: targetLayer.id,
          initDist,
          initAngle,
          initMidX,
          initMidY,
          initX: targetLayer.x,
          initY: targetLayer.y,
          initScaleX: Math.max(PROFILE_ELEMENT_MIN_SCALE, Math.abs(targetLayer.scaleX)),
          initScaleY: Math.max(PROFILE_ELEMENT_MIN_SCALE, Math.abs(targetLayer.scaleY)),
          signX: targetLayer.scaleX < 0 ? -1 : 1,
          signY: targetLayer.scaleY < 0 ? -1 : 1,
          initRotation: targetLayer.rotation,
          initZoom: curVp.zoom,
          baseSnapshot,
          latestPatch: existing?.kind === "move" ? existing.latestPatch : null,
        };
      } else {
        if (existing?.kind === "move") {
          flushLayerGesture(existing);
        }
        gestureRef.current = {
          kind: "pinch-viewport",
          initDist,
          initMidX,
          initMidY,
          initZoom: curVp.zoom,
          initPanX: curVp.panX,
          initPanY: curVp.panY,
        };
      }
      return;
    }

    if (activePointersRef.current.size > 2) return;

    const wantsPan = event.button === 1 || spacePressed || isPreviewMode || isPanMode;
    if (wantsPan) {
      gestureRef.current = {
        kind: "pan",
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        initPanX: curVp.panX,
        initPanY: curVp.panY,
      };
      return;
    }

    const canvasPt = stageToCanvas(event.clientX, event.clientY);
    const hit = findTopLayerAt(curDoc.layers, canvasPt.x, canvasPt.y);
    if (!hit) {
      actions.selectLayer(null);
      gestureRef.current = {
        kind: "pan",
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        initPanX: curVp.panX,
        initPanY: curVp.panY,
      };
      return;
    }

    actions.selectLayer(hit.id);
    if (hit.locked) {
      gestureRef.current = null;
      return;
    }

    gestureRef.current = {
      kind: "move",
      pointerId: event.pointerId,
      layerId: hit.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCanvasX: canvasPt.x,
      startCanvasY: canvasPt.y,
      initX: hit.x,
      initY: hit.y,
      baseSnapshot: {
        document: curDoc,
        selectedLayerId: hit.id,
      },
      latestPatch: null,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(event.pointerId)) return;
    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const gesture = gestureRef.current;
    if (!gesture) return;

    if (gesture.kind === "pan" && gesture.pointerId === event.pointerId) {
      const dx = event.clientX - gesture.startClientX;
      const dy = event.clientY - gesture.startClientY;
      if (!gesture.dragStarted) {
        if (Math.hypot(dx, dy) < 3) return;
        gesture.dragStarted = true;
      }
      setViewport(clampPan(gesture.initPanX + dx, gesture.initPanY + dy, viewport.zoom));
      return;
    }

    if (gesture.kind === "move" && gesture.pointerId === event.pointerId) {
      if (!gesture.dragStarted) {
        if (
          Math.hypot(
            event.clientX - gesture.startClientX,
            event.clientY - gesture.startClientY,
          ) < 3
        ) {
          return;
        }
        gesture.dragStarted = true;
      }
      const cur = stageToCanvas(event.clientX, event.clientY);
      const dx = cur.x - gesture.startCanvasX;
      const dy = cur.y - gesture.startCanvasY;
      const patch: Partial<ProfileLayer> = {
        ...gesture.preservedPatch,
        x: round2(gesture.initX + dx),
        y: round2(gesture.initY + dy),
      };
      gesture.latestPatch = patch;
      actions.previewLayerPatch(gesture.layerId, patch);
      return;
    }

    if (
      (gesture.kind === "pinch-layer" || gesture.kind === "pinch-viewport") &&
      activePointersRef.current.size >= 2
    ) {
      const pointers = Array.from(activePointersRef.current.values());
      const p1 = pointers[0];
      const p2 = pointers[1];
      if (!p1 || !p2) return;

      const curDist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const curMidX = (p1.x + p2.x) / 2;
      const curMidY = (p1.y + p2.y) / 2;

      if (gesture.kind === "pinch-viewport") {
        const nextZoom = clamp(
          gesture.initZoom * (curDist / gesture.initDist),
          PROFILE_VIEWPORT_MIN_ZOOM,
          PROFILE_VIEWPORT_MAX_ZOOM,
        );
        const clampedPan = clampPan(
          gesture.initPanX + (curMidX - gesture.initMidX),
          gesture.initPanY + (curMidY - gesture.initMidY),
          nextZoom,
        );
        setViewport({
          zoom: round4(nextZoom),
          panX: clampedPan.panX,
          panY: clampedPan.panY,
        });
        return;
      }

      const ratio = curDist / gesture.initDist;
      const curAngle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
      const deltaAngle = shortestAngleDiff(gesture.initAngle, curAngle);

      const minR = Math.max(
        PROFILE_ELEMENT_MIN_SCALE / gesture.initScaleX,
        PROFILE_ELEMENT_MIN_SCALE / gesture.initScaleY,
      );
      const maxR = Math.min(
        PROFILE_ELEMENT_MAX_SCALE / gesture.initScaleX,
        PROFILE_ELEMENT_MAX_SCALE / gesture.initScaleY,
      );
      const clampedRatio = clamp(ratio, minR, maxR);
      const nextScaleX = gesture.initScaleX * clampedRatio;
      const nextScaleY = gesture.initScaleY * clampedRatio;

      let nextRotation = normalizeDegrees(gesture.initRotation + deltaAngle);
      if (viewportRef.current.snapAngles) {
        const nearest =
          Math.round(nextRotation / PROFILE_ROTATION_SNAP_DEGREES) *
          PROFILE_ROTATION_SNAP_DEGREES;
        if (Math.abs(nextRotation - nearest) <= PROFILE_ROTATION_SNAP_THRESHOLD) {
          nextRotation = normalizeDegrees(nearest);
        }
      }

      const panCanvasDx = (curMidX - gesture.initMidX) / Math.max(0.05, gesture.initZoom);
      const panCanvasDy = (curMidY - gesture.initMidY) / Math.max(0.05, gesture.initZoom);

      const patch: Partial<ProfileLayer> = {
        x: round2(gesture.initX + panCanvasDx),
        y: round2(gesture.initY + panCanvasDy),
        scaleX: round4(nextScaleX * gesture.signX),
        scaleY: round4(nextScaleY * gesture.signY),
        rotation: round2(nextRotation),
      };
      gesture.latestPatch = patch;
      actions.previewLayerPatch(gesture.layerId, patch);
    }
  };

  const handlePointerUpOrCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(event.pointerId);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore capture release errors on detached elements.
    }

    const gesture = gestureRef.current;
    if (!gesture) return;

    if (gesture.kind === "pinch-layer" && activePointersRef.current.size < 2) {
      if (activePointersRef.current.size === 1) {
        const remainingEntry = activePointersRef.current.entries().next().value;
        const currentLayer = docRef.current.layers.find((l) => l.id === gesture.layerId);
        if (remainingEntry && currentLayer) {
          const [remainingId, remainingPt] = remainingEntry;
          const remainingCanvas = stageToCanvas(remainingPt.x, remainingPt.y);
          gestureRef.current = {
            kind: "move",
            pointerId: remainingId,
            layerId: gesture.layerId,
            startClientX: remainingPt.x,
            startClientY: remainingPt.y,
            startCanvasX: remainingCanvas.x,
            startCanvasY: remainingCanvas.y,
            initX: currentLayer.x,
            initY: currentLayer.y,
            baseSnapshot: gesture.baseSnapshot,
            preservedPatch: gesture.latestPatch ?? undefined,
            latestPatch: gesture.latestPatch,
            dragStarted: true,
          };
          return;
        }
      }
      flushLayerGesture(gesture);
      gestureRef.current = null;
      return;
    }

    if (gesture.kind === "pinch-viewport" && activePointersRef.current.size < 2) {
      if (activePointersRef.current.size === 1) {
        const remainingEntry = activePointersRef.current.entries().next().value;
        if (remainingEntry) {
          const [remainingId, remainingPt] = remainingEntry;
          const curVp = viewportRef.current;
          gestureRef.current = {
            kind: "pan",
            pointerId: remainingId,
            startClientX: remainingPt.x,
            startClientY: remainingPt.y,
            initPanX: curVp.panX,
            initPanY: curVp.panY,
          };
          return;
        }
      }
      gestureRef.current = null;
      return;
    }

    if (
      (gesture.kind === "move" || gesture.kind === "pan") &&
      gesture.pointerId === event.pointerId
    ) {
      flushLayerGesture(gesture);
      gestureRef.current = null;
    }
  };

  const snapshotSource = useMemo(
    () => ({ document: doc, selectedLayerId: selectedLayer?.id ?? null }),
    [doc, selectedLayer?.id],
  );

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={strings.canvasAriaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      className={`transparency-grid relative flex h-full min-h-0 w-full flex-1 items-center justify-center overflow-clip border border-divider select-none touch-none ${
        spacePressed || isPreviewMode || isPanMode ? "cursor-grab" : "cursor-default"
      }`}
    >
      {isPreviewMode && (
        <div className="pointer-events-none absolute top-2 left-2 z-10 rounded-[2px] border border-divider bg-paper px-2 py-0.5 text-xs font-medium text-ink shadow-sm">
          {strings.previewModeBadge}
        </div>
      )}

      {isPanMode && !isPreviewMode && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onExitPanMode}
          className="pointer-events-auto absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-[2px] border border-primary bg-paper px-2 py-1 text-xs font-medium text-primary shadow-sm"
        >
          <span>{strings.panCanvas}</span>
          <span aria-hidden="true">×</span>
        </button>
      )}

      {viewport.showCornerMask && !isPreviewMode && (
        <div className="pointer-events-none absolute top-2 right-2 z-10 hidden rounded-[2px] border border-divider bg-paper px-2 py-0.5 text-xs text-muted sm:block">
          {strings.cornerMaskIndicator}
        </div>
      )}

      <div
        ref={stageRef}
        className="relative shrink-0 shadow-md"
        style={{
          width: doc.canvas.width,
          height: doc.canvas.height,
          transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
          transformOrigin: "center center",
        }}
      >
        <canvas
          ref={canvasRef}
          className="block"
          style={{
            width: doc.canvas.width,
            height: doc.canvas.height,
          }}
        />

        {viewport.showCornerMask && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 border border-dashed border-control"
            style={{
              borderRadius: `${doc.canvas.cornerRadius}px`,
            }}
          />
        )}

        {!isPreviewMode && !isPanMode && selectedLayer && selectedLayer.visible && (
          <SelectionGizmoOverlay
            layer={selectedLayer}
            zoom={viewport.zoom}
            snapAngles={viewport.snapAngles}
            snapshotSource={snapshotSource}
            stageToCanvas={stageToCanvas}
            onPreviewPatch={actions.previewLayerPatch}
            onCommitPatch={actions.commitLayerPatch}
            strings={strings}
          />
        )}
      </div>
    </div>
  );
}
