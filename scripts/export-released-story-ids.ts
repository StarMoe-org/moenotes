/**
 * Export the per-region whitelist of released story ADV script assets for static asset publishing.
 *
 * Reuses the canonical release gate (`isStoryReleasedForServer`) and build catalog (`getBuildStories`)
 * instead of re-implementing release date rules outside TypeScript.
 *
 *   bun scripts/export-released-story-ids.ts --out released-story-ids.json
 *   bun scripts/export-released-story-ids.ts --out released.json --now 2026-10-27T04:00:00.000Z
 *   bun scripts/export-released-story-ids.ts --now 1793006400000 > released.json
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DEFAULT_LOCALE } from "../src/config/locales";
import { GAME_SERVER_PROFILES, type GameServer } from "../src/config/servers";
import { getBuildStories } from "../src/lib/masterdata/build-data";
import type { StoryViewModel } from "../src/lib/story/data";
import { isStoryReleasedForServer } from "../src/lib/story/release";
import type { ServerFaceted } from "../src/lib/servers/facets";

export const RELEASED_STORIES_FORMAT = "moenotes.released-stories/1" as const;

/** Game servers used for release evaluation, in deterministic `byRegion` key order. */
export const RELEASED_STORY_SERVERS = ["tw", "jp", "en", "kr"] as const satisfies readonly GameServer[];

const ASSET_NAME_PATTERN = /^[A-Za-z0-9_]+$/;

export interface ReleasedStoryRegion {
  advIds: number[];
  assets: string[];
}

export interface ReleasedStoriesDocument {
  format: typeof RELEASED_STORIES_FORMAT;
  generatedAt: string;
  byRegion: Record<string, ReleasedStoryRegion>;
}

export interface ExportReleasedStoriesOptions {
  out: string | undefined;
  now: number | undefined;
}

/** Parse `--now` as either epoch milliseconds (integer/decimal) or an ISO date string. */
export function parseWhitelistNow(raw: string): number {
  const trimmed = raw.trim();
  const value = /^-?\d+(?:\.\d+)?$/.test(trimmed) ? Number(trimmed) : Date.parse(trimmed);
  if (!Number.isFinite(value)) throw new Error(`Invalid --now timestamp: ${raw}`);
  return value;
}

export function parseExportArgs(argv: readonly string[]): ExportReleasedStoriesOptions {
  let out: string | undefined;
  let now: number | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--out") {
      const value = argv[++i];
      if (!value) throw new Error("--out requires a file path");
      out = value;
    } else if (arg.startsWith("--out=")) {
      out = arg.slice("--out=".length);
      if (!out) throw new Error("--out requires a file path");
    } else if (arg === "--now") {
      const value = argv[++i];
      if (!value) throw new Error("--now requires an ISO string or millisecond timestamp");
      now = parseWhitelistNow(value);
    } else if (arg.startsWith("--now=")) {
      now = parseWhitelistNow(arg.slice("--now=".length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { out, now };
}

/**
 * Pure whitelist computation. For each server whose MasterData lists a story and reports it released
 * (untimed categories included), records its `advId` and bare `advEpisodeAsset` script name under the
 * server's `assetRegion` (`tw`/`jp`/`en`/`kr`). Lists are deduplicated and sorted for deterministic output.
 */
export function buildReleasedStoriesDocument(
  stories: readonly ServerFaceted<StoryViewModel>[],
  now: number,
): ReleasedStoriesDocument {
  if (!Number.isFinite(now)) throw new Error("now must be a finite millisecond timestamp");
  const byRegion: Record<string, ReleasedStoryRegion> = {};
  for (const server of RELEASED_STORY_SERVERS) {
    const region = GAME_SERVER_PROFILES[server].assetRegion;
    const advIds = new Set<number>();
    const assets = new Set<string>();
    for (const story of stories) {
      if (!isStoryReleasedForServer(story, server, now)) continue;
      advIds.add(story.advId);
      const asset = (story.serverVariants?.[server]?.assets ?? story.assets).advEpisodeAsset.trim();
      if (ASSET_NAME_PATTERN.test(asset)) assets.add(asset);
    }
    byRegion[region] = {
      advIds: [...advIds].sort((a, b) => a - b),
      assets: [...assets].sort(),
    };
  }
  return {
    format: RELEASED_STORIES_FORMAT,
    generatedAt: new Date(now).toISOString(),
    byRegion,
  };
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const options = parseExportArgs(argv);
  const now = options.now ?? Date.now();
  const stories = await getBuildStories(DEFAULT_LOCALE);
  const document = buildReleasedStoriesDocument(stories, now);
  const json = `${JSON.stringify(document, null, 2)}\n`;
  if (options.out !== undefined) {
    const out = options.out;
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, json, "utf8");
    console.error(`[export-released-story-ids] wrote ${out} (generatedAt=${document.generatedAt})`);
  } else {
    process.stdout.write(json);
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(`[export-released-story-ids] failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
