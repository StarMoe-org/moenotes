export type DeckGrowthAction =
  | "level"
  | "levelCap"
  | "awake"
  | "awakeCap"
  | "rank"
  | "rankCap"
  | "liveSkillLevel"
  | "liveSkillCap"
  | "gekisouSkillLevel"
  | "gekisouSkillCap"
  | "full";

export type DeckGrowthTarget = "step" | "cap" | "full";

export interface DeckGrowthTeamInput {
  readonly members: readonly number[];
  readonly snaps: readonly (number | null)[];
  readonly song?: { readonly musicId: number; readonly difficulty: string } | null;
  readonly aggregateSongs?: readonly { readonly musicId: number; readonly difficulty: string }[];
}

export interface DeckGrowthMetricSnapshot {
  readonly primary: number;
  readonly score: number | null;
  readonly power: number;
  readonly lexVector?: readonly string[];
  readonly orders?: number;
}

export interface DeckGrowthScenario {
  readonly slot: number;
  readonly kind: "member" | "snap";
  readonly cardId: number;
  readonly action: DeckGrowthAction;
  readonly target?: DeckGrowthTarget;
  readonly from: number | null;
  readonly to: number | null;
  readonly after: DeckGrowthMetricSnapshot;
  readonly primaryGain: number;
  readonly scoreGain: number;
  readonly powerGain: number;
}

export interface DeckGrowthCardState {
  readonly slot: number;
  readonly kind: "member" | "snap";
  readonly cardId: number;
  readonly status: "upgradable" | "atCap" | "unknownState";
}

export interface DeckTeamGrowthReport {
  readonly format: "moenotes.deck-growth/1";
  readonly status: "ok" | "invalid" | "incomplete";
  readonly metricKind: string;
  readonly baseline: DeckGrowthMetricSnapshot | null;
  readonly scenarios: readonly DeckGrowthScenario[];
  readonly cards: readonly DeckGrowthCardState[];
  readonly elapsedMs: number;
  readonly message?: string;
}
