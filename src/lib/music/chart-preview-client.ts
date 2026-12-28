import type { AssetStore } from "ournotes-player";
import { createPlayerFileFetch, sharedPlayerFileCacheScope } from "@/lib/cache/player-files";
import { createChartPackFetchForChart } from "./chart-pack-client";
import { LIVESCENE_PACK_FORMAT, expandLivesceneDocument, isCompactLivescene } from "./livescene-pack";

/** Network side of the 3D chart previewer: a chart's files, through the browser's player file cache. */

const chartFileFetch = createPlayerFileFetch("chart", { cacheScope: sharedPlayerFileCacheScope });
const TEXT_PATH = /\.(json|glsl)$/;
const SCENE_PATH = "livescene/scene.json";

/**
 * One chart's files (its manifest and every asset it lists), with byte progress. ChartPlayer's own loader takes no
 * fetch function, so the stage loads the store here and hands it to the player.
 *
 * AssetStore.fromManifest always verifies wire `stored` / packed `size` and decodes gzip first. Legacy non-compact
 * manifests get that exact store back unchanged; when a scene document is a compact livescene pack, we expand its
 * $fontRef/$meshRef entries after that verification and hand ChartPlayer a fresh AssetStore holding the standard
 * inline scene text.
 */
export async function loadChartAssets(manifestUrl: string, signal: AbortSignal, onProgress: (loaded: number, total: number) => void): Promise<AssetStore> {
  const { AssetStore, loadLiveStore } = await import("ournotes-player");
  const packSession = await createChartPackFetchForChart(manifestUrl, chartFileFetch, { signal });
  try {
    const store = await loadLiveStore(manifestUrl, { signal, onProgress, fetch: packSession.fetch });

    const sceneCandidates = new Set<string>([SCENE_PATH]);
    if (store.has("live.json")) {
      try {
        const live: unknown = store.json("live.json");
        if (live && typeof live === "object" && !Array.isArray(live) && typeof (live as Record<string, unknown>).scene === "string") {
          const rel = (live as Record<string, unknown>).scene as string;
          if (rel) sceneCandidates.add(rel);
        }
      } catch {
        // live.json is parsed again by ChartPlayer; leave any parse issue to its normal path.
      }
    }

    const expandedTexts = new Map<string, string>();
    for (const path of sceneCandidates) {
      if (!store.has(path)) continue;
      const raw = store.text(path);
      // Cheap marker pre-check keeps legacy inline scenes at zero JSON.parse cost here.
      if (!raw.includes(LIVESCENE_PACK_FORMAT)) continue;
      const parsed: unknown = JSON.parse(raw);
      if (isCompactLivescene(parsed)) {
        expandedTexts.set(path, JSON.stringify(expandLivesceneDocument(parsed)));
      }
    }

    if (!expandedTexts.size) return store;

    const text = new Map<string, string>();
    const bytes = new Map<string, Uint8Array>();
    for (const path of store.list()) {
      const expanded = expandedTexts.get(path);
      if (expanded !== undefined) {
        text.set(path, expanded);
      } else if (TEXT_PATH.test(path)) {
        text.set(path, store.text(path));
      } else {
        bytes.set(path, store.bytes(path));
      }
    }
    return new AssetStore({ text, bytes, info: store.info });
  } finally {
    packSession.dispose();
  }
}
