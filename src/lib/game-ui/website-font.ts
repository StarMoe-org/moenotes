import { UIPack } from "ournotes-player/ui";

/** Keep the source prefab pack unchanged while selecting the website font stack for Canvas text. */
export function withWebsiteUiFont(pack: UIPack, fontFamily = "sans-serif"): UIPack {
  const derived = pack.clone();
  derived.browserFontFamily = fontFamily;
  return derived;
}
