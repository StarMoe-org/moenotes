import { assetConfig } from "@/config/assets";
import type { AppLocale } from "@/config/locales";
import { localizePath } from "@/i18n/routing";
import type { ChartPreviewTarget } from "@/lib/music/chart-preview";
import { isMusicDifficulty, type MusicDifficulty } from "@/lib/music/difficulty";
import type { LivePlaySettings } from "@/lib/music/live-play-settings";
import { getRoutePathById } from "@/lib/route/registry";

/** Messages of the NotesSL web build, which runs in an iframe; see docs/live-play.md. */
const PREFIX = "notes-sl:";

export const LIVE_PLAYER_PHASES = ["booting", "ready", "loading", "playing", "error"] as const;
export type LivePlayerPhase = typeof LIVE_PLAYER_PHASES[number];

export const LIVE_JUDGEMENTS = ["just", "perfect", "great", "good", "bad", "miss"] as const;
export type LiveJudgement = typeof LIVE_JUDGEMENTS[number];

export interface LiveResult {
  musicId: number;
  difficulty: MusicDifficulty;
  auto: boolean;
  /** Played to the song's end. */
  finished: boolean;
  score: number;
  rank: string;
  maxCombo: number;
  judgements: Record<LiveJudgement, number>;
  fast: number;
  late: number;
  fullCombo: boolean;
  allPerfect: boolean;
}

export type LivePlayerEvent =
  | { kind: "loader"; progress: number }
  | { kind: "state"; phase: LivePlayerPhase; progress: number; error: string }
  /** Whether the browser lets the player sound; if not, the song waits for a touch inside the player. */
  | { kind: "audio"; running: boolean }
  | { kind: "result"; result: LiveResult }
  /** One command was not carried out; `engine` is an error the player usually survives. */
  | { kind: "rejected"; code: string; message: string };

export type LivePlayerCommand =
  | { type: "play"; musicId: number; difficulty: MusicDifficulty; auto: boolean; settings: LivePlaySettings }
  | { type: "pause" }
  | { type: "exit" };

export function toLivePlayerMessage(command: LivePlayerCommand): Record<string, unknown> {
  if (command.type !== "play") return { type: PREFIX + command.type };
  const { musicId, difficulty, auto, settings } = command;
  return { type: `${PREFIX}play`, music: musicId, difficulty, auto, settings };
}

/** Reads a message of the player; null for anything else. */
export function parseLivePlayerMessage(data: unknown): LivePlayerEvent | null {
  if (!isRecord(data) || typeof data.type !== "string" || !data.type.startsWith(PREFIX)) return null;
  switch (data.type.slice(PREFIX.length)) {
    case "loader":
      return { kind: "loader", progress: fraction(data.progress) };
    case "state": {
      const phase = LIVE_PLAYER_PHASES.find((entry) => entry === data.phase);
      return phase ? { kind: "state", phase, progress: fraction(data.progress), error: text(data.error) } : null;
    }
    case "audio":
      return { kind: "audio", running: data.running === true };
    case "result": {
      const result = parseResult(data);
      return result && { kind: "result", result };
    }
    case "error":
      return { kind: "rejected", code: text(data.code), message: text(data.message) };
    default:
      return null;
  }
}

function parseResult(data: Record<string, unknown>): LiveResult | null {
  if (!isMusicDifficulty(data.difficulty)) return null;
  const counts = isRecord(data.judgements) ? data.judgements : {};
  return {
    musicId: count(data.music),
    difficulty: data.difficulty,
    auto: data.auto === true,
    finished: data.finished === true,
    score: count(data.score),
    rank: text(data.rank),
    maxCombo: count(data.maxCombo),
    judgements: Object.fromEntries(LIVE_JUDGEMENTS.map((name) => [name, count(counts[name])])) as Record<LiveJudgement, number>,
    fast: count(data.fast),
    late: count(data.late),
    fullCombo: data.fullCombo === true,
    allPerfect: data.allPerfect === true,
  };
}

/** The player's page. The game has five languages; the others read English, as its texts do elsewhere on this site. */
export function getLivePlayerUrl(locale: AppLocale): string {
  const { site, assets } = assetConfig.livePlayer;
  return `${site}/index.html?${new URLSearchParams({ assets, charts: assetConfig.chartSite, lang: gameLanguage(locale) })}`;
}

function gameLanguage(locale: AppLocale): string {
  if (locale === "zh-CN") return "zh-Hans";
  if (locale === "zh-TW") return "zh-Hant";
  const language = locale.slice(0, 2);
  return language === "ja" || language === "ko" ? language : "en";
}

/** The page that plays a chart, optionally opened on one (`?music=<id>&difficulty=<d>`). */
export function getLivePlayHref(locale: AppLocale, target?: ChartPreviewTarget): string {
  const path = localizePath(getRoutePathById("live-play"), locale);
  if (!target) return path;
  return `${path}?${new URLSearchParams({ music: String(target.musicId), difficulty: target.difficulty })}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function fraction(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
