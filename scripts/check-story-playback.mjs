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
//   --site=<root>            the story site root (default: PUBLIC_STORY_SITE, then the built-in bucket); only this site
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
import { fileURLToPath } from "node:url";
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
const siteOption = value("site");
const twRoot = envRoot("PUBLIC_STORY_SITE", DEFAULT_TW);
const jpRoot = envRoot("PUBLIC_STORY_SITE_JP", DEFAULT_JP);
const sites = siteOption
  ? [{ root: String(siteOption).replace(/\/+$/, ""), server: "tw" }]
  : [
      { root: twRoot, server: "tw" },
      ...(has("no-jp") || jpRoot === twRoot ? [] : [{ root: jpRoot, server: "jp" }]),
    ];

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
const { AssetStore, StorySession, StoryCommandError, fetchStoryManifest } = await import("ournotes-player/story");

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

const fetchResponse = async (url) => new Response(await fetchBytes(String(url), { cache: false }), {
  status: 200,
  headers: { "content-type": "application/json" },
});

async function fetchJson(url) {
  return JSON.parse((await fetchBytes(url, { cache: false })).toString("utf8"));
}

// A manifest file entry: a plain asset, or the parts of a large JSON file (`{parts: [[key, asset], ...]}`), rebuilt as
// the player's AssetStore.fromManifest does.
async function decodeEntry(entry, root) {
  if (entry.parts) {
    const parts = await Promise.all(entry.parts.map(async ([key, asset]) => {
      const text = (await fetchBytes(urlOf(root, asset))).toString("utf8");
      return `${JSON.stringify(key)}:${text}`;
    }));
    return `{${parts.join(",")}}`;
  }
  return (await fetchBytes(urlOf(root, entry.asset))).toString("utf8");
}

// The files a session may read. Character rows are stripped, so the model files (live2d/) are not needed; shaders are
// only compiled with a GL context. Overlay episodes also read their host screen and the simple talk window.
function wantedFiles(story, manifest) {
  const wanted = new Set([
    "story.json", story.episode, story.scene, story.ui,
    "ui/fonts.json", "ui/languages.json",
    story.frames, story.stills, story.effects, story.videos, story.chat, story.postEffects,
    typeof story.talkWindows === "string" ? story.talkWindows : null,
    typeof story.crilips === "string" ? story.crilips : null,
    "ui/simple/ui.json", "ui/simple/fonts.json",
    "host/host.json", "host/ui/ui.json",
  ].filter(Boolean));
  const host = manifest.host;
  if (host && typeof host === "object") {
    if (typeof host.doc === "string") wanted.add(host.doc);
    if (typeof host.ui === "string") wanted.add(host.ui);
  }
  return wanted;
}

