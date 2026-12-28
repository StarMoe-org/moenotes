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
//                            meta/manifests/<region>/<advId>.json + assets/ + models/). Root defaults to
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
//   --verify-mode-b-closure  verify Mode B S3 motion-prefab closure (neededMotions vs assembled _motionList /
//                            motion packs) and Overlay ui/simple + host closure (S3 checks also run
//                            automatically whenever a manifest carries neededMotions)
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
  const rawPoolRoot = poolOption || envPoolCdn || (siteOption ?? "");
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
const verifyModeBClosure = has("verify-mode-b-closure");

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

const isObj = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function prefabParts(prefab) {
  const nodes = Array.isArray(prefab?.nodes) ? prefab.nodes : [];
  const comps = nodes.flatMap((n) => (Array.isArray(n?.components) ? n.components : [])).filter(isObj);
  const ch = comps.find((c) => (c.class || c.type) === "Live2DCharacter") || prefab || {};
  const fc = comps.find((c) => (c.class || c.type) === "CubismFadeController");
  const fl = fc && isObj(fc.CubismFadeMotionList) ? fc.CubismFadeMotionList
    : isObj(prefab?.CubismFadeMotionList) ? prefab.CubismFadeMotionList : null;
  const clips = Array.isArray(ch._motionList) ? ch._motionList : (Array.isArray(ch.motions) ? ch.motions : []);
  const ids = fl && Array.isArray(fl.MotionInstanceIds) ? fl.MotionInstanceIds
    : (fl && Array.isArray(fl.motionInstanceIds) ? fl.motionInstanceIds : []);
  const objs = fl && Array.isArray(fl.CubismFadeMotionObjects) ? fl.CubismFadeMotionObjects
    : (fl && Array.isArray(fl.fades) ? fl.fades : []);
  return { clips, ids, objs };
}

const clipInstanceId = (clip) => {
  const events = Array.isArray(clip?.events) ? clip.events.filter((e) => e && e.functionName === "InstanceId") : [];
  if (events.length) return events[events.length - 1].intParameter;
  return clip && "instanceId" in clip ? clip.instanceId : null;
};

// Decodes a pool JSON blob: fetchBytes already gunzips .gz URLs (and server Content-Encoding responses arrive
// decoded); magic bytes handle non-.gz content-addressed names holding raw gzip streams.
async function fetchPoolJson(url) {
  let bytes = await fetchBytes(url);
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = zlib.gunzipSync(bytes);
  return JSON.parse(bytes.toString("utf8"));
}

async function decodeJsonDescriptor(entry, root) {
  if (!isObj(entry)) throw new Error("invalid JSON file descriptor in manifest");
  if (entry.parts) return JSON.parse(await decodeEntry(entry, root));
  if (typeof entry.asset !== "string") throw new Error("manifest file entry has neither asset nor parts");
  let bytes = await fetchBytes(urlOf(root, entry.asset));
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = zlib.gunzipSync(bytes);
  return JSON.parse(bytes.toString("utf8"));
}

async function verifyOverlayModeBClosure({ files, manifest, text, readText, advId }) {
  for (const path of ["ui/simple/ui.json", "ui/simple/fonts.json", "ui/languages.json", "host/host.json"]) {
    if (!files[path]) throw new Error(`Mode B Overlay ${advId}: manifest is missing required file ${path}`);
    if (text.get(path) === undefined && !(await readText(path))) {
      throw new Error(`Mode B Overlay ${advId}: ${path} could not be loaded`);
    }
  }
  const host = manifest.host;
  if (!isObj(host) || typeof host.kind !== "string" || !host.kind
      || typeof host.doc !== "string" || !host.doc || typeof host.ui !== "string" || !host.ui) {
    throw new Error(`Mode B Overlay ${advId}: manifest.host must have string kind, doc and ui`);
  }
  if (!files[host.doc] || !files[host.ui]) {
    throw new Error(`Mode B Overlay ${advId}: manifest.host doc/ui files are not in the manifest`);
  }
  for (const path of ["ui/simple/ui.json", "ui/simple/fonts.json", "ui/languages.json", host.doc, host.ui]) {
    const parsed = JSON.parse(text.get(path));
    if (!isObj(parsed)) throw new Error(`Mode B Overlay ${advId}: ${path} JSON must be an object`);
  }
}

