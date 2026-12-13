import { afterEach, describe, expect, test } from "bun:test";
import {
  PROFILE_CANVAS_HEIGHT,
  PROFILE_CANVAS_WIDTH,
  PROFILE_KIND_TO_SHAPE_CODE,
  PROFILE_MAX_ITEMS,
  PROFILE_SHAPE_CODE_TO_KIND,
  PROFILE_STORAGE_KEY,
  getDefaultAspectRatioForMasterType,
} from "../src/lib/profile-maker/constants";
import {
  clampLayerToCanvasVisible,
  computeBaseDimensionsForRatio,
  computeCenterLayerPatch,
  computeFitCanvasCoverPatch,
  createDefaultShapeLayer,
  createDefaultTextLayer,
  createEmptyProfileDocument,
  createImageLayerFromAsset,
  ensureBackgroundFirst,
  normalizeProfileDocument,
  parseProfileDocumentJson,
  serializeProfileDocument,
  unityToWebPosition,
  unityToWebRotation,
  webToUnityPosition,
  webToUnityRotation,
} from "../src/lib/profile-maker/document";
import {
  cssColorToUnity,
  exportUnitySaveData,
  importUnitySaveData,
  unityColorToCss,
} from "../src/lib/profile-maker/game-compat";
import {
  clearDraftProfileDocument,
  loadDraftProfileDocument,
  saveDraftProfileDocument,
} from "../src/lib/profile-maker/storage";
import {
  PROFILE_SCHEMA_VERSION,
  type ProfileAssetCatalog,
  type ProfileAssetItem,
  type ProfileServerCatalog,
  type ProfileShapeKind,
  type UnityProfileCardSaveData,
} from "../src/types/profile-maker";

function makeSampleAsset(overrides: Partial<ProfileAssetItem> = {}): ProfileAssetItem {
  return {
    key: "stamp-1",
    assetKind: "stamp",
    assetId: 101,
    name: "Happy Stamp",
    assetPath: "/assets/stamps/101.png",
    imageUrl: "https://example.invalid/stamps/101.png",
    thumbnailUrl: "https://example.invalid/stamps/101-thumb.png",
    defaultAspectRatio: 1.25,
    preserveAspectRatio: true,
    searchText: "happy stamp 101",
    ...overrides,
  };
}

function makeEmptyCatalog(): ProfileAssetCatalog {
  return {
    categories: {
      backgrounds: [],
      "member-characters": [],
      "member-cards": [],
      "support-cards": [],
      "character-sprites": [],
      stamps: [],
      degrees: [],
      "band-logos": [],
    },
  };
}

describe("profile-maker coordinate & rotation conversions", () => {
  test("converts origin and arbitrary coordinates between Unity and Web Canvas", () => {
    expect(unityToWebPosition(0, 0)).toEqual({ x: 612, y: 344 });
    expect(webToUnityPosition(612, 344)).toEqual({ x: 0, y: 0 });

    const points = [
      { unityX: -612, unityY: 344, webX: 0, webY: 0 },
      { unityX: 612, unityY: -344, webX: 1224, webY: 688 },
      { unityX: 125.5, unityY: -48.25, webX: 737.5, webY: 392.25 },
    ];
    for (const p of points) {
      expect(unityToWebPosition(p.unityX, p.unityY)).toEqual({ x: p.webX, y: p.webY });
      expect(webToUnityPosition(p.webX, p.webY)).toEqual({ x: p.unityX, y: p.unityY });
    }

    expect(unityToWebPosition(100, 50, 800, 600)).toEqual({ x: 500, y: 250 });
    expect(webToUnityPosition(500, 250, 800, 600)).toEqual({ x: 100, y: 50 });
  });

  test("converts rotations and normalizes -0 to +0", () => {
    const webZero = unityToWebRotation(0);
    const unityZero = webToUnityRotation(0);
    expect(Object.is(webZero, 0)).toBe(true);
    expect(Object.is(unityZero, 0)).toBe(true);

    expect(unityToWebRotation(45)).toBe(-45);
    expect(webToUnityRotation(-45)).toBe(45);
    expect(unityToWebRotation(-90)).toBe(90);
    expect(webToUnityRotation(90)).toBe(-90);
  });
});

