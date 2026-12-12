import { colorSchemes } from "@/lib/theme/palette";
import type { ColorSchemes } from "@/lib/theme/roles";

export const ACCENT_CACHE_VERSION = 5;

export interface AccentCache extends ColorSchemes {
  version: typeof ACCENT_CACHE_VERSION;
  color: string;
}

export function accentCache(hex: string): AccentCache | null {
  const schemes = colorSchemes(hex);
  return schemes ? { version: ACCENT_CACHE_VERSION, color: hex, ...schemes } : null;
}

export { contrastRatio } from "@/lib/theme/roles";
