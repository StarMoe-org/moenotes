import { AssetStore, type ObjectEntry } from "ournotes-player";
import { UIPack } from "ournotes-player/ui";

/**
 * Adapter from the published `moenotes.game-ui-library/1` compact prefab packs
 * (`{ schema: 1, document: { nodes }, resources: { textures, sprites } }`) to ournotes-player 0.3's `UIPack`
 * (`AssetStore` object table + `nnnotes.ui-pack/1` manifest, `components[].fields` and `$ref` references).
 *
 * Objects (`Sprite`, `Texture2D`, `MonoBehaviour` catalogs and root `GameObject` prefabs) live in a real
 * `AssetStore` so `ObjectResources` and `UISession` work unchanged. Texture PNG bytes are NOT downloaded eagerly:
 * we override the pack instance's `image(ref)` (an own property so `UIPack.prototype.clone()` preserves it) to
 * decode and cache PNG ImageBitmaps on first draw after SHA-256/size verification, keeping the existing lazy
 * gallery contract.
 */

export interface LegacyPrefabNode {
  path: string;
  name?: string;
  active?: boolean | number;
  layer?: number;
  localPosition?: Record<string, number>;
  localRotation?: Record<string, number>;
  localScale?: Record<string, number>;
  rect?: Record<string, unknown>;
  nodeId?: string;
  pathId?: string;
  components: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface LegacyPrefabPack {
  document: { nodes: LegacyPrefabNode[]; [key: string]: unknown };
  resources: {
    textures?: Record<string, string>;
    sprites?: Record<string, Record<string, unknown>>;
    [key: string]: unknown;
  };
}

export interface AdapterDeps {
  /** Fetch a SHA-bound relative file from the verified library closure. */
  fetchVerifiedFile(path: string): Promise<ArrayBuffer>;
  /** Resolve an absolute URL for a blob (unused when decoding bytes directly). */
  assetBase: string;
  /** Catalog records exported by the verified binding-sources document, keyed by any catalog key form. */
  catalogs?: Record<string, unknown> | unknown[];
}

export interface BuiltNativePack {
  pack: UIPack;
  /** Component fields accessor (fields of the named component class on a node record). */
  fieldsOf(node: { components: unknown[] }, className: string): Record<string, unknown> | undefined;
}

const FILE_PREFIX = "nativeUi";
const fileRef = (pathId: string) => ({ $ref: { file: FILE_PREFIX, pathId } });

export const nativeComponentClass = (c: Record<string, unknown>): string => {
  if (typeof c.script === "string" && c.script.length) return c.script.split("|").at(-1) || c.type as string || "";
  const fields = c.fields as Record<string, unknown> | undefined;
  const candidate = fields?.class ?? c.class ?? c.type;
  return typeof candidate === "string" ? candidate : "";
};

const isMono = (c: Record<string, unknown>) => {
  const cls = c.class ?? (typeof c.script === "string" ? c.script.split("|").at(-1) : undefined);
  return (c.type === "MonoBehaviour" || cls !== undefined) && (c.type ?? "MonoBehaviour") === "MonoBehaviour";
};

function asObject(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
}

export function readComponentFields(record: Record<string, unknown>): Record<string, unknown> {
  const fields = asObject(record.fields);
  if (fields && Object.prototype.hasOwnProperty.call(record, "fields")) return fields;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "type" || key === "class" || key === "script" || key === "pathId" || key === "fields") continue;
    out[key] = value;
  }
  return out;
}