describe("profile-maker document factories & layer helpers", () => {
  test("createEmptyProfileDocument initializes schema v1 and optional server", () => {
    const docDefault = createEmptyProfileDocument();
    expect(docDefault.schemaVersion).toBe(PROFILE_SCHEMA_VERSION);
    expect(docDefault.canvas).toEqual({
      width: PROFILE_CANVAS_WIDTH,
      height: PROFILE_CANVAS_HEIGHT,
      cornerRadius: 20,
      backgroundColor: "#ffffff",
    });
    expect(docDefault.layers).toEqual([]);
    expect(docDefault.meta.title).toBe("Untitled Profile");
    expect("server" in docDefault.meta).toBe(false);

    const docWithServer = createEmptyProfileDocument("My Card", "jp");
    expect(docWithServer.meta.title).toBe("My Card");
    expect(docWithServer.meta.server).toBe("jp");
  });

  test("createImageLayerFromAsset computes base dimensions and preserves variant", () => {
    const asset = makeSampleAsset({
      assetKind: "band-logo",
      assetId: 1,
      defaultAspectRatio: 2.2,
      variant: "white",
    });
    const layer = createImageLayerFromAsset(asset);
    expect(layer.kind).toBe("image");
    expect(layer.height).toBe(300);
    expect(layer.width).toBe(660);
    expect(layer.x).toBe(PROFILE_CANVAS_WIDTH / 2);
    expect(layer.y).toBe(PROFILE_CANVAS_HEIGHT / 2);
    const layerWithNatural = createImageLayerFromAsset(
      makeSampleAsset({ assetKind: "degree", assetId: 9, defaultAspectRatio: 3.5 }),
      { width: 200, height: 500 },
    );
    expect(layerWithNatural.width).toBe(120);
    expect(layerWithNatural.height).toBe(300);

    const wideDims = computeBaseDimensionsForRatio(5);
    expect(wideDims.width).toBe(680);
    expect(wideDims.height).toBe(136);
  });

  test("createDefaultTextLayer and createDefaultShapeLayer produce valid layers", () => {
    const text = createDefaultTextLayer({ text: "Hello Bandori", align: "left", fontPreset: 2 });
    expect(text.kind).toBe("text");
    expect(text.text).toBe("Hello Bandori");
    expect(text.align).toBe("left");
    expect(text.fontPreset).toBe(2);

    const shapes: ProfileShapeKind[] = ["circle", "square", "star", "heart", "speechBubble"];
    for (const kind of shapes) {
      const shape = createDefaultShapeLayer(kind);
      expect(shape.kind).toBe("shape");
      expect(shape.shape).toBe(kind);
    }
  });

  test("ensureBackgroundFirst places background and member-card-background first preserving relative order", () => {
    const text = createDefaultTextLayer({ id: "t1" });
    const bg1 = createImageLayerFromAsset(
      makeSampleAsset({ key: "bg1", assetKind: "background", assetId: 1 }),
    );
    bg1.id = "bg1";
    const shape = createDefaultShapeLayer("star");
    shape.id = "s1";
    const bg2 = createImageLayerFromAsset(
      makeSampleAsset({ key: "bg2", assetKind: "member-card-background", assetId: 2 }),
    );
    bg2.id = "bg2";
    const charLayer = createImageLayerFromAsset(
      makeSampleAsset({ key: "ch1", assetKind: "member-card-character", assetId: 3 }),
    );
    charLayer.id = "ch1";

    const reordered = ensureBackgroundFirst([text, bg1, shape, bg2, charLayer]);
    expect(reordered.map((l) => l.id)).toEqual(["bg1", "bg2", "t1", "s1", "ch1"]);
  });

  test("clampLayerToCanvasVisible keeps >= 20% visible ratio on all edges", () => {
    const shape = createDefaultShapeLayer("square");
    shape.width = 200;
    shape.height = 100;
    shape.scaleX = 1;
    shape.scaleY = 1;

    const farLeft = clampLayerToCanvasVisible({ ...shape, x: -500, y: 344 });
    // Right edge of 200px wide box at x=-60 is +40 (20% of 200)
    expect(farLeft.x).toBe(-60);
    expect(farLeft.y).toBe(344);

    const farRight = clampLayerToCanvasVisible({ ...shape, x: 5000, y: 344 });
    expect(farRight.x).toBe(1224 + 60);

    const farTop = clampLayerToCanvasVisible({ ...shape, x: 612, y: -500 });
    expect(farTop.y).toBe(-30);

    const farBottom = clampLayerToCanvasVisible({ ...shape, x: 612, y: 5000 });
    expect(farBottom.y).toBe(688 + 30);

    const inside = { ...shape, x: 612, y: 344 };
    expect(clampLayerToCanvasVisible(inside)).toBe(inside);

    // Rotated 90deg swaps width and height bounds
    const rotatedLeft = clampLayerToCanvasVisible({ ...shape, rotation: 90, x: -500, y: 344 });
    expect(rotatedLeft.x).toBeCloseTo(-30, 6);
  });

  test("serializeProfileDocument and parseProfileDocumentJson roundtrip and validate", () => {
    const doc = createEmptyProfileDocument("Roundtrip Test", "tw");
    doc.layers.push(
      createImageLayerFromAsset(makeSampleAsset()),
      createDefaultTextLayer({ text: "Line 1\nLine 2" }),
      createDefaultShapeLayer("heart"),
    );

    const json = serializeProfileDocument(doc);
    const parsed = parseProfileDocumentJson(json);
    expect(parsed).toEqual(doc);

    expect(() => parseProfileDocumentJson("{not-valid-json")).toThrow();
    expect(() => normalizeProfileDocument(null)).toThrow();
    expect(() => normalizeProfileDocument({ schemaVersion: 2, canvas: doc.canvas, layers: [] })).toThrow();
    expect(() =>
      normalizeProfileDocument({
        schemaVersion: 1,
        canvas: { width: -10, height: 688, cornerRadius: 20, backgroundColor: "#fff" },
        layers: [],
      }),
    ).toThrow();
    expect(() =>
      normalizeProfileDocument({
        schemaVersion: 1,
        canvas: doc.canvas,
        layers: "not-array",
      }),
    ).toThrow();
    expect(() =>
      normalizeProfileDocument({
        schemaVersion: 1,
        canvas: doc.canvas,
        layers: [{ id: "bad", kind: "unknown" }],
      }),
    ).toThrow();
  });

  test("computeCenterLayerPatch and computeFitCanvasCoverPatch cover canvas and preserve flip signs", () => {
    const canvas = { width: 1224, height: 688 };
    expect(computeCenterLayerPatch(canvas)).toEqual({ x: 612, y: 344 });

    const aspectLayer = {
      width: 400,
      height: 300,
      scaleX: 1,
      scaleY: 1,
      preserveAspectRatio: true,
    };
    expect(computeFitCanvasCoverPatch(aspectLayer, canvas)).toEqual({
      x: 612,
      y: 344,
      scaleX: 3.06,
      scaleY: 3.06,
    });

    const freeFlippedLayer = {
      width: 400,
      height: 300,
      scaleX: -1,
      scaleY: -1,
      preserveAspectRatio: false,
    };
    expect(computeFitCanvasCoverPatch(freeFlippedLayer, canvas)).toEqual({
      x: 612,
      y: 344,
      scaleX: -3.06,
      scaleY: -2.2933,
    });
  });
});

