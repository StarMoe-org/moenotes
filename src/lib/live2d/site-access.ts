import type { GameServer } from "@/config/servers";
import { costumeGroupId, isCostumeReleased, type RawCharacterCostume, type RawCharacterCostumeGroup } from "@/lib/characters/data";
import { table } from "@/lib/masterdata/build-core";

const MODEL_ID = /^[a-z0-9_]+$/;

/** MasterCharacterCostume.live2dPath names one exact model, under a group directory. */
export function live2DModelIdFromCostumePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parts = value.split("/").filter(Boolean);
  const id = parts.at(-1) ?? "";
  return MODEL_ID.test(id) ? id : null;
}

/**
 * The Live2D models MasterData can date. `MasterCharacterCostume` lists the equippable costumes only: story-only outfits
 * (school, roomwear, halloween, …) have a model but no costume row and no start time anywhere in MasterData, so they
 * are not hidden for lacking a date, just as the untimed story categories are not. A costume that is listed is gated by
 * its own group's release, and so are its variants (`_low`, glasses, hairdown, …), which extend the same model id.
 */
export interface Live2DReleaseGate {
  /** Equippable-costume model ids whose group is not released (or whose group is missing). */
  readonly blocked: ReadonlySet<string>;
  /** Whether a model id may be shown: only an unreleased equippable costume and its variants are withheld. */
  allows(modelId: string): boolean;
}

export function createLive2DReleaseGate(
  costumes: readonly RawCharacterCostume[],
  groups: readonly RawCharacterCostumeGroup[],
  now: number,
): Live2DReleaseGate {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const blocked = new Set<string>();
  for (const costume of costumes) {
    const id = live2DModelIdFromCostumePath(costume.live2dPath);
    if (!id) continue;
    const group = groupsById.get(costumeGroupId(costume));
    if (group && isCostumeReleased({ startAt: group.startAt ?? "", isInitial: group.isInitial === true }, now)) continue;
    blocked.add(id);
  }
  return {
    blocked,
    allows: (modelId) => ![...blocked].some((id) => modelId === id || modelId.startsWith(`${id}_`)),
  };
}

/**
 * Build-time blocked costume base ids for one region. The browser applies this small list to the static CDN's
 * `models.json` (and its variants), so Live2D model indexes and files never pass through a localhost/Next proxy.
 */
export async function getBlockedLive2DModelIds(server: GameServer, now = Date.now()): Promise<string[]> {
  const [costumes, groups] = await Promise.all([
    table<RawCharacterCostume>("MasterCharacterCostume.json", server),
    table<RawCharacterCostumeGroup>("MasterCharacterCostumeGroup.json", server),
  ]);
  return [...createLive2DReleaseGate(costumes._allData, groups._allData, now).blocked].sort();
}
