import type { AppLocale } from "@/config/locales";
import type { ArenaRankStepViewModel } from "@/lib/arena/data";
import { getImageAssetUrl } from "@/lib/assets/url";

const ARENA_RANK_MEDAL_SLUGS: Readonly<Record<number, string>> = {
  1: "beginner",
  2: "bronze",
  3: "silver",
  4: "gold",
  5: "platinum",
  6: "diamond",
  7: "dream",
};

export function getArenaRankMedalUrl(rank: number, locale: AppLocale): string | null {
  const slug = ARENA_RANK_MEDAL_SLUGS[rank];
  if (!slug) return null;
  return getImageAssetUrl(`Effect/GekisouArena/Texture/Medal/rank_${slug}`, locale);
}

/** The arena rank step for `lp`, matching the game client's highest threshold at or below it. */
export function resolveArenaRankByLp(
  ranks: readonly ArenaRankStepViewModel[],
  lp: number,
): ArenaRankStepViewModel | null {
  if (!Number.isFinite(lp)) return null;
  let match: ArenaRankStepViewModel | null = null;
  for (const step of ranks) {
    if (!Number.isFinite(step.lp) || step.lp > lp) continue;
    if (
      !match
      || step.lp > match.lp
      || (step.lp === match.lp && (step.rank > match.rank || (step.rank === match.rank && step.division > match.division)))
    ) {
      match = step;
    }
  }
  return match;
}
