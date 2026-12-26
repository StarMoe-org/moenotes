/** Compact livescene ($meshRef / $fontRef) expansion for ChartPlayer AssetStore. */

export const LIVESCENE_PACK_FORMAT = "moenotes.livescene-pack/1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True only for pool livescene documents stamped with our compact format marker. */
export function isCompactLivescene(doc: unknown): boolean {
  return isRecord(doc) && doc.$compact === LIVESCENE_PACK_FORMAT;
}

function deepClone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => deepClone(item)) as T;
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = deepClone(v);
    return out as T;
  }
  return value;
}

/**
 * Expands {"$fontRef": key} / {"$meshRef": key} against the root's fontAssets / meshes
 * dictionaries. Every resolved object is deep-cloned so shared references never alias
 * mutable runtime state. Strips $compact, fontAssets and meshes from the root object.
 * Fails closed (throws a descriptive Error) on missing ref keys, malformed ref objects,
 * or cyclic references.
 */
export function expandLivesceneDocument<T>(doc: T): T {
  if (!isRecord(doc)) return doc;

  const fontsRaw = doc.fontAssets;
  const meshesRaw = doc.meshes;
  if (("$compact" in doc || "$fontRef" in doc || "$meshRef" in doc) || fontsRaw !== undefined || meshesRaw !== undefined) {
    if (fontsRaw !== undefined && !isRecord(fontsRaw)) {
      throw new Error("livescene pack: fontAssets must be an object dictionary");
    }
    if (meshesRaw !== undefined && !isRecord(meshesRaw)) {
      throw new Error("livescene pack: meshes must be an object dictionary");
    }
  }
  const fonts: Record<string, unknown> = isRecord(fontsRaw) ? fontsRaw : {};
  const meshes: Record<string, unknown> = isRecord(meshesRaw) ? meshesRaw : {};

  const memoFonts = new Map<string, unknown>();
  const memoMeshes = new Map<string, unknown>();
  const visiting = new Set<string>();

  const expandEntry = (kind: "font" | "mesh", key: string, value: unknown): unknown => {
    const memo = kind === "font" ? memoFonts : memoMeshes;
    if (memo.has(key)) return memo.get(key);
    const tag = `${kind}:${key}`;
    if (visiting.has(tag)) throw new Error(`livescene pack: cyclic reference for ${kind} key "${key}"`);
    visiting.add(tag);
    try {
      const expanded = expandNode(value, false);
      memo.set(key, expanded);
      return expanded;
    } finally {
      visiting.delete(tag);
    }
  };

  const expandNode = (node: unknown, isRoot: boolean): unknown => {
    if (Array.isArray(node)) return node.map((item) => expandNode(item, false));
    if (!isRecord(node)) return node;

    const hasFontRef = "$fontRef" in node;
    const hasMeshRef = "$meshRef" in node;
    if (hasFontRef || hasMeshRef) {
      const keys = Object.keys(node);
      if (keys.length !== 1 || (hasFontRef && hasMeshRef)) {
        throw new Error(`livescene pack: malformed ref object ${JSON.stringify(node)} (expected exactly one $fontRef/$meshRef key)`);
      }
      const kind = hasFontRef ? "font" : "mesh";
      const rawKey = hasFontRef ? node.$fontRef : node.$meshRef;
      if (typeof rawKey !== "string" || !rawKey) {
        throw new Error(`livescene pack: malformed ${kind}Ref key ${JSON.stringify(rawKey)}`);
      }
      const table = hasFontRef ? fonts : meshes;
      if (!Object.prototype.hasOwnProperty.call(table, rawKey)) {
        throw new Error(`livescene pack: missing ${kind}Ref key "${rawKey}" in ${hasFontRef ? "fontAssets" : "meshes"}`);
      }
      return deepClone(expandEntry(kind, rawKey, table[rawKey]));
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (isRoot && (k === "$compact" || k === "fontAssets" || k === "meshes")) continue;
      out[k] = expandNode(v, false);
    }
    return out;
  };

  return expandNode(doc, true) as T;
}
