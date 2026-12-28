// Headless playback audit of the published story sites.
//
//   node scripts/check-story-playback.mjs [options]
//
// Loads every story of a site (or the selected subset) with the pinned ournotes-player and the local patch, without a
// WebGL context, a browser or Live2D Cubism Core. The model manifests and the Character rows are left out, so this
// checks the story data, the frame / UI / effect assets and the command registry: the parts whose "not implemented"
// refusals stop an episode before it opens. Run it after a story-site update, or let the scheduled workflow do it.
//
// Options:
//   --site=<root>            the story site root (default: PUBLIC_STORY_SITE, then the built-in bucket); only this site.
//                            A local pool directory containing meta/pool-ready-<region>.json is auto-detected.
//   --pool[=<story-pool-root>] audit the public story-pool meta/ layout (meta/pool-ready-<region>.json +
//                            meta/media-maps/<region>/<advId>.json + assets/ + models/). Root defaults to
//                            PUBLIC_STORY_POOL_CDN, <PUBLIC_ASSET_POOL_CDN>/story-pool, or --site when given.
//                            Local directories and file:// URLs are supported directly.
//   --no-jp                  skip the JP site (PUBLIC_STORY_SITE_JP)
//   --story=<id[,id...]>     only these advIds (repeatable)
//   --new                    only stories new or changed since the last audited index (needs the cache; applies
//                            before --limit)
//   --mode=adv|overlay|all   playback mode (default: all)
//   --start=<n>              skip the first n stories of the newest-first list
//   --limit=<n>              audit at most n stories
//   --concurrency=<n>        stories loaded at once (default: 4)
//   --timeout=<ms>           per-story timeout (default: 120000; 0: none)
//   --cache=<dir>            downloaded-asset cache (default: node_modules/.story-audit)
//   --no-cache               neither read nor write the cache
//   --report=<path>          JSON report (default: <cache>/report.json)
//   --markdown=<path>        failure summary (default: <cache>/report.md)
//   --quiet                  only failures and the summary
//   --help
//
// Exit code 1 when a story is refused or a site index cannot be read.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_TW = "https://storage.bdon.moe/moenotes";
const DEFAULT_JP = "https://storage.bdon.moe/moenotes/jp";
const FETCH_TIMEOUT_MS = 30_000;
const FETCH_ATTEMPTS = 3;

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const value = (name) => {
  const index = argv.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (index < 0) return undefined;
  const arg = argv[index];
  if (arg.includes("=")) return arg.slice(arg.indexOf("=") + 1);
  const next = argv[index + 1];
  return next && !next.startsWith("--") ? next : "";
};
const list = (name) => {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === `--${name}`) {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) { out.push(next); i++; }
    } else if (arg.startsWith(`--${name}=`)) {
      out.push(arg.slice(name.length + 3));
    }
  }
  return out.flatMap((item) => item.split(",")).map((item) => item.trim()).filter(Boolean);
};

if (has("help")) {
  const header = [];
  for (const line of fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n")) {
    if (!line.startsWith("//")) break;
    header.push(line.replace(/^\/\/ ?/, ""));
  }
  console.log(header.join("\n"));
  process.exit(0);
}

const envRoot = (name, fallback) => (process.env[name]?.trim().replace(/\/+$/, "") || fallback);
/** URL root (or local directory as a file:// root) normalized without a trailing slash. */
const toRootHref = (raw) => {
  const text = String(raw).trim();
  if (/^(?:https?|file):/i.test(text)) return text.replace(/\/+$/, "");
  return pathToFileURL(`${path.resolve(text)}${path.sep}`).href.replace(/\/+$/, "");
};
const localPoolMetaExists = (root) => {
  if (!root || /^https?:/i.test(root)) return false;
  try {
    const dir = root.startsWith("file:") ? fileURLToPath(root) : path.resolve(root);
    return ["tw", "jp"].some((region) => fs.existsSync(path.join(dir, "meta", `pool-ready-${region}.json`)));
  } catch {
    return false;
  }
};

const siteOption = value("site");
const poolOption = value("pool"); // undefined = absent; "" = bare `--pool`
const envPoolCdn = process.env.PUBLIC_STORY_POOL_CDN?.trim()
  || (process.env.PUBLIC_ASSET_POOL_CDN?.trim()
    ? `${process.env.PUBLIC_ASSET_POOL_CDN.trim().replace(/\/+$/, "")}/story-pool`
    : "");
const siteLooksLikeLocalPool = poolOption === undefined && Boolean(siteOption) && localPoolMetaExists(siteOption);
const poolMode = poolOption !== undefined || (!siteOption && Boolean(envPoolCdn)) || siteLooksLikeLocalPool;

