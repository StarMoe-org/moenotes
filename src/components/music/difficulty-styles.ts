import { DIFFICULTY_SHORT_LABELS, type MusicDifficulty } from "@/lib/music/difficulty";

export const difficultyStyles: Record<MusicDifficulty, { shortLabel: string; dot: string; labelColor: string }> = {
  easy: { shortLabel: DIFFICULTY_SHORT_LABELS.easy, dot: "bg-cyan-500", labelColor: "text-cyan-800 dark:text-cyan-400" },
  normal: { shortLabel: DIFFICULTY_SHORT_LABELS.normal, dot: "bg-emerald-500", labelColor: "text-emerald-800 dark:text-emerald-400" },
  hard: { shortLabel: DIFFICULTY_SHORT_LABELS.hard, dot: "bg-amber-500", labelColor: "text-amber-800 dark:text-amber-400" },
  expert: { shortLabel: DIFFICULTY_SHORT_LABELS.expert, dot: "bg-rose-500", labelColor: "text-rose-800 dark:text-rose-400" },
};
