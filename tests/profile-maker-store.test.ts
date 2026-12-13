import { describe, expect, test } from "bun:test";
import {
  PROFILE_CANVAS_HEIGHT,
  PROFILE_CANVAS_WIDTH,
  PROFILE_DEFAULT_BACKGROUND_COLOR,
  PROFILE_MAX_HISTORY,
  PROFILE_MAX_ITEMS,
  PROFILE_VIEWPORT_MAX_ZOOM,
  PROFILE_VIEWPORT_MIN_ZOOM,
} from "../src/lib/profile-maker/constants";
import { createEmptyProfileDocument } from "../src/lib/profile-maker/document";
import {
  createInitialProfileEditorState,
  profileEditorReducer,
} from "../src/lib/profile-maker/store";
import type {
  ProfileAssetItem,
  ProfileEditorSnapshot,
  ProfileEditorState,
} from "../src/types/profile-maker";

function makeAsset(overrides: Partial<ProfileAssetItem> = {}): ProfileAssetItem {
  return {
    key: "stamp:1001",
    assetKind: "stamp",
    assetId: 1001,
    name: "Kasumi Stamp",
    assetPath: "stamp/01001.png",
    imageUrl: "https://example.invalid/stamp/01001.png",
    thumbnailUrl: "https://example.invalid/stamp/01001.png",
    defaultAspectRatio: 1.25,
    preserveAspectRatio: true,
    searchText: "kasumi stamp",
    ...overrides,
  };
}

function makeBgAsset(key = "bg:1", name = "Starry Sky"): ProfileAssetItem {
  return makeAsset({
    key,
    assetKind: "background",
    assetId: key,
    name,
    assetPath: `bg/${key}.png`,
    defaultAspectRatio: 16 / 9,
  });
}

function snap(state: ProfileEditorState): ProfileEditorSnapshot {
  return {
    document: state.document,
    selectedLayerId: state.selectedLayerId,
  };
}

