export type Row = Record<string, unknown>;
export interface ColumnarTable { columns: string[]; rows: unknown[][] }
export interface DeckNoteInput {
  judgementAreaOffsetType: number;
  lane: number;
  width: number;
  direction: number;
  ease: number;
  easeRight: number;
  lines: number[];
}
export interface DeckChart {
  scoreId: number;
  durationMs?: number;
  notes: { id: number[]; op: number[]; judgementType: number[]; timeMs: number[] };
  inputs?: DeckNoteInput[];
  enumeration?: { op: number[]; judgementType: number[]; timeMs: number[] };
  skillEvents: { timeMs: number[] };
  fevers: { startMs: number[]; endMs: number[] };
}
export interface DeckData {
  format: "nnnotes.deck-data/1";
  provenance: { region: string; deck: { commit: string }; replay: { musicLengthsMs: Record<string, number> } };
  master: Record<string, ColumnarTable>;
  charts: DeckChart[];
}

export function table(data: DeckData, name: string, required: string[] = []): Row[] {
  const t = data.master[name];
  if (!t || !Array.isArray(t.columns) || !Array.isArray(t.rows) || new Set(t.columns).size !== t.columns.length
    || required.some(key => !t.columns.includes("_" + key))) throw new Error("deck-table:" + name);
  return t.rows.map(row => {
    if (!Array.isArray(row) || row.length !== t.columns.length) throw new Error("deck-row:" + name);
    return Object.fromEntries(t.columns.map((key, i) => [key.replace(/^_/, ""), row[i]]));
  });
}

export function optionalTable(data: DeckData, name: string, required: string[] = []): Row[] {
  return data.master[name] === undefined ? [] : table(data, name, required);
}
