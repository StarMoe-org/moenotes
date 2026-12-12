import createCache, { type EmotionCache } from "@emotion/cache";

const LAYER = "mui";

export function createLayeredCache(): EmotionCache {
  const cache = createCache({ key: "css" });
  const insert = cache.insert;
  cache.insert = (selector, serialized, sheet, shouldCache) => {
    if (!serialized.styles.startsWith("@layer")) {
      serialized = { ...serialized, styles: `@layer ${LAYER}{${serialized.styles}}` };
    }
    return insert(selector, serialized, sheet, shouldCache);
  };
  return cache;
}

let browserCache: EmotionCache | null = null;

export function getEmotionCache(): EmotionCache {
  if (typeof document === "undefined") return createLayeredCache();
  browserCache ??= createLayeredCache();
  return browserCache;
}