describe("profile-maker store", () => {
  test("createInitialProfileEditorState initializes defaults and accepts custom doc", () => {
    const initial = createInitialProfileEditorState();
    expect(initial.document.layers).toHaveLength(0);
    expect(initial.document.canvas.width).toBe(PROFILE_CANVAS_WIDTH);
    expect(initial.document.canvas.height).toBe(PROFILE_CANVAS_HEIGHT);
    expect(initial.document.canvas.backgroundColor).toBe(PROFILE_DEFAULT_BACKGROUND_COLOR);
    expect(initial.selectedLayerId).toBeNull();
    expect(initial.undoStack).toHaveLength(0);
    expect(initial.redoStack).toHaveLength(0);
    expect(initial.dirty).toBe(false);
    expect(initial.isPreviewMode).toBe(false);
    expect(initial.viewport).toEqual({
      zoom: 1,
      panX: 0,
      panY: 0,
      showCornerMask: true,
      snapAngles: true,
    });

    const customDoc = createEmptyProfileDocument("Custom Card", "jp");
    const customState = createInitialProfileEditorState(customDoc);
    expect(customState.document).toBe(customDoc);
    expect(customState.document.meta.title).toBe("Custom Card");
    expect(customState.document.meta.server).toBe("jp");
  });

  test("adds image, text, shape layers and duplicates/removes layers immutably", () => {
    const s0 = createInitialProfileEditorState();
    const s1 = profileEditorReducer(s0, { type: "addImageLayer", asset: makeAsset() });
    expect(s0.document.layers).toHaveLength(0);
    expect(s1.document.layers).toHaveLength(1);
    expect(s1.document.layers[0]?.kind).toBe("image");
    expect(s1.selectedLayerId).toBe(s1.document.layers[0]!.id);
    expect(s1.undoStack).toHaveLength(1);
    expect(s1.dirty).toBe(true);

    const s2 = profileEditorReducer(s1, {
      type: "addTextLayer",
      preset: { text: "Hello Bandori", fontSize: 48 },
    });
    expect(s2.document.layers).toHaveLength(2);
    const textLayer = s2.document.layers[1];
    expect(textLayer?.kind).toBe("text");
    if (textLayer?.kind === "text") {
      expect(textLayer.text).toBe("Hello Bandori");
      expect(textLayer.fontSize).toBe(48);
    }

    const s3 = profileEditorReducer(s2, { type: "addShapeLayer", shape: "star" });
    expect(s3.document.layers).toHaveLength(3);
    const shapeLayer = s3.document.layers[2];
    expect(shapeLayer?.kind).toBe("shape");
    if (shapeLayer?.kind === "shape") {
      expect(shapeLayer.shape).toBe("star");
    }

    const imgId = s3.document.layers[0]!.id;
    const s4 = profileEditorReducer(s3, { type: "duplicateLayer", id: imgId });
    expect(s4.document.layers).toHaveLength(4);
    expect(s4.document.layers[1]!.id).not.toBe(imgId);
    expect(s4.document.layers[1]!.x).toBe(s3.document.layers[0]!.x + 20);
    expect(s4.selectedLayerId).toBe(s4.document.layers[1]!.id);

    const dupId = s4.document.layers[1]!.id;
    const s5 = profileEditorReducer(s4, { type: "removeLayer", id: dupId });
    expect(s5.document.layers).toHaveLength(3);
    expect(s5.selectedLayerId).toBeNull();
  });

  test("enforces 200-layer cap across addImageLayer, addTextLayer, addShapeLayer, duplicateLayer", () => {
    let state = createInitialProfileEditorState();
    for (let i = 0; i < PROFILE_MAX_ITEMS; i++) {
      state = profileEditorReducer(state, { type: "addShapeLayer", shape: "circle" });
    }
    expect(state.document.layers).toHaveLength(PROFILE_MAX_ITEMS);

    const firstId = state.document.layers[0]!.id;
    expect(
      profileEditorReducer(state, { type: "addImageLayer", asset: makeAsset() }),
    ).toBe(state);
    expect(profileEditorReducer(state, { type: "addTextLayer" })).toBe(state);
    expect(
      profileEditorReducer(state, { type: "addShapeLayer", shape: "heart" }),
    ).toBe(state);
    expect(
      profileEditorReducer(state, { type: "duplicateLayer", id: firstId }),
    ).toBe(state);
  });

  test("previewLayerPatch + commitLayerPatch coalesces drag/slider into 1 undo step", () => {
    const s0 = profileEditorReducer(createInitialProfileEditorState(), {
      type: "addShapeLayer",
      shape: "square",
    });
    const layerId = s0.document.layers[0]!.id;
    const initialX = s0.document.layers[0]!.x;
    const base = snap(s0);
    const undoBefore = s0.undoStack.length;

    const sPreview1 = profileEditorReducer(s0, {
      type: "previewLayerPatch",
      id: layerId,
      patch: { x: initialX + 25, y: 200 },
    });
    expect(sPreview1.document.layers[0]!.x).toBe(initialX + 25);
    expect(sPreview1.undoStack).toHaveLength(undoBefore);

    const sPreview2 = profileEditorReducer(sPreview1, {
      type: "previewLayerPatch",
      id: layerId,
      patch: { x: initialX + 60, y: 240 },
    });
    expect(sPreview2.document.layers[0]!.x).toBe(initialX + 60);
    expect(sPreview2.undoStack).toHaveLength(undoBefore);

    const sCommitted = profileEditorReducer(sPreview2, {
      type: "commitLayerPatch",
      id: layerId,
      patch: { x: initialX + 60, y: 240 },
      baseSnapshot: base,
    });
    expect(sCommitted.undoStack).toHaveLength(undoBefore + 1);
    expect(sCommitted.redoStack).toHaveLength(0);
    expect(sCommitted.dirty).toBe(true);

    const sUndone = profileEditorReducer(sCommitted, { type: "undo" });
    expect(sUndone.document.layers[0]!.x).toBe(initialX);
    expect(sUndone.document.layers[0]!.y).toBe(s0.document.layers[0]!.y);

    // previewLayerPatch with markDirty = true marks dirty without pushing undo
    const clean = profileEditorReducer(sCommitted, { type: "markSaved" });
    expect(clean.dirty).toBe(false);
    const reconciled = profileEditorReducer(clean, {
      type: "previewLayerPatch",
      id: layerId,
      patch: { width: 320, height: 180 },
      markDirty: true,
    });
    expect(reconciled.dirty).toBe(true);
    expect(reconciled.undoStack).toHaveLength(clean.undoStack.length);

    // Committing back to exact baseSnapshot values should not push an empty undo entry.
    const sPreviewBack = profileEditorReducer(s0, {
      type: "previewLayerPatch",
      id: layerId,
      patch: { x: initialX + 10 },
    });
    const sCommitNoop = profileEditorReducer(sPreviewBack, {
      type: "commitLayerPatch",
      id: layerId,
      patch: { x: initialX },
      baseSnapshot: base,
    });
    expect(sCommitNoop.undoStack).toHaveLength(undoBefore);
    expect(sCommitNoop.document.layers[0]!.x).toBe(initialX);
  });

  test("commitLayerPatch without baseSnapshot pushes previousSnapshot when changed", () => {
    const s0 = profileEditorReducer(createInitialProfileEditorState(), {
      type: "addTextLayer",
    });
    const id = s0.document.layers[0]!.id;
    const s1 = profileEditorReducer(s0, {
      type: "commitLayerPatch",
      id,
      patch: { text: "Updated", opacity: 1.5 },
    });
    expect(s1.undoStack).toHaveLength(2);
    const layer = s1.document.layers[0];
    expect(layer?.kind).toBe("text");
    if (layer?.kind === "text") {
      expect(layer.text).toBe("Updated");
      expect(layer.opacity).toBe(1);
    }

    // Repeating identical commit is a no-op
    expect(
      profileEditorReducer(s1, {
        type: "commitLayerPatch",
        id,
        patch: { text: "Updated" },
      }),
    ).toBe(s1);
  });

  test("caps undoStack at 50 entries by dropping oldest entries", () => {
    let state = profileEditorReducer(createInitialProfileEditorState(), {
      type: "addShapeLayer",
      shape: "star",
    });
    const id = state.document.layers[0]!.id;

    for (let i = 1; i <= 60; i++) {
      state = profileEditorReducer(state, {
        type: "commitLayerPatch",
        id,
        patch: { x: i },
      });
    }

    expect(state.undoStack).toHaveLength(PROFILE_MAX_HISTORY);
    // The 60th commit has x=60; the oldest remaining snapshot in undoStack should have x=10
    expect(state.document.layers[0]!.x).toBe(60);
    expect(state.undoStack[0]!.document.layers[0]!.x).toBe(10);
  });

  test("undo and redo restore snapshots and clear redoStack on new edits", () => {
    const s0 = createInitialProfileEditorState();
    expect(profileEditorReducer(s0, { type: "undo" })).toBe(s0);
    expect(profileEditorReducer(s0, { type: "redo" })).toBe(s0);

    const s1 = profileEditorReducer(s0, { type: "addShapeLayer", shape: "circle" });
    const s2 = profileEditorReducer(s1, { type: "addShapeLayer", shape: "heart" });
    expect(s2.document.layers).toHaveLength(2);

    const sUndo = profileEditorReducer(s2, { type: "undo" });
    expect(sUndo.document.layers).toHaveLength(1);
    expect(sUndo.redoStack).toHaveLength(1);

    const sRedo = profileEditorReducer(sUndo, { type: "redo" });
    expect(sRedo.document.layers).toHaveLength(2);
    expect(sRedo.redoStack).toHaveLength(0);

    // New mutation after undo clears redoStack
    const sUndoAgain = profileEditorReducer(sRedo, { type: "undo" });
    expect(sUndoAgain.redoStack).toHaveLength(1);
    const sBranch = profileEditorReducer(sUndoAgain, { type: "addTextLayer" });
    expect(sBranch.redoStack).toHaveLength(0);
  });

  test("reorderLayers and moveLayerStep update z-order and push undo", () => {
    let state = createInitialProfileEditorState();
    state = profileEditorReducer(state, { type: "addShapeLayer", shape: "circle" });
    state = profileEditorReducer(state, { type: "addShapeLayer", shape: "square" });
    state = profileEditorReducer(state, { type: "addShapeLayer", shape: "star" });

    const [a, b, c] = state.document.layers.map((l) => l.id);
    expect([a, b, c]).toHaveLength(3);

    // Move bottom layer (index 0) to top (index 2)
    const reordered = profileEditorReducer(state, {
      type: "reorderLayers",
      fromIndex: 0,
      toIndex: 2,
    });
    expect(reordered.document.layers.map((l) => l.id)).toEqual([b!, c!, a!]);
    expect(reordered.undoStack.length).toBe(state.undoStack.length + 1);

    // Invalid reorder is a no-op
    expect(
      profileEditorReducer(reordered, { type: "reorderLayers", fromIndex: -1, toIndex: 1 }),
    ).toBe(reordered);

    // moveLayerStep: move a (at index 2) backward -> [b, a, c]
    const backward = profileEditorReducer(reordered, {
      type: "moveLayerStep",
      id: a!,
      direction: "backward",
    });
    expect(backward.document.layers.map((l) => l.id)).toEqual([b!, a!, c!]);

    // moveLayerStep: move a to back -> [a, b, c]
    const toBack = profileEditorReducer(backward, {
      type: "moveLayerStep",
      id: a!,
      direction: "back",
    });
    expect(toBack.document.layers.map((l) => l.id)).toEqual([a!, b!, c!]);

    // moveLayerStep: move a forward -> [b, a, c]
    const forward = profileEditorReducer(toBack, {
      type: "moveLayerStep",
      id: a!,
      direction: "forward",
    });
    expect(forward.document.layers.map((l) => l.id)).toEqual([b!, a!, c!]);

    // moveLayerStep: move b to front -> [a, c, b]
    const toFront = profileEditorReducer(forward, {
      type: "moveLayerStep",
      id: b!,
      direction: "front",
    });
    expect(toFront.document.layers.map((l) => l.id)).toEqual([a!, c!, b!]);

    // Moving front-most layer forward/front is a no-op
    expect(
      profileEditorReducer(toFront, { type: "moveLayerStep", id: b!, direction: "front" }),
    ).toBe(toFront);
  });

  test("visibility and lock toggles, showAllLayers, unlockAllLayers, and locked guard", () => {
    let state = createInitialProfileEditorState();
    state = profileEditorReducer(state, { type: "addShapeLayer", shape: "circle" });
    state = profileEditorReducer(state, { type: "addShapeLayer", shape: "heart" });
    const [id1, id2] = state.document.layers.map((l) => l.id);

    // No-op when all visible / unlocked
    expect(profileEditorReducer(state, { type: "showAllLayers" })).toBe(state);
    expect(profileEditorReducer(state, { type: "unlockAllLayers" })).toBe(state);

    state = profileEditorReducer(state, { type: "toggleLayerVisibility", id: id1! });
    expect(state.document.layers[0]!.visible).toBe(false);
    state = profileEditorReducer(state, { type: "showAllLayers" });
    expect(state.document.layers[0]!.visible).toBe(true);

    // Lock id1
    state = profileEditorReducer(state, { type: "toggleLayerLock", id: id1! });
    expect(state.document.layers[0]!.locked).toBe(true);

    // Locked layer remains selectable
    const selectedLocked = profileEditorReducer(state, { type: "selectLayer", id: id1! });
    expect(selectedLocked.selectedLayerId).toBe(id1!);

    // Locked layer ignores previewLayerPatch and commitLayerPatch transform edits
    expect(
      profileEditorReducer(selectedLocked, {
        type: "previewLayerPatch",
        id: id1!,
        patch: { x: 999 },
      }),
    ).toBe(selectedLocked);
    expect(
      profileEditorReducer(selectedLocked, {
        type: "commitLayerPatch",
        id: id1!,
        patch: { x: 999 },
      }),
    ).toBe(selectedLocked);

    // Lock id2 too, then unlockAllLayers
    const bothLocked = profileEditorReducer(selectedLocked, {
      type: "toggleLayerLock",
      id: id2!,
    });
    expect(bothLocked.document.layers[1]!.locked).toBe(true);

    const unlockedAll = profileEditorReducer(bothLocked, { type: "unlockAllLayers" });
    expect(unlockedAll.document.layers[0]!.locked).toBe(false);
    expect(unlockedAll.document.layers[1]!.locked).toBe(false);

    // toggleLayerLock unlocks a locked layer
    const singleUnlocked = profileEditorReducer(selectedLocked, {
      type: "toggleLayerLock",
      id: id1!,
    });
    expect(singleUnlocked.document.layers[0]!.locked).toBe(false);
  });

  test("replaceDocument, resetCanvas, updateCanvasConfig, ensureBackgroundBottom, and viewport/saved", () => {
    let state = createInitialProfileEditorState();
    state = profileEditorReducer(state, { type: "addTextLayer" });
    state = profileEditorReducer(state, { type: "addImageLayer", asset: makeBgAsset("bg-1") });
    state = profileEditorReducer(state, { type: "addShapeLayer", shape: "star" });
    state = profileEditorReducer(state, { type: "addImageLayer", asset: makeBgAsset("bg-2") });

    // Background layers (bg-1, bg-2) should move to bottom preserving their relative order
    const bgFixed = profileEditorReducer(state, { type: "ensureBackgroundBottom" });
    expect(bgFixed.document.layers.map((l) => l.name)).toEqual([
      "Starry Sky",
      "Starry Sky",
      state.document.layers[0]!.name,
      state.document.layers[2]!.name,
    ]);
    expect(bgFixed.undoStack.length).toBe(state.undoStack.length + 1);
    // Second call is a no-op
    expect(profileEditorReducer(bgFixed, { type: "ensureBackgroundBottom" })).toBe(bgFixed);

    // previewCanvasConfig + updateCanvasConfig coalesces color drag into 1 undo step
    const canvasBase = snap(bgFixed);
    const canvasPreview1 = profileEditorReducer(bgFixed, {
      type: "previewCanvasConfig",
      patch: { backgroundColor: "#aaaaaa" },
    });
    const canvasPreview2 = profileEditorReducer(canvasPreview1, {
      type: "previewCanvasConfig",
      patch: { backgroundColor: "#bbbbbb" },
    });
    expect(canvasPreview2.document.canvas.backgroundColor).toBe("#bbbbbb");
    expect(canvasPreview2.undoStack.length).toBe(bgFixed.undoStack.length);

    // Reverting back to base color pushes no empty undo entry
    const canvasRevert = profileEditorReducer(canvasPreview2, {
      type: "updateCanvasConfig",
      patch: { backgroundColor: bgFixed.document.canvas.backgroundColor },
      baseSnapshot: canvasBase,
    });
    expect(canvasRevert.document.canvas.backgroundColor).toBe(bgFixed.document.canvas.backgroundColor);
    expect(canvasRevert.undoStack.length).toBe(bgFixed.undoStack.length);

    // updateCanvasConfig updates backgroundColor and title and pushes undo
    const canvasUpdated = profileEditorReducer(bgFixed, {
      type: "updateCanvasConfig",
      patch: { backgroundColor: "#112233", cornerRadius: 12, title: "My Card" },
      baseSnapshot: canvasBase,
    });
    expect(canvasUpdated.document.canvas.backgroundColor).toBe("#112233");
    expect(canvasUpdated.document.canvas.cornerRadius).toBe(12);
    expect(canvasUpdated.document.meta.title).toBe("My Card");
    expect(canvasUpdated.undoStack.length).toBe(bgFixed.undoStack.length + 1);

    // markSaved clears dirty flag
    const saved = profileEditorReducer(canvasUpdated, { type: "markSaved" });
    expect(saved.dirty).toBe(false);
    expect(profileEditorReducer(saved, { type: "markSaved" })).toBe(saved);

    // resetCanvas clears layers and resets canvas config while remaining undoable
    const reset = profileEditorReducer(saved, { type: "resetCanvas" });
    expect(reset.document.layers).toHaveLength(0);
    expect(reset.document.canvas.backgroundColor).toBe(PROFILE_DEFAULT_BACKGROUND_COLOR);
    expect(reset.selectedLayerId).toBeNull();
    expect(reset.dirty).toBe(true);
    expect(reset.undoStack.length).toBe(saved.undoStack.length + 1);

    const undoneReset = profileEditorReducer(reset, { type: "undo" });
    expect(undoneReset.document.layers).toHaveLength(4);
    expect(undoneReset.document.canvas.backgroundColor).toBe("#112233");

    // replaceDocument with resetHistory = false pushes undo; with resetHistory = true clears stacks
    const docA = createEmptyProfileDocument("Imported A");
    const replacedUndoable = profileEditorReducer(undoneReset, {
      type: "replaceDocument",
      doc: docA,
    });
    expect(replacedUndoable.document).toBe(docA);
    expect(replacedUndoable.dirty).toBe(true);
    expect(replacedUndoable.undoStack.length).toBe(undoneReset.undoStack.length + 1);

    const docB = createEmptyProfileDocument("Imported B");
    const replacedFresh = profileEditorReducer(replacedUndoable, {
      type: "replaceDocument",
      doc: docB,
      resetHistory: true,
    });
    expect(replacedFresh.document).toBe(docB);
    expect(replacedFresh.undoStack).toHaveLength(0);
    expect(replacedFresh.redoStack).toHaveLength(0);
    expect(replacedFresh.dirty).toBe(false);

    // setViewport clamps zoom and supports updater functions
    const zoomed = profileEditorReducer(replacedFresh, {
      type: "setViewport",
      patch: { zoom: 99, showCornerMask: false },
    });
    expect(zoomed.viewport.zoom).toBe(PROFILE_VIEWPORT_MAX_ZOOM);
    expect(zoomed.viewport.showCornerMask).toBe(false);

    const zoomedMin = profileEditorReducer(zoomed, {
      type: "setViewport",
      patch: (prev) => ({ zoom: prev.zoom - 100, panX: 42 }),
    });
    expect(zoomedMin.viewport.zoom).toBe(PROFILE_VIEWPORT_MIN_ZOOM);
    expect(zoomedMin.viewport.panX).toBe(42);

    // setPreviewMode toggles preview without affecting dirty/undo
    const preview = profileEditorReducer(zoomedMin, {
      type: "setPreviewMode",
      isPreviewMode: true,
    });
    expect(preview.isPreviewMode).toBe(true);
    expect(preview.dirty).toBe(false);
  });
});
