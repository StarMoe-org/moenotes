"use client";

import { useEffect, useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import ChartPicker from "@/components/tools/ChartPicker";
import LiveStage from "@/components/tools/LiveStage";
import type { MusicViewModel } from "@/lib/music/data";
import { getLivePlayHref, LIVE_JUDGEMENTS, type LiveResult } from "@/lib/music/live-player";
import {
  DEFAULT_LIVE_PLAY_SETTINGS,
  LIVE_PLAY_RANGES,
  LIVE_PLAY_RANGE_NAMES,
  LIVE_PLAY_SWITCHES,
  loadLivePlaySettings,
  saveLivePlaySettings,
  type LivePlayRange,
  type LivePlaySettings,
} from "@/lib/music/live-play-settings";
import type { ServerFaceted } from "@/lib/servers/facets";

interface Props {
  locale: AppLocale;
  songs: ServerFaceted<MusicViewModel>[];
}

export default function LivePlayTool({ locale, songs }: Props) {
  const [settings, setSettings] = useState<LivePlaySettings>(DEFAULT_LIVE_PLAY_SETTINGS);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LiveResult | null>(null);

  useEffect(() => setSettings(loadLivePlaySettings()), []);

  const change = (next: LivePlaySettings) => {
    setSettings(next);
    saveLivePlaySettings(next);
  };

  return (
    <ChartPicker locale={locale} songs={songs} getHref={getLivePlayHref} disabled={busy}>
      {(song, difficulty) => (
        <>
          <LiveStage
            locale={locale}
            song={song}
            difficulty={difficulty}
            auto={auto}
            settings={settings}
            onBusy={setBusy}
            onResult={setResult}
          />
          {result && <ResultPanel locale={locale} result={result} />}
          <SettingsPanel locale={locale} settings={settings} disabled={busy} onChange={change} auto={auto} onAuto={setAuto} />
        </>
      )}
    </ChartPicker>
  );
}

function ResultPanel({ locale, result }: { locale: AppLocale; result: LiveResult }) {
  const number = (value: number) => value.toLocaleString(locale);
  const cells: Array<[string, string]> = [
    [t(locale, "livePlay.result.score"), number(result.score)],
    [t(locale, "livePlay.result.maxCombo"), number(result.maxCombo)],
    ...LIVE_JUDGEMENTS.map((name): [string, string] => [name.toUpperCase(), number(result.judgements[name])]),
    ["FAST", number(result.fast)],
    ["SLOW", number(result.late)],
  ];
  return (
    <section className="paper overflow-hidden" aria-live="polite">
      <h2 className="border-b border-divider px-3 py-2 text-subtitle">
        {t(locale, result.auto ? "livePlay.result.autoTitle" : "livePlay.result.title")} · {result.rank}
      </h2>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 p-3 tabular-nums sm:grid-cols-5">
        {cells.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-caption text-muted">{label}</dt>
            <dd className="text-subtitle text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SettingsPanel({ locale, settings, auto, disabled, onChange, onAuto }: {
  locale: AppLocale;
  settings: LivePlaySettings;
  auto: boolean;
  disabled: boolean;
  onChange: (settings: LivePlaySettings) => void;
  onAuto: (auto: boolean) => void;
}) {
  return (
    <fieldset disabled={disabled} className="paper m-0 flex flex-wrap items-end gap-x-4 gap-y-2 border-0 p-2 sm:px-4">
      <legend className="sr-only">{t(locale, "livePlay.settings.title")}</legend>
      <Checkbox label={t(locale, "livePlay.settings.auto")} checked={auto} onChange={onAuto} />
      {LIVE_PLAY_SWITCHES.map((name) => (
        <Checkbox
          key={name}
          label={t(locale, `livePlay.settings.${name}`)}
          checked={settings[name]}
          onChange={(checked) => onChange({ ...settings, [name]: checked })}
        />
      ))}
      <button type="button" onClick={() => onChange({ ...DEFAULT_LIVE_PLAY_SETTINGS })} className="button button-outline button-small ml-auto">
        {t(locale, "chartPreview3d.quick.reset")}
      </button>
      <div className="grid w-full gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {LIVE_PLAY_RANGE_NAMES.map((name) => (
          <Slider key={name} locale={locale} name={name} value={settings[name]} onChange={(value) => onChange({ ...settings, [name]: value })} />
        ))}
      </div>
    </fieldset>
  );
}

function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-label text-ink">
      <input type="checkbox" className="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function Slider({ locale, name, value, onChange }: { locale: AppLocale; name: LivePlayRange; value: number; onChange: (value: number) => void }) {
  const { min, max, step } = LIVE_PLAY_RANGES[name];
  return (
    <label className="flex min-w-0 flex-col gap-1 text-caption text-muted">
      <span className="flex justify-between gap-3">
        <span>{t(locale, `livePlay.settings.${name}`)}</span>
        <span className="font-mono text-ink">{step < 1 ? value.toFixed(1) : `${value}%`}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Math.round(Number(event.target.value) * 10) / 10)}
        className="range w-full"
        style={{ "--range-progress": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
      />
    </label>
  );
}
