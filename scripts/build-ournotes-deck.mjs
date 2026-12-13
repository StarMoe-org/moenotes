import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DECK_DATA_FORMAT, REPLAY_MANIFEST_FORMAT, resolveDeckRuntime } from "../src/lib/deck/runtime-source.ts";

const root = resolve(import.meta.dir, "..");
const source = resolve(root, process.env.OURNOTES_DECK_DIR || "../ournotes-deck");
const cache = join(root, ".ournotes-deck");
const output = join(root, "public/deck/ournotes");
const target = "wasm32-unknown-unknown";
const git = (...args) => execFileSync("git", args, { cwd: source, encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD") + (git("status", "--porcelain") ? "-dirty" : "");
const patchBase = "a6be0f5c5402715e68de45266f136add31239f82";
const unpatched = process.argv.includes("--unpatched");
const patch = join(root, "patches/ournotes-deck-search.patch");
const patchId = !unpatched && commit === patchBase
  ? createHash("sha256").update(readFileSync(patch)).digest("hex").slice(0, 12) : null;
if (!unpatched && !patchId) console.warn(`Search patch targets ${patchBase}. Building ${commit} unmodified.`);

function patchedSource() {
  const dir = join(cache, `search-${commit.slice(0, 12)}-${patchId}`);
  const files = git("ls-files", "-z", "--", "crates", "wasm/recommend", "Cargo.toml", "Cargo.lock", "rustfmt.toml").split("\0").filter(Boolean);
  const digest = base => {
    const hash = createHash("sha256");
    for (const file of files) hash.update(file).update(readFileSync(join(base, file)));
    return hash.digest("hex");
  };
  if (existsSync(dir)) {
    if (readFileSync(join(dir, ".source-hash"), "utf8") !== digest(dir)) throw new Error(`Modified search build cache: ${dir}`);
    return dir;
  }
  mkdirSync(cache, { recursive: true });
  const temp = mkdtempSync(join(cache, "search-build-"));
  try {
    for (const file of files) {
      mkdirSync(dirname(join(temp, file)), { recursive: true });
      copyFileSync(join(source, file), join(temp, file));
    }
    execFileSync("git", ["apply", `--directory=${relative(root, temp).replaceAll("\\", "/")}`, patch], { cwd: root, stdio: "inherit" });
    writeFileSync(join(temp, ".source-hash"), digest(temp));
    renameSync(temp, dir);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return dir;
}
const adapter = join(patchId ? patchedSource() : source, "wasm/recommend");
const lock = Bun.TOML.parse(readFileSync(join(adapter, "Cargo.lock"), "utf8"));
const version = lock.package.find(pkg => pkg.name === "wasm-bindgen").version;
const probe = (program, ...args) => spawnSync(program, args, { encoding: "utf8" }).stdout?.trim() ?? "";

// Git Bash's link.exe cannot link MSVC build scripts. Use an installed GNU host if available.
const linker = (Bun.which("link.exe") ?? "").replaceAll("\\", "/").toLowerCase();
if (process.platform === "win32" && !process.env.RUSTUP_TOOLCHAIN && linker.includes("/git/usr/bin/link.exe")) {
  const hosts = probe("rustup", "toolchain", "list").split(/\r?\n/).map(line => line.split(" ")[0]);
  const gnu = hosts.find(host => host.endsWith("-windows-gnu") && probe("rustup", "target", "list", "--installed", "--toolchain", host).includes(target));
  if (gnu) process.env.RUSTUP_TOOLCHAIN = gnu;
  if (gnu) console.log(`Using Rust toolchain ${gnu} to avoid Git Bash's link.exe`);
}

const run = (program, args) => execFileSync(program, args, { cwd: root, stdio: "inherit" });
function cargo(...args) {
  const toolchain = process.env.RUSTUP_TOOLCHAIN;
  if (toolchain) run("rustup", ["run", toolchain, "cargo", ...args]);
  else run("cargo", args);
}
const cliRoot = join(cache, `cli-${version}`);
const cli = probe("wasm-bindgen", "--version") === `wasm-bindgen ${version}`
  ? "wasm-bindgen"
  : join(cliRoot, "bin", process.platform === "win32" ? "wasm-bindgen.exe" : "wasm-bindgen");
if (probe(cli, "--version") !== `wasm-bindgen ${version}`) {
  cargo("install", "wasm-bindgen-cli", "--version", version, "--locked", "--bin", "wasm-bindgen",
    "--root", cliRoot, "--target-dir", join(cache, "cli-target"));
}
const targetDir = join(cache, "target");
cargo("build", "--locked", "--release", "--target", target, "--manifest-path", join(adapter, "Cargo.toml"), "--target-dir", targetDir);
mkdirSync(output, { recursive: true });
run(cli, ["--target", "web", "--no-typescript", "--out-dir", output, "--out-name", "solver",
  join(targetDir, target, "release/ournotes_recommend_wasm.wasm")]);
for (const license of ["LICENSE-MIT", "LICENSE-APACHE"]) copyFileSync(join(source, license), join(output, license));

function asset(url) {
  const bytes = readFileSync(join(output, url));
  return { url, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
// Only publish the repository path, never a local remote URL with credentials.
const repo = probe("git", "-C", source, "remote", "get-url", "origin").match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/i);
const model = { name: "ournotes-deck", commit, ...(patchId && { version: `search-${patchId}` }),
  ...(repo && { source: `https://github.com/${repo[1]}` }) };
if (patchId) console.log(`Applied ${model.version} to the isolated build`);
const descriptor = join(output, "runtime.json");
const runtime = { model, js: asset("solver.js"), wasm: asset("solver_bg.wasm") };
writeFileSync(descriptor, JSON.stringify(runtime, null, 2) + "\n");
console.log(`Built ournotes-deck ${commit} (${runtime.wasm.bytes} bytes) at /deck/ournotes/runtime.json`);

async function prepareData(server) {
  const resolved = await resolveDeckRuntime(server, { engineOverride: pathToFileURL(descriptor).href });
  if (resolved.status !== "available") throw new Error(resolved.message);
  const { deckData, server: line } = resolved.runtime;
  const response = await fetch(deckData.url, { credentials: "omit" });
  if (!response.ok) throw new Error(`${server} deck data download failed: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== deckData.bytes || createHash("sha256").update(bytes).digest("hex") !== deckData.sha256) {
    throw new Error(`${server} deck data failed its published size/SHA-256 check`);
  }
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (data.format !== DECK_DATA_FORMAT || data.provenance?.region !== server) throw new Error(`Unexpected ${server} deck data`);
  const dir = join(output, line);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "deck-data.json"), bytes);
  const manifest = JSON.stringify({ format: REPLAY_MANIFEST_FORMAT, deckData: { ...deckData, format: DECK_DATA_FORMAT, url: "deck-data.json" } });
  writeFileSync(join(dir, "manifest.json"), manifest);
  const replay = { format: REPLAY_MANIFEST_FORMAT, manifestUrl: "manifest.json", sha256: createHash("sha256").update(manifest).digest("hex") };
  writeFileSync(join(dir, "build.json"), JSON.stringify({ replay }));
  console.log(`Prepared verified ${line} deck data (${bytes.length} bytes)`);
}

if (process.argv.includes("--with-data")) await Promise.all([prepareData("tw"), prepareData("jp")]);
