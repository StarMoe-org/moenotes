import { assetConfig } from "@/config/assets";
import { fetchPastEdgeCache } from "@/lib/cache/edge-retry";
import type {
  SlidePuzzleIndexItem,
  SlidePuzzleMeta,
  SlidePuzzleSolution,
  SlidePuzzleStep,
} from "./types";

let indexCache: Promise<SlidePuzzleIndexItem[]> | null = null;
let indexCacheFailedAt = 0;
const INDEX_RETRY_BACKOFF_MS = 30_000;
const solutionCache = new Map<string, Promise<SlidePuzzleSolution | null>>();

async function fetchPuzzleText(path: string): Promise<string> {
  const base = assetConfig.slidePuzzle.site.replace(/\/+$/, "");
  if (!base) throw new Error("Slide puzzle site is not configured");
  const url = `${base}/${path.replace(/^\/+/, "")}`;
  const res = await fetchPastEdgeCache(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  return res.text();
}

export function fetchPuzzleIndex(options?: { force?: boolean }): Promise<SlidePuzzleIndexItem[]> {
  // Keep a failed load cached for a short backoff window so Strict Mode remounts never re-fire a 404 storm;
  // explicit user retries pass `force: true`.
  if (indexCache && !options?.force) {
    if (!indexCacheFailedAt || Date.now() - indexCacheFailedAt < INDEX_RETRY_BACKOFF_MS) return indexCache;
  }

  indexCacheFailedAt = 0;
  const promise = fetchPuzzleText("index.jsonl")
    .then((text) => {
      const lines = text.trim().split("\n");
      const items: SlidePuzzleIndexItem[] = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as SlidePuzzleIndexItem;
          if (typeof parsed.musicId === "number" && typeof parsed.grid === "number") {
            items.push(parsed);
          }
        } catch {
          // ignore malformed lines
        }
      }
      return items;
    })
    .catch((err) => {
      indexCacheFailedAt = Date.now();
      throw err;
    });

  indexCache = promise;
  return promise;
}

export function fetchPuzzleSolution(musicId: number, grid: number): Promise<SlidePuzzleSolution | null> {
  const cacheKey = `${musicId}_${grid}`;
  const existing = solutionCache.get(cacheKey);
  if (existing) return existing;

  const fileName = `${musicId}_${grid}.jsonl`;
  const promise = fetchPuzzleText(fileName)
    .then((text) => {
      const lines = text.trim().split("\n");
      if (lines.length === 0) return null;

      let meta: SlidePuzzleMeta | null = null;
      const steps: SlidePuzzleStep[] = [];

      for (let i = 0; i < lines.length; i += 1) {
        const trimmed = lines[i]?.trim();
        if (!trimmed) continue;
        const parsed = JSON.parse(trimmed);
        if (parsed.type === "meta") {
          meta = parsed as SlidePuzzleMeta;
        } else if (parsed.type === "step") {
          steps.push(parsed as SlidePuzzleStep);
        }
      }

      if (!meta) return null;
      return { meta, steps };
    })
    .catch((err) => {
      solutionCache.delete(cacheKey);
      throw err;
    });

  solutionCache.set(cacheKey, promise);
  return promise;
}
