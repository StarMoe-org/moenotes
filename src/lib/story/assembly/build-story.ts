import type { StoryMediaMap } from "./types";

export function buildStoryDocument(
  episode: Record<string, unknown> | number,
  mediaMap: StoryMediaMap,
): Record<string, unknown> {
  const advId = typeof episode === "number"
    ? episode
    : typeof episode.advId === "number" ? episode.advId : mediaMap.advId;
  const media = mediaMap.media ?? ({} as StoryMediaMap["media"]);

  const out: Record<string, unknown> = {
    advId,
    episode: "episode.json",
    scene: "scene.json",
    ui: "ui/ui.json",
    models: { ...(mediaMap.storyModels ?? {}) },
    // Verbatim copy from the verified story.json audio map; never synthesize an empty object.
    audio: { ...(mediaMap.audioIndex ?? {}) },
  };
  for (const field of ["frames", "effects", "postEffects", "stills", "talkWindows", "chat", "videos"] as const) {
    out[field] = media[field] ?? null;
  }
  out.crilips = media.crilips ?? null;
  return out;
}