const releaseRoot = envRoot("PUBLIC_ASSET_RELEASE_ROOT", "");
const twRoot = releaseRoot || envRoot("PUBLIC_STORY_SITE", DEFAULT_TW);
const jpRoot = releaseRoot ? `${releaseRoot}/jp` : envRoot("PUBLIC_STORY_SITE_JP", DEFAULT_JP);
let sites;
if (poolMode) {
  const rawPoolRoot = poolOption || siteOption || envPoolCdn;
  if (!rawPoolRoot) {
    console.error("--pool needs a story-pool root (--pool=<root>, --site=<root>, or PUBLIC_STORY_POOL_CDN)");
    process.exit(2);
  }
  const poolRoot = toRootHref(rawPoolRoot);
  let regions = ["tw", ...(has("no-jp") ? [] : ["jp"])];
  if (poolRoot.startsWith("file:")) {
    try {
      const metaDir = path.join(fileURLToPath(poolRoot), "meta");
      const localRegions = fs.readdirSync(metaDir)
        .map((name) => /^pool-ready-([a-z0-9_-]+)\.json$/.exec(name)?.[1])
        .filter(Boolean);
      if (localRegions.length) regions = localRegions.filter((server) => !has("no-jp") || server !== "jp");
    } catch {
      // Fall back to the default region list; missing pool-ready files fail below with a clear path.
    }
  }
  sites = regions.map((server) => ({ root: poolRoot, server, pool: true }));
} else {
  sites = siteOption
    ? [{ root: toRootHref(siteOption), server: "tw", pool: false }]
    : [
        { root: twRoot, server: "tw", pool: false },
        ...(has("no-jp") || jpRoot === twRoot ? [] : [{ root: jpRoot, server: "jp", pool: false }]),
      ];
}

const mode = value("mode") || "all";
if (!["adv", "overlay", "all"].includes(mode)) {
  console.error(`--mode must be adv, overlay or all (got ${mode})`);
  process.exit(2);
}
const onlyIds = new Set(list("story").map(Number).filter((id) => Number.isSafeInteger(id) && id > 0));
const newOnly = has("new");
const start = Math.max(0, Number(value("start") || 0));
const limit = Math.max(0, Number(value("limit") || 0));
const concurrency = Math.max(1, Number(value("concurrency") || 4));
const storyTimeout = Math.max(0, Number(value("timeout") || 120_000));
const useCache = !has("no-cache");
const cacheDir = path.resolve(value("cache") || path.join(rootDir, "node_modules", ".story-audit"));
const reportPath = path.resolve(value("report") || path.join(cacheDir, "report.json"));
const markdownPath = path.resolve(value("markdown") || path.join(cacheDir, "report.md"));
const quiet = has("quiet");