async function verifyS3MotionModeBClosure({ manifest, root, neededMotions, advId }) {
  const models = isObj(manifest.models) ? Object.entries(manifest.models) : [];
  if (!models.length) {
    if (neededMotions.length) throw new Error(`Mode B story ${advId}: neededMotions listed but manifest.models is empty`);
    return;
  }
  const unionCovered = new Set();

  for (const [modelId, rel] of models) {
    if (typeof rel !== "string" || !rel) continue;
    const mm = await fetchJson(urlOf(root, rel));
    if (!isObj(mm) || !isObj(mm.files)) throw new Error(`Mode B story ${advId}: invalid model manifest for ${modelId}`);
    const prefabPaths = Object.keys(mm.files).filter((p) => p.endsWith(".prefab.json"));
    const extraPath = typeof mm.prefab === "string" && mm.files[mm.prefab] ? mm.prefab : null;
    if (extraPath && !prefabPaths.includes(extraPath)) prefabPaths.push(extraPath);

    for (const prefabPath of prefabPaths) {
      const entry = mm.files[prefabPath];
      const prefab = await decodeJsonDescriptor(entry, root);
      const { clips, ids, objs } = prefabParts(prefab);
      const motionIndex = isObj(entry.motionIndex) ? entry.motionIndex
        : isObj(prefab.motionIndex) ? prefab.motionIndex
        : isObj(mm.motionIndex) ? mm.motionIndex : null;
      const modelScopedNeeded = Array.isArray(mm.neededMotions)
        ? mm.neededMotions.filter((n) => typeof n === "string" && n)
        : null;
      const effectiveNeeded = modelScopedNeeded ?? neededMotions.filter((name) => {
        if (!motionIndex) return true;
        return Object.prototype.hasOwnProperty.call(motionIndex, name) || clips.some((c) => c?.clip === name);
      });

      const assembledClips = new Map(clips.filter(isObj).map((c) => [c.clip, c]));
      const assembledIds = new Set(ids);
      const assembledFadeNames = new Set(objs.filter(isObj).map((f) => f.m_Name).filter(Boolean));

      for (const name of effectiveNeeded) {
        const packDesc = motionIndex && Object.prototype.hasOwnProperty.call(motionIndex, name) ? motionIndex[name] : null;
        if (packDesc && !assembledClips.has(name)) {
          const packUrl = urlOf(root, packDesc.asset || packDesc.url || packDesc);
          const pack = await fetchPoolJson(packUrl);
          if (!isObj(pack)) throw new Error(`Mode B story ${advId}/${modelId}: motion pack for ${name} is not an object`);
          const clip = isObj(pack.clip) ? pack.clip : null;
          if (clip && typeof clip.clip === "string") assembledClips.set(clip.clip, clip);
          if (isObj(pack.fade)) {
            if (pack.fade.m_Name) assembledFadeNames.add(pack.fade.m_Name);
            const fid = pack.instanceId ?? pack.fade.instanceId;
            if (fid !== undefined) assembledIds.add(fid);
          }
        }
        const hasClip = assembledClips.has(name);
        const isLoopFadeOnly = !hasClip && name.startsWith("misc_") && assembledFadeNames.has(`${name}.fade`);
        if (!hasClip && !isLoopFadeOnly) {
          throw new Error(`Mode B story ${advId}/${modelId}: neededMotions "${name}" is missing from assembled prefab _motionList`);
        }
        unionCovered.add(name);
      }

      for (const [name, clip] of assembledClips) {
        const iid = clipInstanceId(clip);
        if (iid !== null && iid !== undefined && iid !== -1 && !assembledIds.has(iid)) {
          throw new Error(`Mode B story ${advId}/${modelId}: clip ${name} has no fade motion for instance id ${iid}`);
        }
      }
    }
  }

  // Episode-wide neededMotions (union across characters) must be covered by at least one model's prefab/index.
  const missingGlobal = neededMotions.filter((name) => !unionCovered.has(name));
  if (missingGlobal.length) {
    throw new Error(`Mode B story ${advId}: neededMotions not covered by any model prefab: ${missingGlobal.join(", ")}`);
  }
}

