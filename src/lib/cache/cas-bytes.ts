/**
 * Content-addressed byte verification for cross-source reuse between the story pool, story sites, and chart site.
 *
 * Both `story-pool` and `chart-site` name blobs `assets/<sha256>.<ext>[.gz]` where `<sha256>` is the SHA-256 of the
 * UNCOMPRESSED bytes and `size` is the uncompressed byte count. However, the on-disk gzip stream (`stored` bytes)
 * can differ between producers or compression runs even for identical uncompressed content. `AssetStore` accepts a
 * response either when its wire length equals `stored` (then it gunzips) OR when its length equals `size` directly
 * (already-decoded content, e.g. served with Content-Encoding).
 *
 * Consequently cross-source reuse only succeeds after proving one of:
 *   1. uncompressed asset: byte length matches `size` (when known) and SHA-256 matches the filename hash;
 *   2. gzip wire asset: wire length equals expected `stored`, gunzips to the filename hash (and `size` when known);
 *   3. gzip asset with a different/unknown wire length: gunzip, verify SHA-256 and `size`, then serve the VERIFIED
 *      UNCOMPRESSED bytes (AssetStore's decoded branch).
 * Any verification failure, missing crypto/DecompressionStream, or malformed path returns null so the caller falls
 * back to its authoritative source without poisoning the cache or throwing a byte-count mismatch.
 */

export const CAS_ASSET_REL = /^assets\/([0-9a-f]{64})\.([a-z0-9]+)(?:\.gz)?$/;

export interface CasAssetInfo {
  sha256: string;
  filename: string;
  isGzip: boolean;
  baseExt: string;
  contentType: string;
}

export interface VerifiedCasBody {
  /** Either the original wire Blob/bytes or newly decoded uncompressed bytes. */
  body: Blob | Uint8Array;
  size: number;
  contentType: string;
  /** True when `body` is uncompressed content for a `.gz` asset (caller must NOT add content-encoding). */
  decoded: boolean;
}

export function parseCasAssetRel(rel: string): CasAssetInfo | null {
  const clean = rel.split("?", 1)[0]!.split("#", 1)[0]!;
  const match = CAS_ASSET_REL.exec(clean);
  if (!match) return null;
  const filename = clean.slice("assets/".length);
  const isGzip = clean.endsWith(".gz");
  const baseExt = match[2]!;
  return {
    sha256: match[1]!,
    filename,
    isGzip,
    baseExt,
    contentType: mimeForCasExt(baseExt, isGzip),
  };
}

export function mimeForCasExt(ext: string, encoded: boolean): string {
  if (!encoded) {
    if (ext === "json") return "application/json";
    if (ext === "glsl") return "text/plain";
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
    if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
    if (ext === "m4a") return "audio/mp4";
  }
  return "application/octet-stream";
}