export function buildNativeUiPack(legacy: LegacyPrefabPack, deps: AdapterDeps): UIPack {
  if (!legacy || !Array.isArray(legacy.document?.nodes) || !legacy.resources) {
    throw new Error("Native UI pack is not a serialized prefab document");
  }
  const srcNodes = legacy.document.nodes;
  const prefixByNodeIndex = srcNodes.map((_, i) => `${i + 1}`);
  const pathIdOf = (i: number) => prefixByNodeIndex[i]!;
  const transformIdOf = (i: number) => `t${i + 1}`;
  const componentPathId = (i: number, j: number) => `c${i + 1}_${j + 1}`;

  // Path -> unique node index (only unambiguous paths are registered for path references).
  const pathCounts = new Map<string, number>();
  for (const n of srcNodes) pathCounts.set(n.path, (pathCounts.get(n.path) ?? 0) + 1);
  const byPath = new Map<string, number>();
  srcNodes.forEach((n, i) => { if (pathCounts.get(n.path) === 1) byPath.set(n.path, i); });
  const byNodeId = new Map<string, number>();
  srcNodes.forEach((n, i) => {
    if (n.nodeId) byNodeId.set(n.nodeId, i);
    if (n.pathId) byNodeId.set(n.pathId, i);
  });

  // Find a component index on a node matching the reference's component class.
  const findComponentIndex = (nodeIdx: number, ref: Record<string, unknown>): number => {
    const cls = (typeof ref.class === "string" ? ref.class : typeof ref.component === "string" ? ref.component : undefined);
    const comps = srcNodes[nodeIdx]!.components;
    if (!cls || cls === "MonoBehaviour") return 0;
    const hit = comps.findIndex((c) => (c.class ?? c.type) === cls);
    return hit >= 0 ? hit : 0;
  };

  const nodeObjectId = (i: number) => `${FILE_PREFIX}:${pathIdOf(i)}`;
  const componentObjectId = (i: number, j: number) => `${FILE_PREFIX}:${componentPathId(i, j)}`;

  // Sprite and Texture object tables.
  const textures = legacy.resources.textures ?? {};
  const sprites = legacy.resources.sprites ?? {};
  const texObjectIdByRef = new Map<string, string>();
  const spriteObjectIdByRef = new Map<string, string>();
  const texMetaByObjectId = new Map<string, { width: number; height: number; path: string }>();
  const spriteTextureIdByObjectId = new Map<string, string>();
  const spriteCropInfoByObjectId = new Map<string, { textureId: string; rect: { x: number; y: number; width: number; height: number }; textureRect: { x: number; y: number; width: number; height: number }; offset: { x: number; y: number } }>();

  const objects: Record<string, ObjectEntry> = {};

  let texSeq = 0;
  const ensureTextureObject = (texRef: string, knownW?: number, knownH?: number): string => {
    const existing = texObjectIdByRef.get(texRef);
    if (existing) return existing;
    const path = textures[texRef];
    if (typeof path !== "string") throw new Error(`Native UI texture resource missing: ${texRef}`);
    const id = `uiTex:${texSeq++}`;
    texObjectIdByRef.set(texRef, id);
    texMetaByObjectId.set(id, { width: knownW ?? 0, height: knownH ?? 0, path });
    // Object JSON is a placeholder for fields unused by our lazy image loader; texture() still reads m_Width/m_Height
    // for aspect calculations when known (updated lazily when the bitmap decodes).
    objects[id] = {
      class: "Texture2D",
      name: path,
      files: {
        json: JSON.stringify({
          m_Name: path,
          m_Width: knownW ?? 1,
          m_Height: knownH ?? 1,
          m_TextureFormat: 4,
          m_MipCount: 1,
          m_ColorSpace: 1,
          m_TextureSettings: { m_FilterMode: 2, m_Aniso: 1, m_WrapU: 0, m_WrapV: 0 },
        }),
      },
    };
    return id;
  };

  // Pre-create texture objects so every textureRef has an id before sprites reference them.
  for (const ref of Object.keys(textures)) ensureTextureObject(ref);

  let sprSeq = 0;
  for (const [spriteRef, s] of Object.entries(sprites)) {
    const id = `uiSpr:${sprSeq++}`;
    spriteObjectIdByRef.set(spriteRef, id);
    const texRef = typeof s.textureRef === "string" ? s.textureRef : "";
    const texObjId = texRef ? ensureTextureObject(texRef) : "";
    const tr = (s.textureRect ?? s.rect) as { x: number; y: number; width: number; height: number } | undefined;
    const r = s.rect as { x: number; y: number; width: number; height: number } | undefined;
    const off = (s.textureRectOffset as { x: number; y: number } | undefined) ?? { x: 0, y: 0 };
    if (texObjId && tr && r) {
      spriteCropInfoByObjectId.set(id, { textureId: texObjId, rect: r, textureRect: tr, offset: off });
    }
    // Route every sprite through the full-texture path (settingsRaw bit 1 set: not tight), which asks
    // `this.pack.image(s.texture.id)` and crops by `s.textureRect` (or returns `pack.image(s.id)` when tight).
    // Our overridden `image()` serves both Texture2D and Sprite ids directly with correct ImageBitmap crops.
    const settingsRaw = (typeof s.settingsRaw === "number" ? s.settingsRaw : 0) | 2;
    const texPath = texRef && textures[texRef] ? textures[texRef] : "";
    objects[id] = {
      class: "Sprite",
      name: typeof s.name === "string" ? s.name : spriteRef,
      files: {
        json: JSON.stringify({
          sprite: {
            m_Name: s.name ?? spriteRef,
            m_Rect: r ?? { x: 0, y: 0, width: 4, height: 4 },
            m_Pivot: s.pivot ?? { x: 0.5, y: 0.5 },
            m_Border: s.border ?? { x: 0, y: 0, z: 0, w: 0 },
            m_PixelsToUnits: s.pixelsPerUnit ?? 100,
            m_Offset: { x: 0, y: 0 },
          },
          renderData: {
            texture: { $ref: { file: `uiTexFile`, pathId: texObjId.slice("uiTex:".length) } },
            textureRect: tr ?? { x: 0, y: 0, width: 4, height: 4 },
            textureRectOffset: off,
            atlasRectOffset: { x: 0, y: 0 },
            downscaleMultiplier: 1,
            settingsRaw,
            uvTransform: { x: 1, y: 0, z: 0, w: 1 },
          },
        }),
      },
    };
    void texPath;
  }

  // Fix texture object id format: `this.ref(rd.texture, "Texture2D")` expects `${file}:${pathId}` to equal our key `uiTex:${n}`.
  for (const entry of Object.values(objects)) {
    if (entry.class === "Sprite" && entry.files.json && typeof entry.files.json === "string") {
      const doc = JSON.parse(entry.files.json);
      const pathId = doc.renderData.texture.$ref.pathId;
      doc.renderData.texture.$ref.file = "uiTex";
      void pathId;
      entry.files.json = JSON.stringify(doc);
    }
  }
  for (const [id] of texMetaByObjectId) {
    // Ensure texture object id is `${file}:${pathId}` with $ref.file = uiTex, $ref.pathId = <n>.
    const n = id.slice("uiTex:".length);
    if (id !== `uiTex:${n}`) throw new Error("Unexpected texture id");
  }

  // Register catalog MonoBehaviour objects from bindingSources and inline pack catalogs.
  const catalogObjectByKey = new Map<string, string>();
  let catSeq = 0;
  const registerCatalog = (record: Record<string, unknown>, keyHint?: string): string => {
    const asset = typeof record.asset === "string" ? record.asset : typeof record.m_Name === "string" ? record.m_Name : "Catalog";
    const name = typeof record.name === "string" ? record.name : asset;
    const keys = [keyHint, `${asset}:${name}`, asset, name, record.m_Name].filter((k): k is string => typeof k === "string" && Boolean(k));
    for (const k of keys) {
      const hit = catalogObjectByKey.get(k);
      if (hit) return hit;
    }
    const id = `uiCat:${catSeq++}`;
    for (const k of keys) catalogObjectByKey.set(k, id);
    const body = convertValue(record, "json") as Record<string, unknown>;
    delete body.$ref;
    body.$script = `||${asset}`;
    objects[id] = {
      class: "MonoBehaviour",
      name,
      files: { json: JSON.stringify(body) },
    };
    return id;
  };

  // Collect inline catalogs from the legacy document too (some pack fixtures embed them).
  const inlineCatalogs: Array<Record<string, unknown>> = [];
  const collectInlineCatalogs = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(collectInlineCatalogs); return; }
    const rec = asObject(value);
    if (!rec) return;
    if (typeof rec.asset === "string" && typeof rec.name === "string" &&
        (asObject(rec._spritesByKey) || asObject(rec._gradientsByKey))) {
      inlineCatalogs.push(rec);
    }
    for (const v of Object.values(rec)) collectInlineCatalogs(v);
  };
  collectInlineCatalogs(legacy.document);
  if (deps.catalogs) {
    if (Array.isArray(deps.catalogs)) {
      for (const c of deps.catalogs) {
        const rec = asObject(c);
        if (rec) registerCatalog(rec);
      }
    } else {
      for (const [key, value] of Object.entries(deps.catalogs)) {
        const rec = asObject(value);
        if (rec) {
          const id = registerCatalog(rec, key);
          if (typeof rec.name === "string") catalogObjectByKey.set(`${key}:${rec.name}`, id);
        }
      }
    }
  }
  for (const cat of inlineCatalogs) registerCatalog(cat);

  // Build node & component reference maps.
  function convertValue(value: unknown, keyName?: string): unknown {
    if (Array.isArray(value)) return value.map((item) => convertValue(item, keyName));
    const rec = asObject(value);
    if (!rec) return value;

    if (typeof rec.$ref === "object" && rec.$ref !== null) return value;

    // Sprite or Texture reference in a component field.
    if (typeof rec.spriteRef === "string" && rec.spriteRef) {
      const sid = spriteObjectIdByRef.get(rec.spriteRef);
      if (sid) return { $ref: { file: "uiSpr", pathId: sid.slice("uiSpr:".length) } };
      return null;
    }
    if (typeof rec.textureRef === "string" && rec.textureRef && keyName === "m_Texture") {
      const tid = texObjectIdByRef.get(rec.textureRef);
      if (tid) return { $ref: { file: "uiTex", pathId: tid.slice("uiTex:".length) } };
      return rec;
    }

    // Catalog reference `{ asset, name }` on a catalog field.
    if ((keyName === "_spriteCatalog" || keyName === "_gradientCatalog") && typeof rec.asset === "string" && typeof rec.name === "string") {
      const cid = catalogObjectByKey.get(`${rec.asset}:${rec.name}`) ?? catalogObjectByKey.get(rec.asset) ?? catalogObjectByKey.get(rec.name);
      if (cid) return { $ref: { file: "uiCat", pathId: cid.slice("uiCat:".length) } };
      // Leave unresolved catalog reference as an unrecognised object (ObjectResources.mono returns null via refId? refId throws for non-$ref object).
      // Avoid throwing in applyBindings: omit the reference when unknown and let _spriteMap take precedence.
      return undefined;
    }

    // Node or component reference (PPtr).
    if (typeof rec.nodeId === "string" && byNodeId.has(rec.nodeId)) {
      return fileRef(pathIdOf(byNodeId.get(rec.nodeId)!));
    }
    const targetPath = typeof rec.gameObject === "string" ? rec.gameObject
      : typeof rec.transform === "string" ? rec.transform : undefined;
    if (typeof targetPath === "string" && targetPath && byPath.has(targetPath)) {
      const idx = byPath.get(targetPath)!;
      if (typeof rec.component === "string" || typeof rec.class === "string") {
        const ci = findComponentIndex(idx, rec);
        if (srcNodes[idx]!.components.length) return fileRef(componentPathId(idx, ci));
      }
      return fileRef(pathIdOf(idx));
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (v === undefined) continue;
      const cv = convertValue(v, k);
      if (cv !== undefined) out[k] = cv;
    }
    return out;
  }

  const prefabNodes = srcNodes.map((n, i) => {
    const rawRect = n.rect ?? {};
    const rect = {
      m_AnchorMin: rawRect.m_AnchorMin ?? { x: 0.5, y: 0.5 },
      m_AnchorMax: rawRect.m_AnchorMax ?? { x: 0.5, y: 0.5 },
      m_AnchoredPosition: rawRect.m_AnchoredPosition ?? { x: 0, y: 0 },
      m_SizeDelta: rawRect.m_SizeDelta ?? { x: 0, y: 0 },
      m_Pivot: rawRect.m_Pivot ?? { x: 0.5, y: 0.5 },
    };
    const components = n.components.map((raw, j) => {
      const fields = convertValue(readComponentFields(raw)) as Record<string, unknown>;
      const cls = (typeof raw.class === "string" ? raw.class : undefined);
      const type = typeof raw.type === "string" ? raw.type : "MonoBehaviour";
      const entry: Record<string, unknown> = { type, pathId: componentPathId(i, j), fields };
      if (type === "MonoBehaviour") {
        entry.script = `||${cls ?? "MonoBehaviour"}`;
        entry.class = cls ?? "MonoBehaviour";
      } else if (cls && cls !== type) {
        entry.class = cls;
      }
      return entry;
    });
    return {
      path: n.path,
      name: typeof n.name === "string" ? n.name : n.path.split("/").at(-1) ?? "",
      pathId: pathIdOf(i),
      transformPathId: transformIdOf(i),
      active: n.active !== false && n.active !== 0,
      layer: n.layer ?? 0,
      localPosition: n.localPosition ?? { x: 0, y: 0, z: 0 },
      localRotation: n.localRotation ?? { x: 0, y: 0, z: 0, w: 1 },
      localScale: n.localScale ?? { x: 1, y: 1, z: 1 },
      rect,
      components,
    };
  });


  const rootPrefabKey = nodeObjectId(0);
  objects[rootPrefabKey] = {
    class: "GameObject",
    name: prefabNodes[0]?.name ?? "Root",
    files: {
      json: JSON.stringify({
        name: prefabNodes[0]?.name ?? "Root",
        // `store.prefab(id)` parses this JSON and returns `{ nodes }` — put prefabNodes at root:
        nodes: prefabNodes,
      }),
    },
  };
  // UIPack constructor checks `store.object(id).class === 'GameObject'` and `store.prefab(id).nodes`.
  // `store.prefab` parses `files.json` and expects `{ name, nodes }` (verified in src/data/assets.js).

  const uiProduct = {
    format: "nnnotes.ui-pack/1" as const,
    key: legacy.document.key ? String(legacy.document.key) : "native",
    roots: [rootPrefabKey],
    prefabs: [rootPrefabKey],
    controllers: [],
    bindings: {},
    shaders: {},
    entries: [],
  };

  const store = new AssetStore({ objects });
  const pack = new UIPack(store, uiProduct, [rootPrefabKey]);

  // Note: `store.prefab` parses `files.json` via `objectJson`, and `nodes` are mapped by UIPack.
  // Prefab JSON stored under rootPrefabKey must contain nodes array — it does.

  // Lazy ImageBitmap cache for textures and sprite crops (stored on instances and shared across clones).
  const imageCache = new Map<string, Promise<ImageBitmap>>();
  const loadTextureBitmap = (texId: string): Promise<ImageBitmap> => {
    let cached = imageCache.get(texId);
    if (!cached) {
      cached = (async () => {
        const meta = texMetaByObjectId.get(texId);
        if (!meta) throw new Error(`Unknown native UI texture: ${texId}`);
        const bytes = await deps.fetchVerifiedFile(meta.path);
        return createImageBitmap(new Blob([bytes], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      })().catch((error) => { imageCache.delete(texId); throw error; });
      imageCache.set(texId, cached);
    }
    return cached;
  };

  const imageFn = async (ref: string | Record<string, unknown>, _role?: string): Promise<ImageBitmap> => {
    const id = typeof ref === "string" ? ref : (ref as { $ref?: { file: string; pathId: string } }).$ref
      ? `${(ref as { $ref: { file: string } }).$ref.file}:${(ref as { $ref: { pathId: string } }).$ref.pathId}` : "";
    if (texMetaByObjectId.has(id)) return loadTextureBitmap(id);
    const info = spriteCropInfoByObjectId.get(id);
    if (info) {
      const bitmap = await loadTextureBitmap(info.textureId);
      // Build a canvas of sprite.rect.size and draw textureRect into it (non-tight path of renderer.sprite).
      const w = Math.max(1, Math.ceil(info.rect.width)), h = Math.max(1, Math.ceil(info.rect.height));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      const r = info.textureRect, o = info.offset;
      const sx = r.x, sy = bitmap.height - r.y - r.height;
      if (r.width > 0 && r.height > 0) {
        ctx.drawImage(bitmap, sx, sy, r.width, r.height, o.x, h - o.y - r.height, r.width, r.height);
      }
      return createImageBitmap(canvas);
    }
    // Fallback for any unexpected id: delegate to store's objectImage if present.
    return store.objectImage(id, "image");
  };

  const attachImageMethod = (target: UIPack): void => {
    Object.defineProperty(target, "image", { value: imageFn, enumerable: true, writable: true, configurable: true });
  };
  attachImageMethod(pack);

  // Wrap clone() so clones keep the custom image method and browserFontFamily (Object.assign already copies own props).
  const originalClone = pack.clone.bind(pack);
  Object.defineProperty(pack, "clone", {
    enumerable: true,
    writable: true,
    configurable: true,
    value: function cloneNative(this: UIPack): UIPack {
      const copy = originalClone();
      attachImageMethod(copy);
      if (this.browserFontFamily) copy.browserFontFamily = this.browserFontFamily;
      return copy;
    },
  });
  pack.browserFontFamily = "sans-serif";
  return pack;
}