// Live2D Cubism Core is not part of the player and needs a browser: the stub satisfies the load-time version check.
// Character rows are stripped below, so no model is created and the stub is never asked to evaluate a moc3.
globalThis.Live2DCubismCore = { Moc: {}, Model: {}, Version: { csmGetVersion: () => 1 } };
// BrowserGlyphFont measures glyph advance widths via a 2D canvas; headless audit only needs metrics, never pixels.
if (typeof globalThis.OffscreenCanvas === "undefined") {
  class MetricsOnlyCanvas {
    width;
    height;
    constructor(width = 1, height = 1) {
      this.width = width;
      this.height = height;
    }
    getContext(kind) {
      if (kind !== "2d") throw new Error(`Unsupported headless OffscreenCanvas context: ${kind}`);
      return {
        measureText: (text) => ({ width: String(text).length * 16, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 16, actualBoundingBoxAscent: 14, actualBoundingBoxDescent: 2 }),
        fillText() {}, fillRect() {}, clearRect() {}, strokeText() {}, strokeRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {},
        save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, transform() {}, setTransform() {}, clip() {}, rect() {}, arc() {}, quadraticCurveTo() {}, bezierCurveTo() {},
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
        getImageData: (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
        putImageData() {}, drawImage() {}, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
      };
    }
  }
  Object.defineProperty(globalThis, "OffscreenCanvas", { value: MetricsOnlyCanvas, configurable: true, writable: true });
}
const { StorySession, StoryCommandError, fetchStoryIndex, loadStoryStore } = await import("ournotes-player/story");

if (useCache) fs.mkdirSync(cacheDir, { recursive: true });
const inflight = new Map();

const urlOf = (root, relative) => new URL(relative, `${root.replace(/\/+$/, "")}/`).href;
const cacheFile = (url) => path.join(cacheDir, crypto.createHash("sha256").update(url).digest("hex"));

async function fetchBytes(url, { cache = true } = {}) {
  const file = cacheFile(url);
  if (cache && useCache) {
    try {
      const cached = fs.readFileSync(file);
      if (cached.length > 0) return cached;
      fs.unlinkSync(file);                              // an interrupted write left an empty entry
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (inflight.has(url)) return inflight.get(url);
  const promise = (async () => {
    let last;
    for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
      try {
        let bytes;
        if (url.startsWith("file:")) {
          bytes = fs.readFileSync(fileURLToPath(url));
        } else {
          const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          bytes = Buffer.from(await response.arrayBuffer());
        }
        if (/\.gz$/i.test(url)) bytes = zlib.gunzipSync(bytes);
        else if (/\.br$/i.test(url)) bytes = zlib.brotliDecompressSync(bytes);
        if (cache && useCache) {
          try {
            fs.mkdirSync(cacheDir, { recursive: true });
            // Write through a temporary file: a run killed mid-write must not leave a truncated entry that every
            // later run reads as a corrupt asset.
            const temp = `${file}.${process.pid}.tmp`;
            fs.writeFileSync(temp, bytes);
            try {
              fs.renameSync(temp, file);
            } catch (error) {
              try { fs.unlinkSync(temp); } catch { /* already gone */ }
              // Another process wrote the entry first (Windows refuses to replace it): its copy is as good.
              if (error.code !== "EEXIST" && error.code !== "EPERM" && error.code !== "ENOENT") throw error;
            }
          } catch (error) {
            if (error.code !== "ENOENT") throw error;      // the cache directory was removed mid-run
          }
        }
        return bytes;
      } catch (error) {
        last = error;
        if (attempt < FETCH_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      }
    }
    throw new Error(`${url}: ${last?.message || last}`);
  })().finally(() => inflight.delete(url));
  inflight.set(url, promise);
  return promise;
}

const fetchResponse = async (input) => {
  const url = String(input);
  const cache = /\/(?:assets\/[a-f0-9]{64}(?:\.[a-z0-9]+)+|packs\/[a-f0-9]{64}\.pack)$/.test(url);
  return new Response(await fetchBytes(url, { cache }));
};

function stripCharacterCommands(episode) {
  if (!episode || !Array.isArray(episode.commands)) return episode;
  episode.commands = episode.commands.filter((command) => command && command.cmd !== "Character");
  const settings = episode.master && episode.master._playerSettings;
  if (settings) {
    for (const key of ["_initializeEpisodes", "_finalizeEpisodes"]) {
      if (Array.isArray(settings[key])) settings[key] = settings[key].filter((command) => command && command.cmd !== "Character");
    }
  }
  return episode;
}

function wrapStoreWithoutModels(store) {
  const cache = new Map();
  return {
    info: store.info,
    has: (p) => store.has(p),
    text: (p) => store.text(p),
    bytes: (p) => store.bytes(p),
    arrayBuffer: (p) => store.arrayBuffer(p),
    json: (p) => {
      const document = store.json(p);
      if (document && Array.isArray(document.commands)) {
        if (!cache.has(document)) cache.set(document, stripCharacterCommands(document));
        return cache.get(document);
      }
      return document;
    },
  };
}

async function auditStory({ site, entry }) {
  const source = site.pool && !site.root.startsWith("file:")
    ? { pool: site.root, region: site.server, advId: entry.advId }
    : urlOf(site.root, entry.manifest);
  const store = await loadStoryStore(source, { lang: entry.language || "ja", fetch: fetchResponse });
  const wrapped = wrapStoreWithoutModels(store);
  const session = await StorySession.create(null, wrapped, { sound: false, voice: false, autoplay: false, seed: 1 });
  await session.dispose();
}

async function readIndex(site) {
  if (!site.pool) return (await fetchResponse(urlOf(site.root, "stories.json"))).json();
  if (!site.root.startsWith("file:")) return fetchStoryIndex(site.root, { region: site.server, fetch: fetchResponse });
  // The public pool API requires an HTTP origin; read only the requested local region's ready index.
  return fetchStoryIndex("https://fixture.invalid/", {
    region: site.server,
    fetch: () => fetchResponse(urlOf(site.root, `meta/pool-ready-${site.server}.json`)),
  });
}

const selected = [];
const seenAdvIds = new Set();
let skippedDuplicates = 0;
for (const site of sites) {
  const index = await readIndex(site);
  if (!Array.isArray(index.stories)) throw new Error(`Invalid story index at ${site.root}`);
  for (const entry of index.stories) {
    if (!Number.isSafeInteger(entry.advId) || entry.advId <= 0) continue;
    if (typeof entry.manifest !== "string") continue;
    // Match src/lib/story/player-data.ts mergeStorySiteEntries: production always plays the first matching site
    // entry (tw ahead of jp), so shadowed jp entries are skipped while any JP-only episode is still audited.
    if (seenAdvIds.has(entry.advId)) {
      skippedDuplicates += 1;
      continue;
    }
    seenAdvIds.add(entry.advId);
    const playbackMode = site.pool ? (entry.playbackMode ?? 0) : entry.playbackMode;
    if (mode === "adv" && playbackMode !== 0) continue;
    if (mode === "overlay" && playbackMode !== 1) continue;
    if (onlyIds.size && !onlyIds.has(entry.advId)) continue;
    const title = entry.titles?.[entry.language] || entry.titles?.ja || entry.title || `ADV ${entry.advId}`;
    selected.push({ site, entry, title });
  }
}
if (!quiet && skippedDuplicates > 0) {
  console.log(`skipped ${skippedDuplicates} duplicate advId(s) already covered by an earlier site`);
}
selected.sort((a, b) => b.entry.advId - a.entry.advId);
const found = new Set(selected.map((item) => item.entry.advId));
const unknown = [...onlyIds].filter((id) => !found.has(id));
if (unknown.length) {
  console.error(`not in the story site index: ${unknown.join(", ")}`);
  process.exit(2);
}

// The audit baseline: the index entry (manifest, playback mode, sizes) of each story the last successful run audited.
// `--new` selects the entries whose fingerprint changed; without a baseline (the first run, or an evicted cache) it
// audits every selected story.
const baselinePath = path.join(cacheDir, "index.json");
const baselineKey = (site) => `${site.server}:${site.root}`;
const fingerprint = (entry) => JSON.stringify([entry.manifest, entry.playbackMode ?? 0, entry.size ?? null]);
let baseline = null;
if (useCache) {
  try {
    baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  } catch {
    baseline = null;
  }
}
let candidates = selected;
if (newOnly) {
  if (!useCache) {
    if (!quiet) console.log("--new needs the cache: auditing every selected story");
  } else if (!baseline) {
    if (!quiet) console.log("no audit baseline yet: auditing every selected story");
  } else {
    const before = selected.length;
    candidates = selected.filter(({ site, entry }) => baseline.sites?.[baselineKey(site)]?.[entry.advId] !== fingerprint(entry));
    if (!quiet) console.log(`new or changed: ${candidates.length} of ${before}`);
  }
}
const stories = candidates.slice(start, limit ? start + limit : undefined);

if (!quiet) {
  console.log(`story playback audit: ${stories.length} of ${selected.length} stor${selected.length === 1 ? "y" : "ies"}${newOnly ? " (new/changed)" : ""}`);
  for (const site of sites) console.log(`  ${site.server.padEnd(2)}  ${site.root}`);
  if (onlyIds.size) console.log(`  ids  ${[...onlyIds].join(", ")}`);
  console.log(`  mode ${mode}, concurrency ${concurrency}, cache ${useCache ? cacheDir : "off"}`);
}

const runStartedAt = new Date().toISOString();
const results = [];
let next = 0;

// A story that never settles (a command waiting for something a headless session cannot give) must not hold a worker:
// it fails after the timeout and the run goes on. The load itself keeps running; its later rejection is swallowed.
const withTimeout = async (promise, ms, label) => {
  if (!ms) return promise;
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}: no result after ${ms} ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

// What a failure says about the data: a player refusal (a Unity feature it does not reproduce), a network fetch, a
// file the manifest names but the site lacks, or an unexpected audit/player error.
const failureKind = (error, message) => {
  if (error instanceof StoryCommandError) return "refused";
  if (/no result after/i.test(message)) return "timeout";
  if (/HTTP \d+|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/i.test(message)) return "network";
  if (/asset not found|not in the manifest|no language|story\.json|manifest/i.test(message)) return "data";
  return "audit";
};

const worker = async () => {
  while (next < stories.length) {
    const item = stories[next++];
    const startedAt = Date.now();
    try {
      const task = auditStory(item);
      task.catch(() => {});
      await withTimeout(task, storyTimeout, `story ${item.entry.advId}`);
      results.push({ site: item.site.server, advId: item.entry.advId, title: item.title,
                     playbackMode: item.entry.playbackMode, ok: true, ms: Date.now() - startedAt });
      if (!quiet) console.log(`${item.entry.advId} ok ${Date.now() - startedAt} ms`);
    } catch (error) {
      const message = String(error?.message || error);
      const kind = failureKind(error, message);
      results.push({ site: item.site.server, advId: item.entry.advId, title: item.title,
                     playbackMode: item.entry.playbackMode, ok: false, kind, error: message, ms: Date.now() - startedAt });
      console.log(`${item.entry.advId} FAIL [${kind}] ${message}`);
    }
  }
};
await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, stories.length)) }, worker));

