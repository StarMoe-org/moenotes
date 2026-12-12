import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { MusicViewModel } from "@/lib/music/data";
import { MUSIC_DIFFICULTIES, DIFFICULTY_SHORT_LABELS } from "@/lib/music/difficulty";
import { difficultyStyles } from "./difficulty-styles";

export default function SongLevels({ song, locale }: { song: MusicViewModel; locale: AppLocale }) {
  return (
    <span className="@container grid grid-cols-4 divide-x divide-divider text-center tabular-nums">
      {MUSIC_DIFFICULTIES.map((difficulty) => {
        const chart = song.difficulties.find((entry) => entry.difficulty === difficulty);
        const label = t(locale, `music.difficultyLevels.${difficulty}`);
        return (
          <span key={difficulty} title={label} className="flex flex-col items-center justify-center gap-x-1 @min-[240px]:flex-row @min-[240px]:items-baseline">
            <span className={`text-caption ${difficultyStyles[difficulty].labelColor}`} aria-hidden="true">{DIFFICULTY_SHORT_LABELS[difficulty]}</span>
            <span className="sr-only">{label} </span>
            <span className="text-caption">{chart?.displayLevel ?? "—"}</span>
          </span>
        );
      })}
    </span>
  );
}
