import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  HANEOKA_COMMIT, HANEOKA_PATCH_SHA, HANEOKA_WASM_BYTES, HANEOKA_WASM_SHA,
} from "../src/lib/deck/haneoka/request";

const script = join(process.cwd(), "scripts/fetch-haneoka-engine.mjs");
const patchBytes = readFileSync(join(process.cwd(), "patches/haneoka-rewards.patch"));
const fakeWasm = new Uint8Array(4096).fill(7);
const licenseText = new TextEncoder().encode("GNU GENERAL PUBLIC LICENSE\n".repeat(40));
const noticeText = new TextEncoder().encode("Moenotes Haneoka engine notice\n".repeat(10));

interface SourceOptions {
  commit?: string;
  patchSha256?: string;
  wasmDescriptorBytes?: number;
  wasmDescriptorSha?: string;
  wasm?: Uint8Array;
  license?: Uint8Array;
  notice?: Uint8Array;
}

/** Serve a fake deployment on 127.0.0.1 the fetch script can point at with `--from`. */
function fakeSource(options: SourceOptions = {}) {
  const descriptor = {
    model: {
      name: "Haneoka",
      source: "https://github.com/haneoka-gakuen/ournotes-team-builder",
      commit: options.commit ?? HANEOKA_COMMIT,
      patchSha256: options.patchSha256 ?? HANEOKA_PATCH_SHA,
      patch: { url: "moenotes.patch", bytes: patchBytes.length, sha256: HANEOKA_PATCH_SHA },
    },
    js: { url: "solver.mjs", bytes: 0, sha256: "0".repeat(64) },
    wasm: {
      url: "team-engine.wasm",
      bytes: options.wasmDescriptorBytes ?? HANEOKA_WASM_BYTES,
      sha256: options.wasmDescriptorSha ?? HANEOKA_WASM_SHA,
    },
  };
  const files: Record<string, Uint8Array> = {
    "/runtime.json": new TextEncoder().encode(JSON.stringify(descriptor)),
    "/team-engine.wasm": options.wasm ?? fakeWasm,
    "/LICENSE": options.license ?? licenseText,
    "/NOTICE": options.notice ?? noticeText,
  };
  return Bun.serve({
    port: 0,
    fetch(request) {
      const body = files[new URL(request.url).pathname];
      return new Response(body ?? "not found", { status: body === undefined ? 404 : 200 });
    },
  });
}

async function fetchEngine(base: string) {
  const out = await mkdtemp(join(tmpdir(), "haneoka-fetch-test-"));
  try {
    // Async spawn: the fake source is served by this process, so a blocking spawnSync would deadlock.
    const child = Bun.spawn([process.execPath, script, "--out", out, "--from", base], {
      cwd: process.cwd(), stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, status] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { status, output: `${stdout}\n${stderr}`, runtimeExists: existsSync(join(out, "runtime.json")) };
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

async function reject(options: SourceOptions, expected: string) {
  const server = fakeSource(options);
  try {
    const result = await fetchEngine(`http://127.0.0.1:${server.port}`);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain(expected);
    expect(result.runtimeExists).toBe(false);
  } finally {
    server.stop(true);
  }
}

describe("fetch-haneoka-engine pin boundary", () => {
  test("rejects a descriptor for another commit", async () => {
    await reject({ commit: "0".repeat(40) }, "expected commit");
  });

  test("rejects a descriptor for another reward patch", async () => {
    await reject({ patchSha256: "f".repeat(64) }, "expected commit");
  });

  test("rejects a wasm descriptor of another size", async () => {
    await reject({ wasmDescriptorBytes: HANEOKA_WASM_BYTES - 1 }, "differs from the pinned");
  });

  test("rejects a wasm descriptor of another digest", async () => {
    await reject({ wasmDescriptorSha: "f".repeat(64) }, "differs from the pinned");
  });

  test("rejects wasm bytes that differ from the pin", async () => {
    await reject({}, "got 4096 bytes");
  });

  test("rejects an empty LICENSE", async () => {
    await reject({ license: new Uint8Array(0) }, "empty file");
  });

  test("rejects an HTML error page served as LICENSE", async () => {
    await reject({ license: new TextEncoder().encode("<!DOCTYPE html><html><body>error</body></html>") }, "HTML/XML error page");
  });

  test("rejects an unreachable source", async () => {
    const result = await fetchEngine("http://127.0.0.1:9");
    expect(result.status).not.toBe(0);
    // Retry evidence only: the connection error text differs between platforms and Bun versions.
    expect(result.output).toContain("(attempt 2/3)");
    expect(result.output).toContain("/runtime.json");
    expect(result.runtimeExists).toBe(false);
  }, 15_000);
});
