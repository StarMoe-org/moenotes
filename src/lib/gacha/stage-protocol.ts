import type { GachaDrawEntry } from "@/lib/gacha/data";

/**
 * Messages between the simulator and the gacha stage, the game's own gacha animation built for the web and embedded
 * from another origin. The stage knows every card's text, colors and voice, so a request only names the cards.
 */
const PREFIX = "notes-gacha:";
export const MAX_STAGE_CARDS = 10;
/** EX support cards have no gacha animation. */
const UNPLAYABLE_RARITIES = [10];
const PHASES = ["loading", "ready", "intro", "reveal", "complete", "error"] as const;

export type StagePhase = typeof PHASES[number];

export interface StageCard {
  type: "member" | "support";
  id: number;
  isNew: boolean;
  isPickup: boolean;
}

export interface StageRequest {
  id: string;
  gachaId: number;
  playerName: string;
  cards: StageCard[];
}

export type StageMessage =
  | { type: "loader"; progress: number }
  /** `request` is empty before the first request, and in an error of the engine itself. */
  | { type: "state"; request: string; phase: StagePhase; progress: number; revealed: number; total: number; error: string };

/** The stage page's address, or null when none is configured or it is not a plain https (or local http) page. */
export function parseStageUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    return (url.protocol === "https:" || local) && !url.username && !url.password && !url.hash ? url : null;
  } catch {
    return null;
  }
}

/** The cards of a draw for the stage, or null when the stage cannot show it: too many draws, items, EX cards. */
export function stageCards(drawn: readonly GachaDrawEntry[], isNew: readonly boolean[]): StageCard[] | null {
  if (!drawn.length || drawn.length > MAX_STAGE_CARDS) return null;
  const cards: StageCard[] = [];
  for (const [index, entry] of drawn.entries()) {
    if (entry.kind === "item" || UNPLAYABLE_RARITIES.includes(entry.rarity)) return null;
    cards.push({ type: entry.kind, id: entry.id, isNew: isNew[index] === true, isPickup: entry.pickup });
  }
  return cards;
}

export function playMessage(request: StageRequest) {
  return { type: `${PREFIX}play`, request: request.id, gachaId: request.gachaId, playerName: request.playerName, cards: request.cards };
}

export function finishMessage() {
  return { type: `${PREFIX}finish` };
}

export function muteMessage(muted: boolean) {
  return { type: `${PREFIX}mute`, muted };
}

function ratio(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? Math.min(value, MAX_STAGE_CARDS) : 0;
}

export function readStageMessage(data: unknown): StageMessage | null {
  if (!data || typeof data !== "object") return null;
  const message = data as Record<string, unknown>;
  if (message.v !== 1) return null;
  if (message.type === `${PREFIX}loader`) return { type: "loader", progress: ratio(message.progress) };
  if (message.type !== `${PREFIX}state`) return null;
  const phase = PHASES.find((name) => name === message.phase);
  if (!phase) return null;
  return {
    type: "state",
    request: typeof message.request === "string" ? message.request : "",
    phase,
    progress: ratio(message.progress),
    revealed: count(message.revealed),
    total: count(message.total),
    error: typeof message.error === "string" ? message.error.slice(0, 300) : "",
  };
}