const MNPK_MAGIC = "MNPK0001";
const MNPK_FORMAT = "moenotes.static-pack/1";
const MAX_HEADER_PADDED_LEN = 8 * 1024 * 1024;
const POOL_PACK_PATH = /^packs\/[0-9a-f]{64}\.pack$/;
const STORY_MEDIA_MAP_FORMAT = "moenotes.story-media-map/1";
const STORY_LANGUAGE_DEFS = {
  ja: { mode: 0, field: "japanese", lineSpacing: 0 },
  en: { mode: 1, field: "english", lineSpacing: -100 },
  "zh-Hant": { mode: 2, field: "traditionalChinese", lineSpacing: 5 },
  "zh-Hans": { mode: 3, field: "simplifiedChinese", lineSpacing: 5 },
  ko: { mode: 4, field: "korean", lineSpacing: 5 },
};
const MEDIA_FIELDS = ["frames", "effects", "postEffects", "stills", "talkWindows", "chat", "videos", "crilips"];
const packCache = new Map();
const packInflight = new Map();
const packIndexCache = new Map();
const packIndexInflight = new Map();

function parseMnpkIndexJson(headerBytes, totalByteLength, url) {
  if (headerBytes.byteLength < 16 || headerBytes.subarray(0, 8).toString("ascii") !== MNPK_MAGIC) {
    throw new Error(`${url}: invalid MNPK magic`);
  }
  const headerPaddedLen = headerBytes.readUInt32LE(8);
  const entryCount = headerBytes.readUInt32LE(12);
  const dataBase = 16 + headerPaddedLen;
  if (headerPaddedLen < 64 || headerPaddedLen > MAX_HEADER_PADDED_LEN || headerPaddedLen % 4 !== 0 || dataBase > totalByteLength || dataBase > headerBytes.byteLength || entryCount < 1) {
    throw new Error(`${url}: invalid MNPK header bounds`);
  }
  const header = JSON.parse(headerBytes.subarray(16, dataBase).toString("utf8"));
  if (!isObj(header) || header.format !== MNPK_FORMAT || !isObj(header.entries)) {
    throw new Error(`${url}: invalid MNPK header schema`);
  }
  const entries = new Map();
  const payloadLength = totalByteLength - dataBase;
  for (const [key, span] of Object.entries(header.entries)) {
    if (!Array.isArray(span) || span.length !== 2) throw new Error(`${url}: invalid MNPK span for ${key}`);
    const [offset, length] = span;
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0 || offset > payloadLength || length > payloadLength - offset) {
      throw new Error(`${url}: out-of-bounds MNPK entry ${key}`);
    }
    entries.set(key, [offset, length]);
  }
  if (entries.size !== entryCount) throw new Error(`${url}: MNPK entryCount mismatch`);
  return { dataBase, entries };
}