describe("profile-maker game-compat Unity import/export", () => {
  test("converts colors between Unity RGBA [0,1] and CSS", () => {
    expect(unityColorToCss(undefined)).toBe("#ffffff");
    expect(unityColorToCss({ r: 1, g: 0.50196078, b: 0, a: 1 })).toBe("#ff8000");
    expect(unityColorToCss({ r: 1, g: 0, b: 0.50196078, a: 0.5 })).toBe("rgba(255, 0, 128, 0.5)");

    expect(cssColorToUnity("#ff8000")).toEqual({
      r: 1,
      g: 128 / 255,
      b: 0,
      a: 1,
    });
    expect(cssColorToUnity("#f80")).toEqual({
      r: 1,
      g: 0x88 / 255,
      b: 0,
      a: 1,
    });
    expect(cssColorToUnity("rgba(255, 0, 128, 0.5)")).toEqual({
      r: 1,
      g: 0,
      b: 128 / 255,
      a: 0.5,
    });
    expect(cssColorToUnity("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  test("imports Unity save data: siblingIndex sort, scaleY=0 fallback, sizeDelta/aspectRatio, text & shape codes", () => {
    const catalog = makeEmptyCatalog();
    const bgAsset = makeSampleAsset({
      key: "bg-10",
      assetKind: "background",
      assetId: 10,
      name: "Stage BG",
      assetPath: "/assets/backgrounds/10.png",
      thumbnailUrl: "thumb_bg_10",
      defaultAspectRatio: 1.33,
    });
    const stampAsset = makeSampleAsset({
      key: "stamp-20",
      assetKind: "stamp",
      assetId: 20,
      name: "Yay Stamp",
      assetPath: "/assets/stamps/20.png",
      thumbnailUrl: "thumb_stamp_20",
      defaultAspectRatio: 1.25,
    });
    catalog.categories.backgrounds.push(bgAsset);
    catalog.categories.stamps.push(stampAsset);

    const saveData: UnityProfileCardSaveData = {
      items: [
        {
          itemType: "Shape",
          siblingIndex: 3,
          position: { x: 100, y: -50 },
          scale: 1.5,
          scaleY: 0, // fallback to scale
          rotation: -30,
          sizeDeltaX: 0,
          sizeDeltaY: 0,
          contentData: JSON.stringify({
            type: 57348,
            fill: { r: 0, g: 1, b: 0, a: 1 },
            outline: { r: 0, g: 0, b: 0, a: 1 },
            thickness: 0.4,
          }),
        },
        {
          itemType: "Text",
          siblingIndex: 2,
          position: { x: 0, y: 0 },
          scale: 1,
          scaleY: 1,
          rotation: 15,
          sizeDeltaX: 400,
          sizeDeltaY: 120,
          contentData: JSON.stringify({
            text: "Hello Star",
            fontSize: 42,
            lineSpacing: 4,
            alignment: 257,
            fontIndex: 9, // clamped to 2
            textColor: { r: 1, g: 0, b: 0, a: 1 },
            outlineColor: { r: 1, g: 1, b: 1, a: 1 },
            outlineThickness: 0.5,
          }),
        },
        {
          itemType: "Image",
          siblingIndex: 0,
          thumbnailAddress: "thumb_bg_10",
          position: { x: 0, y: 0 },
          scale: 2,
          scaleY: 0, // fallback to scale
          meta: { masterType: 1, masterId: 10 },
        },
        {
          itemType: "Image",
          siblingIndex: 1,
          contentData: "/assets/stamps/20.png",
          position: { x: -200, y: 100 },
          scale: 1,
          scaleY: 0.8,
          meta: { masterType: 12, masterId: 20 },
        },
      ],
    };

    const result = importUnitySaveData(saveData, catalog);
    expect(result.warnings).toEqual([]);
    expect(result.document.layers).toHaveLength(4);

    const [layer0, layer1, layer2, layer3] = result.document.layers;
    expect(layer0?.kind).toBe("image");
    if (layer0?.kind === "image") {
      expect(layer0.source.assetId).toBe(10);
      expect(layer0.scaleX).toBe(2);
      expect(layer0.scaleY).toBe(2);
      expect(layer0.height).toBe(300);
      expect(layer0.width).toBeCloseTo(300 * getDefaultAspectRatioForMasterType(1), 4);
    }

    expect(layer1?.kind).toBe("image");
    if (layer1?.kind === "image") {
      expect(layer1.source.assetId).toBe(20);
      expect(layer1.x).toBe(412);
      expect(layer1.y).toBe(244);
      expect(layer1.scaleY).toBe(0.8);
      expect(layer1.width).toBeCloseTo(300 * 1.25, 4);
    }

    expect(layer2?.kind).toBe("text");
    if (layer2?.kind === "text") {
      expect(layer2.text).toBe("Hello Star");
      expect(layer2.align).toBe("left");
      expect(layer2.fontPreset).toBe(2);
      expect(layer2.color).toBe("#ff0000");
      expect(layer2.width).toBe(400);
      expect(layer2.height).toBe(120);
      expect(layer2.rotation).toBe(-15);
    }

    expect(layer3?.kind).toBe("shape");
    if (layer3?.kind === "shape") {
      expect(layer3.shape).toBe("speechBubble");
      expect(layer3.fillColor).toBe("#00ff00");
      expect(layer3.scaleX).toBe(1.5);
      expect(layer3.scaleY).toBe(1.5);
      expect(layer3.rotation).toBe(30);
      expect(layer3.x).toBe(712);
      expect(layer3.y).toBe(394);
    }
  });

  test("records warnings for unresolved assets and invalid contentData, and prefers server-matched catalog entries", () => {
    const serverCatalog: ProfileServerCatalog = {
      categories: {
        backgrounds: [],
        "member-characters": [],
        "member-cards": [],
        "support-cards": [],
        "character-sprites": [],
        stamps: [
          {
            ...makeSampleAsset({
              key: "stamp-en",
              assetKind: "stamp",
              assetId: 55,
              name: "EN Stamp",
              assetPath: "/assets/stamps/en-55.png",
            }),
            servers: ["en"],
          },
          {
            ...makeSampleAsset({
              key: "stamp-jp",
              assetKind: "stamp",
              assetId: 55,
              name: "JP Stamp",
              assetPath: "/assets/stamps/jp-55.png",
            }),
            servers: ["jp"],
          },
        ],
        degrees: [],
        "band-logos": [],
      },
      characters: [],
      bands: [],
    };

    const result = importUnitySaveData(
      {
        items: [
          {
            itemType: "Image",
            siblingIndex: 0,
            meta: { masterType: 12, masterId: 55 },
          },
          {
            itemType: "Image",
            siblingIndex: 1,
            thumbnailAddress: "missing_thumb",
            meta: { masterType: 12, masterId: 9999 },
          },
          {
            itemType: "Shape",
            siblingIndex: 2,
            contentData: JSON.stringify({ type: 99999 }),
          },
        ],
      },
      serverCatalog,
      "jp",
    );

    expect(result.document.layers).toHaveLength(3);
    const first = result.document.layers[0];
    expect(first?.kind).toBe("image");
    if (first?.kind === "image") {
      expect(first.name).toBe("JP Stamp");
      expect(first.source.assetPath).toBe("/assets/stamps/jp-55.png");
    }
    expect(result.warnings.length).toBe(2);
    expect(result.warnings[0]).toContain("missing_thumb");
    expect(result.warnings[1]).toContain("99999");
  });

  test("roundtrips image, text, and shape layers through exportUnitySaveData -> importUnitySaveData", () => {
    const catalog = makeEmptyCatalog();
    const asset = makeSampleAsset({
      key: "card-1",
      assetKind: "member-card-character",
      assetId: 404,
      name: "Kasumi",
      assetPath: "/assets/cards/404-char.png",
      defaultAspectRatio: 0.75,
    });
    catalog.categories["member-characters"].push(asset);

    const doc = createEmptyProfileDocument("Export Roundtrip", "jp");
    const img = createImageLayerFromAsset(asset);
    img.x = 500;
    img.y = 300;
    img.scaleX = 1.2;
    img.scaleY = 1.4;
    img.rotation = -22.5;
    img.locked = true;

    const text = createDefaultTextLayer({
      text: "Roundtrip!",
      x: 750,
      y: 220,
      width: 320,
      height: 80,
      align: "right",
      fontPreset: 1,
      color: "#112233",
      outlineColor: "#ffeedd",
      outlineThickness: 0.25,
    });

    const shape = createDefaultShapeLayer("star");
    shape.x = 250;
    shape.y = 500;
    shape.fillColor = "rgba(255, 102, 136, 0.5)";
    shape.outlineColor = "#223344";
    shape.outlineThickness = 0.6;

    doc.layers.push(img, text, shape);

    const exported = exportUnitySaveData(doc);
    expect(exported.items).toHaveLength(3);
    expect(exported.items[1]?.contentData).toContain('"alignment":259');
    expect(exported.items[2]?.contentData).toContain(String(PROFILE_KIND_TO_SHAPE_CODE.star));

    const reimported = importUnitySaveData(exported, catalog, "jp");
    expect(reimported.warnings).toEqual([]);
    expect(reimported.document.layers).toHaveLength(3);

    const [rImg, rText, rShape] = reimported.document.layers;
    expect(rImg).toMatchObject({
      kind: "image",
      x: 500,
      y: 300,
      scaleX: 1.2,
      scaleY: 1.4,
      rotation: -22.5,
      locked: true,
      source: {
        assetKind: "member-card-character",
        assetId: 404,
        assetPath: "/assets/cards/404-char.png",
      },
    });
    expect(rText).toMatchObject({
      kind: "text",
      text: "Roundtrip!",
      x: 750,
      y: 220,
      width: 320,
      height: 80,
      align: "right",
      fontPreset: 1,
      color: "#112233",
      outlineColor: "#ffeedd",
      outlineThickness: 0.25,
    });
    expect(rShape).toMatchObject({
      kind: "shape",
      shape: "star",
      x: 250,
      y: 500,
      fillColor: "rgba(255, 102, 136, 0.5)",
      outlineColor: "#223344",
      outlineThickness: 0.6,
    });

    for (const [code, kind] of Object.entries(PROFILE_SHAPE_CODE_TO_KIND)) {
      const s = createDefaultShapeLayer(kind);
      const d = createEmptyProfileDocument();
      d.layers.push(s);
      const out = exportUnitySaveData(d);
      expect(out.items[0]?.contentData).toContain(`"type":${code}`);
      const back = importUnitySaveData(out);
      const backLayer = back.document.layers[0];
      expect(backLayer?.kind).toBe("shape");
      if (backLayer?.kind === "shape") {
        expect(backLayer.shape).toBe(kind);
      }
    }
  });
});

describe("profile-maker draft storage", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  test("returns null safely when window is unavailable", () => {
    delete (globalThis as { window?: unknown }).window;
    expect(loadDraftProfileDocument()).toBeNull();
    expect(() => saveDraftProfileDocument(createEmptyProfileDocument())).not.toThrow();
    expect(() => clearDraftProfileDocument()).not.toThrow();
  });

  test("saves, loads, clears, and handles corrupt JSON via safe-storage", () => {
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    };

    expect(loadDraftProfileDocument()).toBeNull();

    const doc = createEmptyProfileDocument("Saved Draft", "en");
    doc.layers.push(createDefaultTextLayer({ text: "Draft Note" }));
    expect(saveDraftProfileDocument(doc)).toEqual({ ok: true, quotaExceeded: false });
    expect(store.has(PROFILE_STORAGE_KEY)).toBe(true);

    const loaded = loadDraftProfileDocument();
    expect(loaded).toEqual(doc);

    store.set(PROFILE_STORAGE_KEY, "{corrupt json");
    expect(loadDraftProfileDocument()).toBeNull();

    clearDraftProfileDocument();
    expect(store.has(PROFILE_STORAGE_KEY)).toBe(false);
    expect(loadDraftProfileDocument()).toBeNull();

    // QuotaExceededError reports quotaExceeded without throwing
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new DOMException("Storage full", "QuotaExceededError");
        },
        removeItem: () => {},
      },
    };
    expect(saveDraftProfileDocument(doc)).toEqual({ ok: false, quotaExceeded: true });
  });
});

describe("profile-maker import bounds", () => {
  test("rejects ProfileDocument exceeding PROFILE_MAX_ITEMS layers and truncates Unity imports", () => {
    const baseDoc = createEmptyProfileDocument("Oversized");
    const overDoc = {
      ...baseDoc,
      layers: Array.from({ length: PROFILE_MAX_ITEMS + 1 }, (_, i) =>
        createDefaultTextLayer({ id: `layer-${i}`, text: `Item ${i}` }),
      ),
    };
    expect(() => normalizeProfileDocument(overDoc)).toThrow(/maximum/i);

    const overUnity: UnityProfileCardSaveData = {
      items: Array.from({ length: PROFILE_MAX_ITEMS + 5 }, (_, i) => ({
        itemType: "Text",
        siblingIndex: i,
        contentData: JSON.stringify({ text: `T${i}` }),
      })),
    };
    const imported = importUnitySaveData(overUnity, makeEmptyCatalog(), "cn");
    expect(imported.document.layers).toHaveLength(PROFILE_MAX_ITEMS);
    expect(imported.warnings.some((w) => w.includes(String(PROFILE_MAX_ITEMS)))).toBe(true);
  });
});