// A network hiccup or a stalled load is not a story the player refuses: retry those once, sequentially, before the
// report. A refusal or a missing file is deterministic and is not retried.
const byKey = new Map(stories.map((item) => [`${item.site.server}:${item.entry.advId}`, item]));
const retryable = results.filter((result) => !result.ok && (result.kind === "network" || result.kind === "timeout"));
if (retryable.length) {
  if (!quiet) console.log(`\nretrying ${retryable.length} network/timeout failure(s)`);
  for (const result of retryable) {
    const item = byKey.get(`${result.site}:${result.advId}`);
    if (!item) continue;
    const startedAt = Date.now();
    try {
      const task = auditStory(item);
      task.catch(() => {});
      await withTimeout(task, storyTimeout, `story ${item.entry.advId}`);
      delete result.kind;
      delete result.error;
      result.ok = true;
      result.ms += Date.now() - startedAt;
      if (!quiet) console.log(`${result.advId} ok on retry`);
    } catch (error) {
      const message = String(error?.message || error);
      result.kind = failureKind(error, message);
      result.error = message;
      result.ms += Date.now() - startedAt;
      console.log(`${result.advId} FAIL on retry [${result.kind}] ${message}`);
    }
  }
}

// Remember what this run audited so a later `--new` skips it. Only successful stories are recorded: a failure is
// audited again on the next run.
if (useCache) {
  const next = baseline && typeof baseline === "object" ? baseline : { sites: {} };
  next.sites ??= {};
  for (const result of results) {
    if (!result.ok) continue;
    const item = byKey.get(`${result.site}:${result.advId}`);
    if (!item) continue;
    (next.sites[baselineKey(item.site)] ??= {})[result.advId] = fingerprint(item.entry);
  }
  next.generatedAt = new Date().toISOString();
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(baselinePath, `${JSON.stringify(next, null, 1)}\n`);
  } catch {
    // the cache directory may have been removed mid-run
  }
}

