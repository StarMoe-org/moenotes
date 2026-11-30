// Restores the pinned Haneoka engine artifacts from the deployed Moenotes site, which still serves the WASM
// built for the adapter's HANEOKA_COMMIT / HANEOKA_PATCH_SHA. Use this instead of build:haneoka-engine when the
// upstream GitHub repository or a Rust toolchain is unavailable; solver.mjs is always rebuilt from this repository.
//
//   bun scripts/fetch-haneoka-engine.mjs [--out DIR] [--from URL]
//
// `--from` defaults to MOENOTES_HANEOKA_ENGINE_BASE, then https://bdon.moe/haneoka-team-engine.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HANEOKA_COMMIT as commit, HANEOKA_PATCH_SHA as patchSha256,
  HANEOKA_WASM_BYTES, HANEOKA_WASM_SHA,
} from "../src/lib/deck/haneoka/request.ts";

const DEFAULT_SOURCE = "https://bdon.moe/haneoka-team-engine";
// runtime.json is fetched from the same configurable source as the WASM and cannot authenticate the bytes it
// describes, so its wasm descriptor is only accepted when it matches the pins in request.ts.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let customOut = null;
let customFrom = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out") {
    if (!args[i + 1]) throw new Error("--out requires a directory path");
    customOut = path.resolve(root, args[++i]);
  } else if (args[i] === "--from") {
    if (!args[i + 1]) throw new Error("--from requires a URL");
    customFrom = args[++i];
  } else {
    throw new Error(`Unknown fetch-haneoka-engine option: ${args[i]}`);
  }
}

const output = customOut ?? path.join(root, "public/haneoka-team-engine");
const source = (customFrom ?? (process.env.MOENOTES_HANEOKA_ENGINE_BASE || DEFAULT_SOURCE)).replace(/\/+$/, "");

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const patch = path.join(root, "patches/haneoka-rewards.patch");
const patchBytes = readFileSync(patch);
if (digest(patchBytes) !== patchSha256) {
  throw new Error("Haneoka patch hash differs from the adapter's model identity");
}

const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30_000;
const DOWNLOAD_ATTEMPTS = 3;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const download = async (url) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok) {
        // 4xx other than 429 are configuration errors; retrying cannot help.
        const error = new Error(`${url}: HTTP ${response.status}`);
        if (response.status < 500 && response.status !== 429) error.retryable = false;
        throw error;
      }
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
        throw new Error(`${url}: ${declared} bytes exceeds the ${MAX_DOWNLOAD_BYTES}-byte download cap`);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_DOWNLOAD_BYTES) {
        throw new Error(`${url}: ${bytes.length} bytes exceeds the ${MAX_DOWNLOAD_BYTES}-byte download cap`);
      }
      return bytes;
    } catch (error) {
      if (error?.retryable === false || attempt === DOWNLOAD_ATTEMPTS) throw error;
      console.warn(`[fetch-haneoka-engine] ${url} failed (attempt ${attempt}/${DOWNLOAD_ATTEMPTS}): ${error instanceof Error ? error.message : String(error)}`);
      await sleep(500 * attempt);
    }
  }
};

const descriptor = (value, label) => {
  if (
    !value || typeof value !== "object" || typeof value.url !== "string" || !value.url ||
    !Number.isSafeInteger(value.bytes) || value.bytes <= 0 || typeof value.sha256 !== "string"
  ) {
    throw new Error(`Haneoka runtime ${label} must be a { url, bytes, sha256 } descriptor`);
  }
  return value;
};

const runtime = JSON.parse((await download(`${source}/runtime.json`)).toString("utf8"));
const model = runtime?.model;
if (model?.commit !== commit || model?.patchSha256 !== patchSha256) {
  throw new Error(
    `Haneoka runtime pins commit ${model?.commit} and patch ${model?.patchSha256}, ` +
    `expected commit ${commit} and patch ${patchSha256}`,
  );
}
const patchDescriptor = descriptor(model.patch, "patch");
if (patchDescriptor.sha256 !== patchSha256) {
  throw new Error(`Haneoka runtime patch ${patchDescriptor.sha256} differs from the adapter's patch ${patchSha256}`);
}
const wasmDescriptor = descriptor(runtime.wasm, "wasm");
if (wasmDescriptor.bytes !== HANEOKA_WASM_BYTES || wasmDescriptor.sha256 !== HANEOKA_WASM_SHA) {
  throw new Error(
    `Haneoka runtime wasm ${wasmDescriptor.bytes} bytes / ${wasmDescriptor.sha256} differs from the pinned ` +
    `${HANEOKA_WASM_BYTES} bytes / ${HANEOKA_WASM_SHA}`,
  );
}

// Check the small license files before pulling the 11 MB WASM: a broken source fails fast and downloads less.
const assets = {
  LICENSE: await download(`${source}/LICENSE`),
  NOTICE: await download(`${source}/NOTICE`),
};
for (const [name, bytes] of Object.entries(assets)) {
  if (bytes.length === 0) throw new Error(`${source}/${name}: empty file`);
  const head = bytes.subarray(0, 64).toString("utf8").trimStart().toLowerCase();
  if (head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("<?xml")) {
    throw new Error(`${source}/${name}: HTML/XML error page instead of the license text`);
  }
}

const wasmUrl = `${source}/${wasmDescriptor.url}`;
const wasm = await download(wasmUrl);
const wasmSha256 = digest(wasm);
if (wasm.length !== HANEOKA_WASM_BYTES || wasmSha256 !== HANEOKA_WASM_SHA) {
  throw new Error(
    `${wasmUrl}: got ${wasm.length} bytes / ${wasmSha256}, ` +
    `expected pinned ${HANEOKA_WASM_BYTES} bytes / ${HANEOKA_WASM_SHA}`,
  );
}

mkdirSync(output, { recursive: true });
// Drop the descriptor first: a failure after this point leaves an obviously incomplete bundle instead of the previous
// run's descriptor next to the new WASM.
rmSync(path.join(output, "runtime.json"), { force: true });
writeFileSync(path.join(output, "team-engine.wasm"), wasm);
writeFileSync(path.join(output, "moenotes.patch"), patchBytes);
for (const [name, bytes] of Object.entries(assets)) writeFileSync(path.join(output, name), bytes);

const run = (command, cmdArgs, cwd = root) => {
  try {
    execFileSync(command, cmdArgs, { cwd, encoding: "utf8" });
  } catch (error) {
    const details = [error?.stdout, error?.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`Command failed: ${command} ${cmdArgs.join(" ")}${details ? "\n" + details : ""}`);
  }
};
const bun = process.versions.bun ? process.execPath : "bun";
run(bun, ["build", "src/lib/deck/haneoka/solver.ts", "--target=browser", "--outfile=" + path.join(output, "solver.mjs")]);

const file = (name) => {
  const bytes = readFileSync(path.join(output, name));
  return { url: name, bytes: bytes.length, sha256: digest(bytes) };
};
writeFileSync(path.join(output, "runtime.json"), JSON.stringify({
  model: { name: "Haneoka", source: "https://github.com/haneoka-gakuen/ournotes-team-builder", commit, patchSha256, patch: file("moenotes.patch") },
  js: file("solver.mjs"), wasm: file("team-engine.wasm"),
}, null, 2) + "\n");
console.log(`Fetched pinned Haneoka runtime from ${source}: ${path.join(output, "runtime.json")}`);