async function fetchRange(url, start, endInclusive) {
  let last;
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Range: `bytes=${start}-${endInclusive}` },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.status !== 206 && response.status !== 200) throw new Error(`HTTP ${response.status}`);
      const buf = Buffer.from(await response.arrayBuffer());
      const expected = endInclusive - start + 1;
      if (response.status === 200) {
        if (buf.byteLength <= endInclusive) throw new Error(`short full response for range: ${buf.byteLength} <= ${endInclusive}`);
        return buf.subarray(start, endInclusive + 1);
      }
      if (buf.byteLength !== expected) throw new Error(`short range read: ${buf.byteLength} != ${expected}`);
      return buf;
    } catch (error) {
      last = error;
      if (attempt < FETCH_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
  throw new Error(`${url} [${start}-${endInclusive}]: ${last?.message || last}`);
}

async function loadAuditPackIndex(root, item) {
  const url = urlOf(root, item.path);
  if (packIndexCache.has(url)) return packIndexCache.get(url);
  if (packIndexInflight.has(url)) return packIndexInflight.get(url);
  const promise = (async () => {
    const prefix = await fetchRange(url, 0, 15);
    if (prefix.byteLength < 16 || prefix.subarray(0, 8).toString("ascii") !== MNPK_MAGIC) {
      throw new Error(`${url}: invalid MNPK magic`);
    }
    const headerPaddedLen = prefix.readUInt32LE(8);
    const totalLength = Number.isSafeInteger(item.size) ? item.size : Number.MAX_SAFE_INTEGER;
    if (headerPaddedLen < 64 || headerPaddedLen > MAX_HEADER_PADDED_LEN || headerPaddedLen % 4 !== 0 || 16 + headerPaddedLen > totalLength) {
      throw new Error(`${url}: invalid MNPK headerPaddedLen ${headerPaddedLen}`);
    }
    const jsonBytes = await fetchRange(url, 16, 16 + headerPaddedLen - 1);
    const headerBytes = Buffer.concat([prefix, jsonBytes]);
    const index = { url, ...parseMnpkIndexJson(headerBytes, totalLength, url) };
    packIndexCache.set(url, index);
    return index;
  })().finally(() => packIndexInflight.delete(url));
  packIndexInflight.set(url, promise);
  return promise;
}

async function loadAuditPack(root, item) {
  const url = urlOf(root, item.path);
  if (packCache.has(url)) return packCache.get(url);
  if (packInflight.has(url)) return packInflight.get(url);
  const promise = (async () => {
    const raw = await fetchBytes(url);
    if (Number.isSafeInteger(item.size) && raw.byteLength !== item.size) {
      throw new Error(`${url}: pack size ${raw.byteLength} != expected ${item.size}`);
    }
    if (typeof item.sha256 === "string" && item.sha256) {
      const actual = crypto.createHash("sha256").update(raw).digest("hex");
      if (actual !== item.sha256) throw new Error(`${url}: pack SHA-256 ${actual} != expected ${item.sha256}`);
    }
    const parsed = { buffer: raw, ...parseMnpkIndexJson(raw, raw.byteLength, url) };
    packCache.set(url, parsed);
    return parsed;
  })().finally(() => packInflight.delete(url));
  packInflight.set(url, promise);
  return promise;
}

function inflateIfGzip(bytes, key = "") {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && /\.(?:json|glsl|txt|gz)$/i.test(key)) {
    return zlib.gunzipSync(bytes);
  }
  return bytes;
}

async function makePoolAssetReader(root, mediaMap) {
  const allItems = Array.isArray(mediaMap.packs?.items)
    ? mediaMap.packs.items.filter((item) => isObj(item) && typeof item.path === "string" && POOL_PACK_PATH.test(item.path))
    : [];
  const fullItems = allItems.filter((item) => item.kind === "template" || item.kind === "shared");
  const rangeByKey = new Map();
  for (const item of allItems) {
    if (item.kind !== "story" || !Array.isArray(item.provides)) continue;
    for (const key of item.provides) {
      if (typeof key === "string" && !rangeByKey.has(key)) rangeByKey.set(key, item);
    }
  }
  const byKey = new Map();
  if (fullItems.length) {
    const loaded = await Promise.all(fullItems.map((item) => loadAuditPack(root, item)));
    for (const pack of loaded) {
      for (const key of pack.entries.keys()) {
        if (!byKey.has(key)) byKey.set(key, pack);
      }
    }
  }
  return async (rel) => {
    const pack = byKey.get(rel);
    if (pack) {
      const [offset, length] = pack.entries.get(rel);
      const start = pack.dataBase + offset;
      return inflateIfGzip(pack.buffer.subarray(start, start + length), rel);
    }
    const rangeItem = rangeByKey.get(rel);
    if (rangeItem) {
      const index = await loadAuditPackIndex(root, rangeItem);
      const span = index.entries.get(rel);
      if (span) {
        const [offset, length] = span;
        const start = index.dataBase + offset;
        return inflateIfGzip(await fetchRange(index.url, start, start + length - 1), rel);
      }
    }
    return inflateIfGzip(await fetchBytes(urlOf(root, rel)), rel);
  };
}