results.sort((a, b) => b.advId - a.advId);
const failed = results.filter((result) => !result.ok);
const failedByKind = failed.reduce((counts, result) => {
  counts[result.kind] = (counts[result.kind] || 0) + 1;
  return counts;
}, {});
const summary = { sites: sites.map((site) => site.root), mode, newOnly, total: results.length, ok: results.length - failed.length,
                  failed: failed.length, failedByKind, startedAt: runStartedAt, finishedAt: new Date().toISOString() };

console.log(`\ndone: ${summary.total}, ok: ${summary.ok}, failed: ${summary.failed}` +
  (failed.length ? ` (${Object.entries(failedByKind).map(([kind, count]) => `${kind} ${count}`).join(", ")})` : ""));
for (const result of failed) console.log(`FAIL ${result.site} ${result.advId} ${result.title} [${result.kind}]: ${result.error}`);

fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify({ ...summary, results }, null, 2)}\n`);
const cell = (value) => String(value).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
const markdown = [
  `# Story playback audit`,
  "",
  `Sites: ${sites.map((site) => site.root).join(", ")}`,
  `Mode: ${mode}`,
  `Stories: ${summary.total}, failed: ${summary.failed}`,
  ...(failed.length ? [`Failed by kind: ${Object.entries(failedByKind).map(([kind, count]) => `${kind} ${count}`).join(", ")}`] : []),
  "",
  ...(failed.length
    ? [
        "| Story | Site | Kind | Error |",
        "|---|---|---|---|",
        ...failed.slice(0, 100).map((result) =>
          `| ${result.advId} ${cell(result.title)} | ${result.site} | ${result.kind} | ${cell(result.error)} |`),
        ...(failed.length > 100 ? [`| … | | | ${failed.length - 100} more |`] : []),
      ]
    : ["Every story loaded."]),
  "",
].join("\n");
fs.writeFileSync(markdownPath, markdown);
if (!quiet) console.log(`report: ${reportPath}`);

process.exit(failed.length ? 1 : 0);
