import BandLogo from "@/components/shared/BandLogo";
import type { AppLocale } from "@/config/locales";

interface Props {
  locale: AppLocale;
  title: string;
  name: string;
  color: string;
  rarity: string;
  icon: string | null | undefined;
  bandId: number;
  bandName: string;
}

export default function CardCaption({ locale, title, name, color, rarity, icon, bandId, bandName }: Props) {
  return (
    <div className="flex min-w-0 flex-1 flex-col px-2 py-1.5 sm:px-3">
      <h3 className="line-clamp-2 text-label [overflow-wrap:anywhere]" title={title}>{title}</h3>
      <p className="flex min-w-0 items-center gap-1.5 text-caption text-muted">
        <span className="size-2 shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
        <span className="truncate" title={name}>{name}</span>
      </p>
      <div className="mt-auto flex items-center justify-between gap-1 pt-1">
        {icon ? <img className="h-4 w-auto max-w-[42%] object-contain" src={icon} alt={rarity} /> : <span className="text-caption text-primary">{rarity}</span>}
        <BandLogo bandId={bandId} bandName={bandName} locale={locale} />
      </div>
    </div>
  );
}
