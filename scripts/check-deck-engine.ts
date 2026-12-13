import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { assetConfig, deckEngine } from "../src/config/assets";

const site = resolve(process.argv[2] ?? "public");
const dir = join(site, assetConfig.deck.engineRoot);
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const patch = digest("patches/ournotes-deck-search.patch");
assert.equal(deckEngine.model.name, "ournotes-deck");
assert.match(deckEngine.model.commit, /^[0-9a-f]{40}$/);
assert.equal(deckEngine.model.version, `search-${patch.slice(0, 12)}`);
assert.deepEqual(JSON.parse(readFileSync(join(dir, "runtime.json"), "utf8")), deckEngine);
for (const file of [deckEngine.js, deckEngine.wasm]) {
  const path = join(dir, file.url);
  assert.equal(statSync(path).size, file.bytes, path);
  assert.equal(digest(path), file.sha256, path);
}
for (const file of ["LICENSE-MIT", "LICENSE-APACHE"]) assert(statSync(join(dir, file)).size > 0);
console.log(`Verified ${deckEngine.model.name} ${deckEngine.model.version} (${deckEngine.wasm.sha256})`);