async function auditStory({ site, entry, title }) {
  const manifestUrl = urlOf(site.root, entry.manifest);
  const { manifest } = await fetchStoryManifest(manifestUrl, { fetch: fetchResponse });
  if (Number.isSafeInteger(manifest.advId) && manifest.advId !== entry.advId) {
    throw new Error(`the manifest names story ${manifest.advId}, the index ${entry.advId}`);
  }
  const language = manifest.language || entry.language;
  const group = manifest.languages?.[language];
  if (!group) throw new Error(`no language ${language} in the manifest (${Object.keys(manifest.languages || {}).join(", ")})`);
  const files = { ...manifest.files, ...group.files };
  const decode = async (p) => (files[p] ? decodeEntry(files[p], site.root) : null);
  const text = new Map();
  const bytes = new Map();
  const readText = async (p) => {
    if (!files[p]) return null;
    if (!text.has(p)) {
      const content = await decode(p);
      if (content !== null) text.set(p, content);
    }
    return text.get(p) ?? null;
  };
  const readBytes = async (p) => {
    if (!files[p] || files[p].parts) return null;
    if (!bytes.has(p)) bytes.set(p, await fetchBytes(urlOf(site.root, files[p].asset)));
    return bytes.get(p);
  };

  const storyText = await readText("story.json");
  if (storyText === null) throw new Error("story.json is not in the manifest");
  const story = JSON.parse(storyText);
  const wanted = wantedFiles(story, manifest);
  await Promise.all([...wanted].map(readText));

  // An Overlay episode with a home spot host loads its spot scene, room mesh and room shaders; the first Spine skeleton
  // is read for its format even without a Spine runtime (the runtime is absent in the audit, so no atlas is loaded).
  const hostText = text.get("host/host.json");
  const host = hostText ? JSON.parse(hostText) : null;
  if (host && host.kind === "home" && host.home) {
    const home = host.home;
    const extra = new Set();
    if (typeof home.spot === "string") extra.add(home.spot);
    if (home.shaders && typeof home.shaders.index === "string") {
      extra.add(home.shaders.index);
      for (const p of Object.keys(files)) {
        if (p.startsWith("host/shaders/") && p.endsWith(".json") && !p.includes("/gles3/")) extra.add(p);
      }
    }
    await Promise.all([...extra].map(readText));
    const spotText = typeof home.spot === "string" ? text.get(home.spot) : null;
    if (spotText) {
      const spot = JSON.parse(spotText);
      const first = (spot.spineCharacters || []).find((c) => c.skeletonData && c.animation && c.world);
      const rec = first && (spot.skeletons || []).find((r) => r.name === first.skeletonData);
      if (rec && typeof rec.skeleton === "string") {
        const file = `${home.spot.slice(0, home.spot.lastIndexOf("/") + 1)}spine/${rec.skeleton}`;
        if (/\.json$/i.test(file)) await readText(file);
        else await readBytes(file);
      }
    }
    if (typeof home.room === "string") await readBytes(home.room);
  }

  // The voice cue sheets the episode's cuesheets name (the silent audio path still reads them).
  const episodeText = text.get(story.episode);
  if (episodeText) {
    const episode = JSON.parse(episodeText);
    const cues = Object.values(episode.cuesheets || {})
      .map((sheet) => sheet?._cueSheetName)
      .filter((name) => typeof name === "string" && name)
      .map((name) => `audio/${name}/cues.json`)
      .filter((p) => files[p] && !text.has(p));
    await Promise.all(cues.map(readText));
  }

  const info = { ...manifest, loadedLanguage: language };
  const store = new AssetStore({ text, bytes, info });
  const episodePath = story.episode;
  const wrapped = {
    info: store.info,
    has: (p) => store.has(p),
    text: (p) => store.text(p),
    bytes: (p) => store.bytes(p),
    arrayBuffer: (p) => store.arrayBuffer(p),
    json: (p) => {
      const document = store.json(p);
      if (p === episodePath && document && Array.isArray(document.commands)) {
        // Character rows create Live2D models; the audit has no Cubism Core. Everything else is still checked.
        document.commands = document.commands.filter((command) => command && command.cmd !== "Character");
        const settings = document.master && document.master._playerSettings;
        if (settings) {
          for (const key of ["_initializeEpisodes", "_finalizeEpisodes"]) {
            if (Array.isArray(settings[key])) settings[key] = settings[key].filter((command) => command && command.cmd !== "Character");
          }
        }
      }
      return document;
    },
  };
  const session = await StorySession.create(null, wrapped, { sound: false, voice: false, autoplay: false, seed: 1 });
  await session.dispose();
}

const selected = [];
for (const site of sites) {
  const index = await fetchJson(urlOf(site.root, "stories.json"));
  const entries = Array.isArray(index.stories) ? index.stories : [];
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.advId) || typeof entry.manifest !== "string") continue;
    if (mode === "adv" && entry.playbackMode !== 0) continue;
    if (mode === "overlay" && entry.playbackMode !== 1) continue;
    if (onlyIds.size && !onlyIds.has(entry.advId)) continue;
    const title = entry.titles?.[entry.language] || entry.titles?.ja || `ADV ${entry.advId}`;
    selected.push({ site, entry, title });
  }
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
    candidates = selected.filter(({ site, entry }) => baseline.sites?.[site.root]?.[entry.advId] !== fingerprint(entry));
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
    (next.sites[item.site.root] ??= {})[result.advId] = fingerprint(item.entry);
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
