import {
  createNativeCardFixture,
  type NativeCardCatalog,
  type NativeCardFixture,
  type NativeMemberCardData,
  type NativeSupportCardData,
  type NativeSpriteGeometry,
} from "./card-fixture";

export interface NativeFormationSlotData {
  member?: NativeMemberCardData | undefined;
  support?: NativeSupportCardData | undefined;
}

export interface NativeFormationFixtureData {
  slots: readonly NativeFormationSlotData[];
  catalogs?: readonly NativeCardCatalog[] | undefined;
  spriteGeometries?: Readonly<Record<string, { geometry: NativeSpriteGeometry }>> | undefined;
  hideSlotBackdrop?: boolean | undefined;
}

type SerializedRecord = Record<string, unknown>;
interface SerializedNode extends SerializedRecord {
  path: string;
  id?: string;
  components: SerializedRecord[];
}
function fail(message: string): never { throw new Error(`Native formation fixture: ${message}`); }
function record(value: unknown): SerializedRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as SerializedRecord : undefined;
}
function compClass(c: SerializedRecord): string {
  if (typeof c.script === "string" && c.script) return c.script.split("|").at(-1) || "";
  return String(c.class ?? c.type ?? "");
}
function component(node: SerializedNode, name: string): SerializedRecord {
  const matches = node.components.filter(c => compClass(c) === name);
  if (matches.length !== 1) fail(`expected one ${name} on ${node.path}`);
  const m = matches[0]!;
  const fields = m.fields;
  return (fields && typeof fields === "object" ? fields : m) as SerializedRecord;
}

/** Bind the original group in its serialized deck-slot order; native leader slot is 2. */
export function createNativeFormationFixture(pack: unknown, data: NativeFormationFixtureData): NativeCardFixture {
  const source = pack as { nodes?: unknown[]; document?: { nodes?: unknown[] } } | null;
  const rawNodes = source && (Array.isArray(source.nodes) ? source.nodes : Array.isArray(source.document?.nodes) ? source.document!.nodes : null);
  if (!rawNodes || !rawNodes.length) {
    fail("pack requires nonempty nodes");
  }
  if (!Array.isArray(data.slots) || data.slots.length !== 5) fail("exactly five slot data records are required");
  const nodes: SerializedNode[] = rawNodes.map((raw) => raw as SerializedNode);
  const ids = new Map<string, number>();
  for (const [index, node] of nodes.entries()) {
    for (const key of [node.id, node.pathId, node.transformId]) {
      if (typeof key === "string" && key) ids.set(key, index);
    }
    const nid = (node as Record<string, unknown>).nodeId;
    if (typeof nid === "string" && nid) {
      if (ids.has(nid)) fail(`duplicate serialized nodeId ${nid}`);
      ids.set(nid, index);
    }
  }
  const resolve = (refValue: unknown, label: string): number => {
    if (refValue && typeof refValue === "object" && "$ref" in refValue) {
      const ref = (refValue as { $ref: { file: string; pathId: string } }).$ref;
      const full = `${ref.file}:${ref.pathId}`;
      // Component $refs resolve to their owning node via index range or parent lookup below.
      const direct = ids.get(full) ?? ids.get(ref.pathId);
      if (direct !== undefined) return direct;
      // Find node whose component matches `${file}:${pathId}`
      const compNode = nodes.findIndex((n) => (n.components as Array<Record<string, unknown>>).some((c) => {
        if (c.pathId !== ref.pathId) return false;
        const prefabId = n.prefabId as string | undefined;
        const file = prefabId ? prefabId.slice(0, prefabId.lastIndexOf(":")) : "";
        return !file || file === ref.file || `${file}:${c.pathId}` === full;
      }));
      if (compNode >= 0) return compNode;
      fail(`unresolved ${label} $ref ${full}`);
    }
    const ref = refValue as Record<string, unknown> | null | undefined;
    if (!ref) fail(`missing ${label} PPtr`);
    if (typeof ref.nodeId === "string" && ref.nodeId) {
      const index = ids.get(ref.nodeId);
      if (index === undefined) fail(`unresolved ${label} nodeId ${ref.nodeId}`);
      return index;
    }
    if (typeof ref.gameObject === "string") {
      const matching = nodes.flatMap((n, i) => n.path === ref.gameObject ? [i] : []);
      if (matching.length > 1) fail(`ambiguous ${label} path ${ref.gameObject}`);
      if (!matching.length) fail(`unresolved ${label} path ${ref.gameObject}`);
      return matching[0]!;
    }
    fail(`invalid ${label} reference`);
  };
  const owners = nodes.flatMap((node, index) => (node.components as SerializedRecord[])
    .filter(c => compClass(c) === "UIFormationListItem").map(view => ({ index, view })));
  if (owners.length !== 1) fail("pack must contain exactly one UIFormationListItem slot owner");
  const ownerFields = (owners[0]!.view.fields ?? owners[0]!.view) as SerializedRecord;
  const slotRefs = ownerFields._slots as unknown[];
  if (!Array.isArray(slotRefs) || slotRefs.length !== 5) fail("UIFormationListItem._slots must contain five PPtrs");
  const indices = slotRefs.map((ref, index) => resolve(ref, `_slots[${index}]`));
  if (new Set(indices).size !== 5) fail("UIFormationListItem._slots contains duplicate slot references");
  const patches: NativeCardFixture["patches"] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  for (const [slotIndex, start] of indices.entries()) {
    const slot = nodes[start]!, view = component(slot, "UIFormationSlot"), depth = slot.path.split("/").length;
    let end = start + 1;
    while (end < nodes.length && nodes[end]!.path.split("/").length > depth) {
      if (!nodes[end]!.path.startsWith(`${slot.path}/`)) fail(`invalid preorder subtree for _slots[${slotIndex}]`);
      end++;
    }
    if (ranges.some(range => start < range.end && end > range.start)) fail("formation slot subtrees overlap");
    ranges.push({ start, end });
    const within = (ref: unknown, label: string): SerializedNode => {
      const index = resolve(ref, label);
      if (index <= start || index >= end) fail(`${label} points outside its original slot subtree`);
      return nodes[index]!;
    };
    within(view._contents, `_slots[${slotIndex}]._contents`);
    component(within(view._memberCard, `_slots[${slotIndex}]._memberCard`), "UIFormationMemberCard");
    component(within(view._supportCard, `_slots[${slotIndex}]._supportCard`), "UIFormationSupportCard");
    const slotData = data.slots[slotIndex];
    if (!slotData || typeof slotData !== "object") fail(`invalid slot data ${slotIndex}`);
    const fixture = createNativeCardFixture(pack, {
      ...(slotData.member !== undefined ? { member: slotData.member } : {}),
      ...(slotData.support !== undefined ? { support: slotData.support } : {}),
      ...(data.catalogs !== undefined ? { catalogs: data.catalogs } : {}),
      ...(data.spriteGeometries !== undefined ? { spriteGeometries: data.spriteGeometries } : {}),
      ...(data.hideSlotBackdrop !== undefined ? { hideSlotBackdrop: data.hideSlotBackdrop } : {}),
      leader: slotIndex === 2,
    }, nodes.slice(start, end));
    patches.push(...fixture.patches);
  }
  return { patches };
}