// A manifest file entry: a plain asset, or the parts of a large JSON file (`{parts: [[key, asset], ...]}`), rebuilt as
// the player's AssetStore.fromManifest does.
async function decodeEntry(entry, root, readAssetBytes = (rel) => fetchBytes(urlOf(root, rel))) {
  if (entry.parts) {
    const parts = await Promise.all(entry.parts.map(async ([key, asset]) => {
      const text = (await readAssetBytes(asset)).toString("utf8");
      return `${JSON.stringify(key)}:${text}`;
    }));
    return `{${parts.join(",")}}`;
  }
  return (await readAssetBytes(entry.asset)).toString("utf8");
}

async function assemblePoolMediaMap({ site, entry, mediaMap }) {
  const readAssetBytes = await makePoolAssetReader(site.root, mediaMap);
  const fontsByLang = isObj(mediaMap.baseTemplates?.fontsByLang) ? mediaMap.baseTemplates.fontsByLang : {};
  const preferredLang = site.server === "jp" ? "ja" : "zh-Hant";
  const language = fontsByLang[preferredLang] ? preferredLang
    : fontsByLang.ja ? "ja"
    : Object.keys(fontsByLang)[0] || entry.language || preferredLang;
  const decodeJson = async (desc) => JSON.parse(await decodeEntry(desc, site.root, readAssetBytes));
  if (!mediaMap.episodeFile || !mediaMap.baseTemplates?.sceneBase || !mediaMap.baseTemplates?.uiBase) {
    throw new Error(`media-map ${site.server}/${entry.advId} is missing episodeFile or baseTemplates`);
  }
  const [episode, sceneBase, uiBase, stagePairs] = await Promise.all([
    decodeJson(mediaMap.episodeFile),
    decodeJson(mediaMap.baseTemplates.sceneBase),
    decodeJson(mediaMap.baseTemplates.uiBase),
    Promise.all(Object.entries(isObj(mediaMap.stages) ? mediaMap.stages : {}).map(async ([k, desc]) => [k, await decodeJson(desc)])),
  ]);
  const media = isObj(mediaMap.media) ? mediaMap.media : {};
  const story = {
    advId: typeof episode.advId === "number" ? episode.advId : mediaMap.advId,
    episode: "episode.json",
    scene: "scene.json",
    ui: "ui/ui.json",
    models: { ...(isObj(mediaMap.storyModels) ? mediaMap.storyModels : {}) },
    audio: { ...(isObj(mediaMap.audioIndex) ? mediaMap.audioIndex : {}) },
  };
  for (const field of MEDIA_FIELDS) story[field] = media[field] ?? null;
  const baseStages = isObj(sceneBase.stages) ? sceneBase.stages : {};
  const scene = { ...sceneBase, stages: { ...baseStages, ...Object.fromEntries(stagePairs) } };
  const chatStatus = isObj(mediaMap.chatStatusTextsByLang?.[language]) ? mediaMap.chatStatusTextsByLang[language] : {};
  const uiDoc = { ...uiBase, chatStatusTexts: chatStatus };
  const langDef = STORY_LANGUAGE_DEFS[language] ?? STORY_LANGUAGE_DEFS.ja;
  const langDoc = {
    format: "ournotes.story-language/1",
    language,
    mode: langDef.mode,
    field: langDef.field,
    lineSpacing: langDef.lineSpacing,
    fonts: "open",
    roles: {},
  };
  const files = { ...(isObj(mediaMap.commonMediaFiles) ? mediaMap.commonMediaFiles : {}) };
  for (const key of ["episode.json", "story.json", "scene.json", "ui/ui.json", "ui/languages.json", "ui/fonts.json", "ui/simple/ui.json", "ui/simple/fonts.json"]) {
    delete files[key];
  }
  const groupFiles = { ...(isObj(mediaMap.languageFilesByLang?.[language]) ? mediaMap.languageFilesByLang[language] : {}) };
  if (fontsByLang[language]) groupFiles["ui/fonts.json"] = fontsByLang[language];
  const virtualText = new Map([
    ["episode.json", JSON.stringify(episode)],
    ["story.json", JSON.stringify(story)],
    ["scene.json", JSON.stringify(scene)],
    ["ui/ui.json", JSON.stringify(uiDoc)],
    ["ui/languages.json", JSON.stringify(langDoc)],
  ]);
  for (const key of virtualText.keys()) {
    if (key.startsWith("ui/")) groupFiles[key] = { virtual: true };
    else files[key] = { virtual: true };
  }
  const playbackMode = mediaMap.playbackMode ?? entry.playbackMode ?? 0;
  let host;
  if (playbackMode === 1 && isObj(mediaMap.overlay)) {
    const overlay = mediaMap.overlay;
    if (!files["host/host.json"] && overlay.hostDoc) files["host/host.json"] = overlay.hostDoc;
    const simpleUi = overlay.simpleUiByLang?.[language] ?? overlay.simpleUiByLang?.ja ?? Object.values(overlay.simpleUiByLang || {})[0];
    const simpleFonts = overlay.simpleFontsByLang?.[language] ?? overlay.simpleFontsByLang?.ja ?? Object.values(overlay.simpleFontsByLang || {})[0];
    if (simpleUi) groupFiles["ui/simple/ui.json"] = simpleUi;
    if (simpleFonts) groupFiles["ui/simple/fonts.json"] = simpleFonts;
    host = { kind: overlay.hostKind ?? "afterlive", doc: "host/host.json", ui: "ui/simple/ui.json" };
  }
  const manifest = {
    format: "ournotes.story-manifest/2",
    advId: mediaMap.advId,
    playbackMode,
    language,
    audio: Boolean(mediaMap.audio),
    audioFormat: mediaMap.audio ? (mediaMap.audioFormat || "aac") : null,
    models: { ...(isObj(mediaMap.models) ? mediaMap.models : {}) },
    files,
    languages: { [language]: { files: groupFiles } },
    ...(host ? { host } : {}),
  };
  return { manifest, language, readAssetBytes, virtualText };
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

// Browser font assets (ui/fonts.json) construct a Canvas 2D rasterizer even when gl is null. Node has neither
// OffscreenCanvas nor document, and this audit checks story structure and command support rather than glyph pixels.
if (typeof globalThis.OffscreenCanvas === "undefined" && typeof globalThis.document === "undefined") {
  const createAuditOffscreenCanvas = function AuditOffscreenCanvas(width, height) {
    return {
      width,
      height,
      getContext(kind) {
        if (kind !== "2d") return null;
        return {
          font: "",
          textBaseline: "alphabetic",
          textAlign: "left",
          fillStyle: "#fff",
          measureText: () => ({
            width: 0,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: 0,
            actualBoundingBoxAscent: 0,
            actualBoundingBoxDescent: 0,
          }),
          clearRect: () => {},
          fillText: () => {},
          getImageData: (_x, _y, w, h) => ({
            width: w,
            height: h,
            data: new Uint8ClampedArray(Math.max(0, w) * Math.max(0, h) * 4),
          }),
        };
      },
    };
  };
  Object.defineProperty(globalThis, "OffscreenCanvas", {
    value: createAuditOffscreenCanvas,
    configurable: true,
    writable: true,
  });
}

async function auditStory({ site, entry, title }) {
  let manifest, language, readAssetBytes = (rel) => fetchBytes(urlOf(site.root, rel)), text = new Map();
  if (site.pool) {
    let mediaMap = null;
    try {
      const candidate = await fetchJson(urlOf(site.root, `meta/media-maps/${site.server}/${entry.advId}.json`));
      if (isObj(candidate) && candidate.format === STORY_MEDIA_MAP_FORMAT) mediaMap = candidate;
    } catch (error) {
      if (!/HTTP 404\b/.test(String(error?.message || error))) throw error;
    }
    if (mediaMap) {
      const assembled = await assemblePoolMediaMap({ site, entry, mediaMap });
      manifest = assembled.manifest;
      language = assembled.language;
      readAssetBytes = assembled.readAssetBytes;
      text = assembled.virtualText;
    } else {
      manifest = await fetchJson(urlOf(site.root, entry.manifest));
      language = manifest.language || entry.language || "ja";
    }
  } else {
    manifest = (await fetchStoryManifest(urlOf(site.root, entry.manifest), { fetch: fetchResponse })).manifest;
    language = manifest.language || entry.language || "ja";
  }
  if (!isObj(manifest) || (Number.isSafeInteger(manifest.advId) && manifest.advId !== entry.advId)) {
    throw new Error(`the manifest names story ${manifest?.advId}, the index ${entry.advId}`);
  }
  const group = manifest.languages?.[language];
  if (!group) throw new Error(`no language ${language} in the manifest (${Object.keys(manifest.languages || {}).join(", ")})`);
  const files = { ...manifest.files, ...group.files };
  const decode = async (p) => (files[p] && !files[p].virtual ? decodeEntry(files[p], site.root, readAssetBytes) : null);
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
    if (!files[p] || files[p].parts || files[p].virtual) return null;
    if (!bytes.has(p)) bytes.set(p, await readAssetBytes(files[p].asset));
    return bytes.get(p);
  };

  const storyText = await readText("story.json");
  if (storyText === null) throw new Error("story.json is not in the manifest");
  const story = JSON.parse(storyText);
  const wanted = wantedFiles(story, manifest);
  await Promise.all([...wanted].map(readText));

  // Mode B closure gate: S3 motion-prefab coverage and Overlay ui/simple + host closure. Runs automatically for
  // manifests carrying neededMotions; full checks for all models/Overlay hosts run with --verify-mode-b-closure.
  const neededMotionsRaw = manifest.neededMotions ?? manifest.mediaMap?.neededMotions ?? manifest.s3?.neededMotions;
  const neededMotions = Array.isArray(neededMotionsRaw)
    ? [...new Set(neededMotionsRaw.filter((n) => typeof n === "string" && n))]
    : [];
  const playbackMode = manifest.playbackMode ?? manifest.story?.playbackMode ?? story.playbackMode ?? entry.playbackMode;
  if (verifyModeBClosure && playbackMode === 1) {
    await verifyOverlayModeBClosure({ files, manifest, text, readText, advId: entry.advId });
  }
  if (neededMotions.length || verifyModeBClosure) {
    await verifyS3MotionModeBClosure({ manifest, root: site.root, neededMotions, advId: entry.advId });
  }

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
const seenAdvIds = new Set();
let skippedDuplicates = 0;
for (const site of sites) {
  const indexFile = site.pool ? `meta/pool-ready-${site.server}.json` : "stories.json";
  const index = await fetchJson(urlOf(site.root, indexFile));
  const entries = Array.isArray(index.stories) ? index.stories : [];
  for (const rawEntry of entries) {
    if (!Number.isSafeInteger(rawEntry.advId) || rawEntry.advId <= 0) continue;
    const entry = site.pool
      ? { ...rawEntry, manifest: `meta/manifests/${site.server}/${rawEntry.advId}.json` }
      : rawEntry;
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
