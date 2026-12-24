import { storageKeys } from "@/config/storage";
import { safeGetLocalStorage, safeRemoveLocalStorage, safeSetLocalStorage } from "@/lib/storage/safe-storage";

/** The game's live options the player takes, with the game's own defaults and ranges. */
export const LIVE_PLAY_RANGES = {
  noteSpeed: { min: 1, max: 12, step: 0.1, default: 5 },
  timing: { min: -3, max: 3, step: 0.1, default: 0 },
  musicVolume: { min: 0, max: 100, step: 1, default: 100 },
  noteVolume: { min: 0, max: 100, step: 1, default: 70 },
  laneOpacity: { min: 0, max: 100, step: 1, default: 80 },
  backgroundBrightness: { min: 30, max: 100, step: 1, default: 70 },
} as const;

export const LIVE_PLAY_SWITCHES = ["mirror", "fastSlow"] as const;

export type LivePlayRange = keyof typeof LIVE_PLAY_RANGES;
export type LivePlaySwitch = typeof LIVE_PLAY_SWITCHES[number];
export type LivePlaySettings = Record<LivePlayRange, number> & Record<LivePlaySwitch, boolean>;

export const LIVE_PLAY_RANGE_NAMES = Object.keys(LIVE_PLAY_RANGES) as LivePlayRange[];

export const DEFAULT_LIVE_PLAY_SETTINGS: LivePlaySettings = Object.freeze({
  ...(Object.fromEntries(LIVE_PLAY_RANGE_NAMES.map((name) => [name, LIVE_PLAY_RANGES[name].default])) as Record<LivePlayRange, number>),
  mirror: false,
  fastSlow: false,
});

export function parseLivePlaySettings(raw: string | null | undefined): LivePlaySettings {
  const settings = { ...DEFAULT_LIVE_PLAY_SETTINGS };
  if (!raw) return settings;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return settings;
  }
  if (typeof saved !== "object" || saved === null) return settings;
  const values = saved as Record<string, unknown>;
  for (const name of LIVE_PLAY_RANGE_NAMES) {
    const value = values[name];
    const { min, max } = LIVE_PLAY_RANGES[name];
    if (typeof value === "number" && value >= min && value <= max) settings[name] = value;
  }
  for (const name of LIVE_PLAY_SWITCHES) {
    if (typeof values[name] === "boolean") settings[name] = values[name];
  }
  return settings;
}

export function loadLivePlaySettings(): LivePlaySettings {
  return parseLivePlaySettings(safeGetLocalStorage(storageKeys.livePlaySettings));
}

/** Only what differs from the defaults is kept. */
export function saveLivePlaySettings(settings: LivePlaySettings): void {
  const changed = Object.entries(settings).filter(([name, value]) => value !== DEFAULT_LIVE_PLAY_SETTINGS[name as keyof LivePlaySettings]);
  if (changed.length) safeSetLocalStorage(storageKeys.livePlaySettings, JSON.stringify(Object.fromEntries(changed)));
  else safeRemoveLocalStorage(storageKeys.livePlaySettings);
}
