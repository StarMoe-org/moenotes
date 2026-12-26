import type { MusicDifficulty } from "@/lib/music/difficulty";

/** One chosen arena song; the arena controls' entry type has the same shape. */
export interface ArenaPoolEntry {
  musicId: number;
  difficulty: MusicDifficulty;
}

/**
 * Replace the part of the pool the current filter shows, keeping the entries it hides (another band, rule, mode or
 * goal). A picker confirm, a fill or a removal only ever sees the visible entries, so replacing the whole pool there
 * would silently drop the hidden ones. An empty edit clears the pool.
 */
export function mergeArenaPool(
  next: readonly ArenaPoolEntry[],
  previous: readonly ArenaPoolEntry[],
  visible: readonly ArenaPoolEntry[],
): ArenaPoolEntry[] {
  if (next.length === 0) return [];
  const shown = new Set(visible.map((entry) => entry.musicId));
  return [...next, ...previous.filter((entry) => !shown.has(entry.musicId))];
}
