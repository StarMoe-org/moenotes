"use client";

import { CacheProvider } from "@emotion/react";
import { useServerInsertedHTML } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AppTheme } from "@/components/AppTheme";
import { createLayeredCache, getEmotionCache } from "@/lib/theme/emotion-cache";

export default function ThemeRegistry({ children }: { children: ReactNode }) {
  const [registry] = useState(() => {
    if (typeof document !== "undefined") {
      return { cache: getEmotionCache(), flush: () => [] as string[] };
    }
    const cache = createLayeredCache();
    cache.compat = true;
    const prevInsert = cache.insert;
    let inserted: string[] = [];
    cache.insert = (...args) => {
      const serialized = args[1];
      if (cache.inserted[serialized.name] === undefined) {
        inserted.push(serialized.name);
      }
      return prevInsert(...args);
    };
    const flush = () => {
      const names = inserted;
      inserted = [];
      return names;
    };
    return { cache, flush };
  });

  useServerInsertedHTML(() => {
    const names = registry.flush();
    if (names.length === 0) return null;
    let styles = "";
    for (const name of names) {
      const raw = registry.cache.inserted[name];
      if (typeof raw === "string") styles += raw;
    }
    return (
      <style
        key={registry.cache.key}
        data-emotion={`${registry.cache.key} ${names.join(" ")}`}
        dangerouslySetInnerHTML={{ __html: styles }}
      />
    );
  });

  return (
    <CacheProvider value={registry.cache}>
      <AppTheme>{children}</AppTheme>
    </CacheProvider>
  );
}
