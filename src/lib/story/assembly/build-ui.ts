import { buildLanguagePayload } from "./constants";
import type { StoryLanguageCode } from "./types";

export function buildUiDocument(
  uiBase: Record<string, unknown>,
  chatStatusTexts?: Record<string, string> | null,
): Record<string, unknown> {
  const out = structuredClone(uiBase);
  out.chatStatusTexts = structuredClone(chatStatusTexts ?? {});
  return out;
}

export function buildLanguageDocument(language: StoryLanguageCode): Record<string, unknown> {
  return { ...buildLanguagePayload(language) };
}
