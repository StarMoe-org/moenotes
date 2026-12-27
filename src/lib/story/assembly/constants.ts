import type { StoryLanguageCode } from "./types";

export const STORY_MEDIA_MAP_FORMAT = "moenotes.story-media-map/1" as const;
export const ADV_FIELD_MAP_FORMAT = "moenotes.adv-field-map/1" as const;
export const STORY_MANIFEST_FORMAT = "ournotes.story-manifest/2" as const;
export const STORY_LANGUAGE_FORMAT = "ournotes.story-language/1" as const;

export const STORY_LANGUAGE_CODES = ["ja", "en", "zh-Hant", "zh-Hans", "ko"] as const satisfies readonly StoryLanguageCode[];

export interface StoryLanguageDefinition {
  locale: StoryLanguageCode;
  mode: number;
  field: string;
  lineSpacing: number;
  fonts: "open";
}

export const STORY_LANGUAGE_DEFINITIONS: readonly StoryLanguageDefinition[] = [
  { locale: "ja", mode: 0, field: "japanese", lineSpacing: 0, fonts: "open" },
  { locale: "en", mode: 1, field: "english", lineSpacing: -100, fonts: "open" },
  { locale: "zh-Hant", mode: 2, field: "traditionalChinese", lineSpacing: 5, fonts: "open" },
  { locale: "zh-Hans", mode: 3, field: "simplifiedChinese", lineSpacing: 5, fonts: "open" },
  { locale: "ko", mode: 4, field: "korean", lineSpacing: 5, fonts: "open" },
];

export const LANGUAGE_FIELD_BY_CODE: Record<StoryLanguageCode, string> = {
  ja: "japanese",
  en: "english",
  "zh-Hant": "traditionalChinese",
  "zh-Hans": "simplifiedChinese",
  ko: "korean",
};

/** episode.text column name for a story language code. */
export const TEXT_COLUMN_BY_LANGUAGE: Record<StoryLanguageCode, string> = LANGUAGE_FIELD_BY_CODE;

/** -Text raw row key for a story language code. */
export const TEXT_ROW_KEY_BY_LANGUAGE: Record<StoryLanguageCode, string> = {
  ja: "_japanese",
  en: "_english",
  "zh-Hant": "_traditionalChinese",
  "zh-Hans": "_simplifiedChinese",
  ko: "_korean",
};

export const DYNAMIC_ASSEMBLED_FILES: readonly string[] = [
  "episode.json",
  "story.json",
  "scene.json",
  "ui/ui.json",
  "ui/languages.json",
];

export const STORY_MEDIA_PATH_FIELDS = [
  "frames",
  "effects",
  "postEffects",
  "stills",
  "talkWindows",
  "chat",
  "videos",
  "crilips",
] as const;

export function isStoryLanguageCode(value: unknown): value is StoryLanguageCode {
  return typeof value === "string" && (STORY_LANGUAGE_CODES as readonly string[]).includes(value);
}

export function buildLanguagePayload(language: StoryLanguageCode, fonts: "open" | "game" = "open") {
  const def = STORY_LANGUAGE_DEFINITIONS.find((item) => item.locale === language);
  if (!def) throw new Error(`Unknown story language: ${language}`);
  return {
    format: STORY_LANGUAGE_FORMAT,
    language: def.locale,
    mode: def.mode,
    field: def.field,
    lineSpacing: def.lineSpacing,
    fonts,
    roles: {} as Record<string, unknown>,
  };
}
