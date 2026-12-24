"use client";

import { useMemo, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import LimitedChip from "@/components/gacha/LimitedChip";
import BannerImage from "@/components/shared/BannerImage";
import { FilterButton } from "@/components/shared/BaseFilters";
import { Icon } from "@/components/shared/icons";
import Modal from "@/components/shared/Modal";
import ScheduleBadge from "@/components/shared/ScheduleBadge";
import { getImageAssetUrl } from "@/lib/assets/url";
import type { GachaCategory } from "@/lib/gacha/data";
import type { SimulatorGacha } from "@/lib/gacha/simulator";
import { formatScheduleRange } from "@/lib/schedule";
import { useDisplayTimeZone } from "@/lib/schedule/use-display-time-zone";
import { useNow } from "@/lib/schedule/use-now";

interface Props {
  locale: AppLocale;
  open: boolean;
  gachas: readonly SimulatorGacha[];
  currentId: number;
  onClose: () => void;
  onSelect: (gachaId: number) => void;
}

const CATEGORIES: GachaCategory[] = ["stars", "ticket", "ad", "pass", "bonus", "other"];

export default function GachaPickerDialog({ locale, open, gachas, currentId, onClose, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GachaCategory | null>(null);
  const now = useNow();
  const timeZone = useDisplayTimeZone();
  const categories = useMemo(() => CATEGORIES.filter((name) => gachas.some((gacha) => gacha.category === name)), [gachas]);
  const needle = query.trim().toLocaleLowerCase();
  const shown = gachas.filter((gacha) => (!category || gacha.category === category) && (!needle || gacha.searchText.includes(needle) || `#${gacha.id}` === needle));

  return (
    <Modal isOpen={open} onClose={onClose} title={t(locale, "gachaSimulator.chooseGacha")} closeLabel={t(locale, "actions.close")} size="xl">
      <div className="space-y-2">
        <SearchField locale={locale} value={query} onChange={setQuery} placeholder={t(locale, "gacha.searchPlaceholder")} />
        {categories.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t(locale, "gacha.category")}>
            <FilterButton active={category === null} onClick={() => setCategory(null)}>{t(locale, "search.kinds.all")}</FilterButton>
            {categories.map((name) => (
              <FilterButton key={name} active={category === name} onClick={() => setCategory(name)}>{t(locale, `gacha.categories.${name}`)}</FilterButton>
            ))}
          </div>
        )}
        {shown.length === 0 ? (
          <p className="p-4 text-center text-label text-muted">{t(locale, "gachaSimulator.noMatches")}</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-2">
            {shown.map((gacha) => (
              <li key={gacha.id} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={gacha.id === currentId}
                  onClick={() => { onSelect(gacha.id); onClose(); }}
                  className={`list-card flex h-full w-full flex-col overflow-hidden text-left hover:bg-subtle ${gacha.id === currentId ? "ring-2 ring-primary" : ""}`}
                >
                  <span className="relative block w-full border-b border-divider">
                    <BannerImage src={getImageAssetUrl(gacha.bannerPath, locale)} alt="" fallback={gacha.name} />
                    <span className="absolute left-2 top-2 flex flex-wrap gap-1.5">
                      <ScheduleBadge locale={locale} startAt={gacha.startAt} endAt={gacha.endAt} now={now} />
                      {gacha.isLimited && <LimitedChip locale={locale} />}
                    </span>
                  </span>
                  <span className="block min-w-0 p-2">
                    <span className="line-clamp-2 text-label text-ink">{gacha.name}</span>
                    <span className="mt-1 block text-caption tabular-nums text-muted">{formatScheduleRange(gacha.startAt, gacha.endAt, locale, timeZone) || t(locale, "gacha.alwaysOpen")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

export function SearchField({ locale, value, onChange, placeholder }: { locale: AppLocale; value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="relative block min-w-0 flex-1 basis-48">
      <span className="sr-only">{t(locale, "filter.search")}</span>
      <Icon name="search" className="pointer-events-none absolute inset-y-0 left-2 my-auto h-4 w-4 text-muted" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="text-field h-10 pl-8" />
    </label>
  );
}
