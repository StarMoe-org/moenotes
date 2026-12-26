import { LANGUAGE_FIELD_BY_CODE, STORY_LANGUAGE_CODES, TEXT_ROW_KEY_BY_LANGUAGE } from "./constants";
import { DEFAULT_ADV_FIELD_MAP } from "./field-map";
import type { AdvFieldMap, ScriptTableRows, ScriptTablesBundle, StoryLanguageCode, StoryMediaMap } from "./types";

export interface BuildEpisodeOptions {
  advFieldMap?: AdvFieldMap;
  titlesByLang?: Partial<Record<StoryLanguageCode, string>>;
  title?: Record<string, string> | null;
  fallbackMasterText?: Record<string, Partial<Record<string, string>>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function extractTableRows(table: ScriptTableRows | unknown): Record<string, unknown>[] {
  if (Array.isArray(table)) {
    return table.filter((row): row is Record<string, unknown> => isRecord(row));
  }
  if (isRecord(table)) {
    const rows = table._allData ?? table.allData;
    if (Array.isArray(rows)) return rows.filter((row): row is Record<string, unknown> => isRecord(row));
  }
  return [];
}

/** Exact mirror of C# AdvStory.Default: drops null/false/""/numeric 0/empty list, keeps {}. */
export function isDefaultValue(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return true;
  if (typeof value === "string") return value.length === 0;
  if (typeof value === "number") return value === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

export function isTruthyValue(value: unknown): boolean {
  if (isDefaultValue(value)) return false;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) out[key] = cloneValue(child);
    return out;
  }
  return value;
}

function rowIdOf(row: Record<string, unknown>): string | null {
  const id = row._id ?? row.id ?? row.Id;
  return id === null || id === undefined ? null : String(id);
}

function indexByRowId(rows: Record<string, unknown>[]): Record<string, Record<string, unknown>> {
  const index: Record<string, Record<string, unknown>> = {};
  for (const row of rows) {
    const id = rowIdOf(row);
    if (id !== null) index[id] = cloneValue(row) as Record<string, unknown>;
  }
  return index;
}

function textCell(row: Record<string, unknown>, lang: StoryLanguageCode): string {
  const rawKey = TEXT_ROW_KEY_BY_LANGUAGE[lang];
  const field = LANGUAGE_FIELD_BY_CODE[lang];
  const value = row[rawKey] ?? row[field] ?? row[rawKey.slice(1)];
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

function buildTitle(titlesByLang: Partial<Record<StoryLanguageCode, string>> | undefined): Record<string, string> | null {
  if (!titlesByLang) return null;
  const out: Record<string, string> = {};
  let any = false;
  for (const lang of STORY_LANGUAGE_CODES) {
    const value = titlesByLang[lang];
    const text = typeof value === "string" ? value : "";
    if (text) any = true;
    out[LANGUAGE_FIELD_BY_CODE[lang]] = text;
  }
  return any ? out : null;
}

export function buildEpisodeDocument(
  tables: ScriptTablesBundle,
  mediaMap: StoryMediaMap,
  options: BuildEpisodeOptions = {},
): Record<string, unknown> {
  const fieldMap: AdvFieldMap = options.advFieldMap ?? DEFAULT_ADV_FIELD_MAP;
  const lookup: Record<string, string> = {};
  for (const [textKey, playerKey] of Object.entries(fieldMap.textAssetToPlayer)) {
    lookup[textKey] = playerKey;
    if (textKey.startsWith("_")) lookup[textKey.slice(1)] = playerKey;
    lookup[playerKey] = playerKey;
  }

  const tableAliases = tables as unknown as Record<string, ScriptTableRows | undefined>;
  const soundTable = tables.sound ?? tableAliases.sounds;
  const cueTable = tables.soundCueSheet ?? tableAliases.cuesheets ?? tableAliases.cueSheets;
  const videoTable = tables.video ?? tableAliases.videos;
  const soundRows = extractTableRows(soundTable);
  const soundIndex = indexByRowId(soundRows);

  const commands: Record<string, unknown>[] = [];
  for (const row of extractTableRows(tables.episode)) {
    const rawIndex = row._index ?? row.index ?? row.Index;
    const rawCommand = row._command ?? row.command ?? row.Command;
    const commandNumber = typeof rawCommand === "number" ? rawCommand : Number(rawCommand);
    const cmd = fieldMap.commands[String(commandNumber)] ?? fieldMap.commands[String(rawCommand)] ?? `Cmd${String(rawCommand)}`;
    const item: Record<string, unknown> = {
      i: typeof rawIndex === "number" ? rawIndex : Number(rawIndex),
      cmd,
      raw: typeof rawCommand === "number" ? rawCommand : commandNumber,
    };

    for (const [key, value] of Object.entries(row)) {
      const playerKey = lookup[key];
      if (!playerKey || playerKey === "Index" || playerKey === "Command" || playerKey === "lines") continue;
      if (isDefaultValue(value)) continue;
      item[playerKey] = cloneValue(value);
    }

    const voiceIds = item.VoiceIDs;
    if (isTruthyValue(voiceIds) && Array.isArray(voiceIds)) {
      const cues: unknown[] = [];
      for (const voiceId of voiceIds) {
        const sound = soundIndex[String(voiceId)];
        if (sound !== undefined) cues.push(cloneValue(sound._cueName ?? sound.cueName ?? null));
      }
      item.voiceCues = cues;
    }
    commands.push(item);
  }

  const text: Record<string, Record<string, string>> = {};
  for (const row of extractTableRows(tables.text)) {
    const id = rowIdOf(row);
    if (id === null) continue;
    const fallback = options.fallbackMasterText?.[id];
    const entry: Record<string, string> = {};
    for (const lang of STORY_LANGUAGE_CODES) {
      const field = LANGUAGE_FIELD_BY_CODE[lang];
      let cell = textCell(row, lang);
      if (!cell && fallback) {
        const fb = fallback[field] ?? fallback[lang];
        if (typeof fb === "string" && fb) cell = fb;
      }
      entry[field] = cell;
    }
    text[id] = entry;
  }

  const master: Record<string, unknown> = isRecord(mediaMap.master) ? cloneValue(mediaMap.master) as Record<string, unknown> : {};
  if (master._id === undefined || master._id === null) master._id = mediaMap.advId;
  if (typeof master._advEpisodeAsset !== "string" || !master._advEpisodeAsset) master._advEpisodeAsset = mediaMap.asset;
  master._titleTextId = String(master._titleTextId ?? master._titleTextID ?? "0");
  master._playbackMode = mediaMap.playbackMode;

  const title = options.title !== undefined ? options.title : buildTitle(options.titlesByLang);

  return {
    advId: mediaMap.advId,
    asset: mediaMap.asset,
    commandCount: commands.length,
    commands,
    text,
    sounds: soundIndex,
    cuesheets: indexByRowId(extractTableRows(cueTable)),
    videos: indexByRowId(extractTableRows(videoTable)),
    resources: cloneValue(mediaMap.resources ?? []),
    master,
    title,
  };
}
