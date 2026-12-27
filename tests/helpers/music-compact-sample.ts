import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { MusicBuildManifest, MusicFactsDocument, MusicMasterSnapshot, MusicMetricsDocument } from "../../src/lib/chart-data/facts-types";
import type { MusicData } from "../../src/lib/chart-data/types";

export const SAMPLE_MUSIC_DATA = "D:/Python_Project/moenotes-assets/artifacts/score-check/replay-ref/music-data.json";
const SAMPLE_ROOT = join(SAMPLE_MUSIC_DATA, "..");
const PYTHON = "C:/Users/admin/AppData/Local/Programs/Python/Python313/python.exe";
const WORKTREE_ROOT = "C:/Users/admin/.gemini/antigravity/worktrees/moenotes-assets/moenotes-assets-fork-20261225-1722-cc6d3ae5";

const PY_SCRIPT = String.raw`
import hashlib, json, sys
from pathlib import Path
from updater.music_compact import build_music_metrics, build_music_facts, build_music_master, compute_range_judged
out = Path(sys.argv[1])
root = Path("D:/Python_Project/moenotes-assets/artifacts/score-check/replay-ref")
raw = (root / "music-data.json").read_bytes()
doc = json.loads(raw)
deck_files = sorted((root / "replay").glob("*/deck-data.json"))
records = json.loads(deck_files[0].read_bytes())["charts"]
dr = {c["scoreId"]: c["deck"]["ranges"] for s in doc["songs"] for c in s["charts"]}
rj = compute_range_judged(records, dr)
files = {
    "music-metrics.json": build_music_metrics(doc, rj),
    "music-facts.json": build_music_facts(doc, rj),
    "music-master.json": build_music_master(doc),
    "music-data.json": raw,
}
tag = str(sys.argv[2])
for name, data in files.items():
    tmp = out / (name + ".tmp-" + tag)
    tmp.write_bytes(data)
    tmp.replace(out / name)
prov = doc["provenance"]
build = {
    "format": "moenotes.music-data-build/1", "file": "music-data.json",
    "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw),
    "replay": doc["replay"], "songs": len(doc["songs"]), "charts": len(records),
    "provenance": {
        "region": prov["region"], "client": prov["client"],
        "masterVersion": prov["master"]["version"], "deckCommit": prov["deck"]["commit"],
        "exporterVersion": prov["exporter"]["version"],
    },
}
for field, name in (("facts", "music-facts.json"), ("master", "music-master.json"), ("metrics", "music-metrics.json")):
    data = files[name]
    build[field] = {"file": f"../shared/music-{field}-{hashlib.sha256(data).hexdigest()}.json",
                    "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}
tmp = out / ("build.json.tmp-" + tag)
tmp.write_text(json.dumps(build, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
tmp.replace(out / "build.json")
(out / "ready.marker").write_text("ok", encoding="utf-8")
`;

export interface CompactSample {
  legacy: MusicData;
  metricsDoc: MusicMetricsDocument;
  factsDoc: MusicFactsDocument;
  masterDoc: MusicMasterSnapshot;
  build: MusicBuildManifest;
  factsBytes: Uint8Array;
  masterBytes: Uint8Array;
  metricsBytes: Uint8Array;
  legacyBytes: Uint8Array;
  buildBytes: Uint8Array;
}

let cachedSample: CompactSample | null | undefined;

/** Generate (via M4 Python producer) and load the real 101-song / 404-chart compact contracts; null if sample unavailable. */
export function loadCompactSample(): CompactSample | null {
  if (cachedSample !== undefined) return cachedSample;
  try {
    if (!existsSync(SAMPLE_MUSIC_DATA) || !existsSync(PYTHON) || !existsSync(join(WORKTREE_ROOT, "updater/music_compact.py"))) {
      cachedSample = null;
      return null;
    }
    const raw = readFileSync(SAMPLE_MUSIC_DATA);
    const hash = createHash("sha256").update(raw).digest("hex").slice(0, 16);
    const dir = join(tmpdir(), `moenotes-m5-compact-${hash}`);
    const marker = join(dir, "ready.marker");
    if (!existsSync(marker)) {
      mkdirSync(dir, { recursive: true });
      const proc = Bun.spawnSync([PYTHON, "-B", "-c", PY_SCRIPT, dir, String(process.pid)], {
        cwd: WORKTREE_ROOT,
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
        stdout: "pipe",
        stderr: "pipe",
      });
      if (proc.exitCode !== 0 || !existsSync(marker)) {
        console.warn("Compact sample generation skipped:", new TextDecoder().decode(proc.stderr).slice(-500));
        cachedSample = null;
        return null;
      }
    }
    const read = (name: string) => new Uint8Array(readFileSync(join(dir, name)));
    const factsBytes = read("music-facts.json"), masterBytes = read("music-master.json"), metricsBytes = read("music-metrics.json");
    const legacyBytes = read("music-data.json"), buildBytes = read("build.json");
    cachedSample = {
      legacy: JSON.parse(new TextDecoder().decode(legacyBytes)) as MusicData,
      metricsDoc: JSON.parse(new TextDecoder().decode(metricsBytes)) as MusicMetricsDocument,
      factsDoc: JSON.parse(new TextDecoder().decode(factsBytes)) as MusicFactsDocument,
      masterDoc: JSON.parse(new TextDecoder().decode(masterBytes)) as MusicMasterSnapshot,
      build: JSON.parse(new TextDecoder().decode(buildBytes)) as MusicBuildManifest,
      factsBytes, masterBytes, metricsBytes, legacyBytes, buildBytes,
    };
    return cachedSample;
  } catch (error) {
    console.warn("Compact sample unavailable:", error);
    cachedSample = null;
    return null;
  }
}
