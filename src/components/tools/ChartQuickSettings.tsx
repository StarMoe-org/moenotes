"use client";

import { useEffect, useRef, useState } from "react";
import type { ChartPlayer, LiveOptionItem, LiveSettingValue } from "ournotes-player";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";

const QUICK_OPTIONS = ["MirrorChart", "NoteSpeed", "LaneOpacity", "SlideOpacity", "GuideOpacity"] as const;
type QuickOption = typeof QUICK_OPTIONS[number];
const APPLY_DELAY_MS = 350;

export default function ChartQuickSettings({ locale, player }: { locale: AppLocale; player: ChartPlayer }) {
  const [items, setItems] = useState<LiveOptionItem[]>(() => offeredItems(player));
  const [draft, setDraft] = useState<Partial<Record<QuickOption, LiveSettingValue>>>({});
  const [busy, setBusy] = useState(false);
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    const refresh = () => {
      setItems(offeredItems(player));
      setDraft({});
    };
    refresh();
    player.addEventListener("settingschange", refresh);
    player.addEventListener("ready", refresh);
    const pending = timers.current;
    return () => {
      player.removeEventListener("settingschange", refresh);
      player.removeEventListener("ready", refresh);
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, [player]);

  const apply = (name: QuickOption, value: LiveSettingValue, delay = 0) => {
    setDraft((current) => ({ ...current, [name]: value }));
    window.clearTimeout(timers.current.get(name));
    timers.current.set(name, window.setTimeout(() => {
      timers.current.delete(name);
      if (player.disposed) return;
      setBusy(true);
      player.setSettings({ [name]: value })
        .catch(() => setItems(offeredItems(player)))
        .finally(() => {
          setBusy(false);
          setDraft((current) => {
            const next = { ...current };
            delete next[name];
            return next;
          });
        });
    }, delay));
  };

  if (!items.length) return null;
  return (
    <div className="paper flex flex-wrap items-end gap-x-4 gap-y-2 p-2 sm:px-4" aria-busy={busy}>
      <p className="w-full text-caption text-muted">{t(locale, "chartPreview3d.quick.title")}</p>
      {items.map((item) => {
        const name = item.name as QuickOption;
        const value = draft[name] ?? item.value;
        const label = t(locale, `chartPreview3d.quick.options.${name}`);
        if (item.type === "bool") {
          return (
            <label key={name} className="inline-flex cursor-pointer items-center gap-2 text-label text-ink">
              <input type="checkbox" className="checkbox" checked={value === true} onChange={(event) => apply(name, event.target.checked)} />
              {label}
            </label>
          );
        }
        const [min, max] = item.range ?? [0, 100];
        const step = item.type === "float" ? 0.1 : 1;
        const number = typeof value === "number" ? value : Number(value) || min;
        const shown = item.type === "float" ? number.toFixed(2) : `${Math.round(number)}%`;
        return (
          <label key={name} className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-caption text-muted">
            <span className="flex justify-between gap-3"><span>{label}</span><span className="font-mono text-ink">{shown}</span></span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={number}
              onChange={(event) => {
                const next = Number(event.target.value);
                apply(name, item.type === "float" ? Math.round(next * 100) / 100 : Math.round(next), APPLY_DELAY_MS);
              }}
              className="range w-full"
              style={{ "--range-progress": `${max > min ? ((number - min) / (max - min)) * 100 : 0}%` } as React.CSSProperties}
            />
          </label>
        );
      })}
      <button
        type="button"
        onClick={() => {
          const defaults = Object.fromEntries(items.map((item) => [item.name, item.default]));
          setBusy(true);
          void player.setSettings(defaults).catch(() => undefined).finally(() => setBusy(false));
        }}
        className="button button-outline button-small"
      >
        {t(locale, "chartPreview3d.quick.reset")}
      </button>
    </div>
  );
}

function offeredItems(player: ChartPlayer): LiveOptionItem[] {
  if (player.disposed || !player.session) return [];
  const items = player.optionItems();
  return QUICK_OPTIONS.flatMap((name) => {
    const item = items.find((entry) => entry.name === name);
    return item && item.offered && !item.hidden ? [item] : [];
  });
}