async function readBodyBytes(body: Blob | Uint8Array): Promise<Uint8Array> {
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  return body;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await subtle.digest("SHA-256", copy.buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    if (typeof DecompressionStream === "undefined") return null;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function isGunzipped(bytes: Uint8Array): Promise<boolean> {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Memoized verification for a single cached Blob object: the same Blob instance re-served across requests only
 * hashes / gunzips once per (expectedSize, expectedStored) combination. WeakMap keys let blobs GC naturally.
 */
const verifyMemo = new WeakMap<object, Map<string, Promise<VerifiedCasBody | null>>>();

export function verifyCasBodyForRequest(options: {
  body: Blob | Uint8Array;
  rel: string;
  expectedSize?: number | undefined;
  expectedStored?: number | undefined;
}): Promise<VerifiedCasBody | null> {
  const { body, rel, expectedSize, expectedStored } = options;
  const info = parseCasAssetRel(rel);
  if (!info) return Promise.resolve(null);
  if (expectedSize !== undefined && (!Number.isSafeInteger(expectedSize) || expectedSize < 0)) return Promise.resolve(null);
  if (expectedStored !== undefined && (!Number.isSafeInteger(expectedStored) || expectedStored < 0)) {
    return Promise.resolve(null);
  }
  const size = body instanceof Blob ? body.size : body.byteLength;
  const memoKey = `${expectedSize ?? "?"}:${expectedStored ?? "?"}`;
  let memo = typeof body === "object" && body !== null ? verifyMemo.get(body) : undefined;
  if (memo?.has(memoKey)) return memo.get(memoKey)!;
  if (body instanceof Blob) {
    if (!memo) {
      memo = new Map();
      verifyMemo.set(body, memo);
    }
  }

  const task = verifyCasBodyUncached(body, info, size, expectedSize, expectedStored).then((result) => {
    // Convert verified Uint8Array results to a stable Blob once so memoized callers share an immutable Blob.
    if (result && result.body instanceof Uint8Array) {
      const blob = new Blob([result.body.slice()], { type: result.contentType });
      return { ...result, body: blob };
    }
    return result;
  });
  if (memo) memo.set(memoKey, task);
  return task;
}

async function verifyCasBodyUncached(
  body: Blob | Uint8Array,
  info: CasAssetInfo,
  byteLength: number,
  expectedSize?: number,
  expectedStored?: number,
): Promise<VerifiedCasBody | null> {
  if (!info.isGzip) {
    if (expectedSize !== undefined && byteLength !== expectedSize) return null;
    const raw = await readBodyBytes(body);
    const digest = await sha256Hex(raw);
    if (digest !== info.sha256) return null;
    // Reject HTML error pages masquerading as JSON even if misnamed; hash already guarantees content.
    return { body, size: byteLength, contentType: info.contentType, decoded: false };
  }

  // Gzip-named CAS entry. A wire-length match to `stored` lets us hand back the wire stream directly after hash check.
  const wireLengthMatches = expectedStored !== undefined && byteLength === expectedStored && byteLength !== expectedSize;
  if (wireLengthMatches || expectedStored === undefined) {
    const raw = await readBodyBytes(body);
    const gz = await isGunzipped(raw);
    if (gz) {
      const uncompressed = await gunzipBytes(raw);
      if (!uncompressed) return null;
      if (expectedSize !== undefined && uncompressed.byteLength !== expectedSize) return null;
      const digest = await sha256Hex(uncompressed);
      if (digest !== info.sha256) return null;
      if (expectedStored === undefined) {
        // Unknown expected wire length: serve verified uncompressed bytes so no `stored` length can disagree.
        return { body: uncompressed, size: uncompressed.byteLength, contentType: mimeForCasExt(info.baseExt, false), decoded: true };
      }
      return { body, size: byteLength, contentType: info.contentType, decoded: false };
    }
    // Server or cache already decoded the body (Content-Encoding: gzip): raw uncompressed bytes.
    if (expectedSize !== undefined && raw.byteLength !== expectedSize) return null;
    const digest = await sha256Hex(raw);
    if (digest !== info.sha256) return null;
    return { body, size: raw.byteLength, contentType: mimeForCasExt(info.baseExt, false), decoded: true };
  }

  // Wire length differs from expected `stored` (different gzip producer or stale canonical stream):
  // decode once, verify uncompressed size + SHA-256, and hand back uncompressed bytes (accepted by AssetStore).
  const raw = await readBodyBytes(body);
  if (await isGunzipped(raw)) {
    const uncompressed = await gunzipBytes(raw);
    if (!uncompressed) return null;
    if (expectedSize !== undefined && uncompressed.byteLength !== expectedSize) return null;
    const digest = await sha256Hex(uncompressed);
    if (digest !== info.sha256) return null;
    return { body: uncompressed, size: uncompressed.byteLength, contentType: mimeForCasExt(info.baseExt, false), decoded: true };
  }
  if (expectedSize !== undefined && raw.byteLength !== expectedSize) return null;
  const digest = await sha256Hex(raw);
  if (digest !== info.sha256) return null;
  return { body, size: raw.byteLength, contentType: mimeForCasExt(info.baseExt, false), decoded: true };
}
