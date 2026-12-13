import { describe, expect, test } from "bun:test";
import { RecognitionBatch } from "@/lib/recognition/batch";
import {
  observedScreenshotBox,
  validateRecognitionResult,
  type RecognitionBinding,
  type RecognitionResult,
  type RecognitionSource,
  type RecognizedCard,
  type RecognizedValue,
} from "@/lib/recognition/protocol";
import { consolidateVideoRecognitionResults, isVideoImportFile, sha256BlobHex } from "@/lib/recognition/video";

describe("Box Screen Recording Video Import consolidation", () => {
  const hex64 = (ch: string) => ch.repeat(64);
  const source: RecognitionSource = {
    server: "jp",
    sourceId: "src-jp-1",
    masterVersion: "v1",
    catalogueSignature: hex64("c"),
    cards: ["101", "102", "999"].map(id => ({
      kind: "member", id, assetId: id, characterIds: ["1"], rarity: 4, cardType: 1,
    })),
    gallery: {
      galleryId: hex64("f"),
      catalog: [{ region: "jp", masterVersion: "v1" }],
      compatibleCardKeys: ["member:101", "member:102", "member:999"],
    },
  };

  function makeValue(val: number | null, confidence = 0.96): RecognizedValue {
    if (val === null) return { value: null, reason: "unread" };
    return {
      value: val,
      confidence,
      method: "boxLensClassifierOrtWasm",
      modelSha256: hex64("b"),
      runtimeId: "ort-1",
      bbox: [10, 10, 40, 20],
    };
  }

  function makeCard(
    id: string,
    similarity: number,
    level: number | null,
    rank: number | null,
    awake: number | null,
  ): RecognizedCard {
    return {
      kind: "member",
      id,
      identityMethod: "boxLensEncoderOrtWasm",
      identitySimilarity: similarity,
      identityMargin: 0.25,
      locatorScore: 0.99,
      visibleFraction: 1,
      review: true,
      displayMode: "level",
      bbox: [20, 30, 120, 120],
      level: makeValue(level),
      card_rank: makeValue(rank),
      awake_count: makeValue(awake),
    };
  }

  test("identifies video files, hashes video bytes, and consolidates multi-frame observations through RecognitionBatch", async () => {
    expect(isVideoImportFile({ type: "video/mp4", name: "clip.mp4" })).toBe(true);
    expect(isVideoImportFile({ type: "", name: "recording.MOV" })).toBe(true);
    expect(isVideoImportFile({ type: "image/png", name: "screen.png" })).toBe(false);

    const videoBlob = new Blob(["fake-mp4-bytes"], { type: "video/mp4" });
    const videoSourceId = await sha256BlobHex(videoBlob);
    expect(videoSourceId).toMatch(/^[a-f0-9]{64}$/);

    const batch = new RecognitionBatch({
      batchId: "batch-video-1",
      inputRevision: "0",
      source,
      manifestSha256: hex64("d"),
      at: 1_760_000_000_000,
      files: [{ key: "v1", name: "box-scroll.mp4" }],
      clock: () => 150,
    });

    const prepared = batch.prepare("v1", { jobId: "video-job-1", startedAt: 100, deadline: 60_100 });
    const binding: RecognitionBinding = batch.begin("v1", {
      jobId: "video-job-1",
      sourceId: videoSourceId,
      width: 1920,
      height: 1080,
      startedAt: 100,
      deadline: 60_100,
    });
    expect(binding.jobId).toBe(prepared.jobId);

    const makeFrame = (index: number, cards: RecognizedCard[]) => ({
      result: {
        type: "result" as const,
        binding: { ...binding, jobId: `video-job-1:f${index}` },
        status: "complete" as const,
        cards,
        unidentified: [],
        sourceId: hex64(String(index)),
        elapsedMs: 25,
        scope: {
          galleryId: hex64("f"),
          modelsSha256: hex64("e"),
          coverage: "observed_only" as const,
          fullScanCertified: false,
        },
      } satisfies RecognitionResult,
      frame: new Blob(["jpeg"], { type: "image/jpeg" }),
      width: 1920,
      height: 1080,
    });

    const consolidated = consolidateVideoRecognitionResults(
      [
        makeFrame(1, [
          makeCard("101", 0.91, 90, 5, 5),
          makeCard("999", 0.95, 50, 1, 1),
        ]),
        makeFrame(2, [
          makeCard("101", 0.94, 90, 5, 4),
          makeCard("102", 0.75, 60, 2, 2),
        ]),
        makeFrame(3, [
          makeCard("101", 0.93, 90, 5, null),
          makeCard("102", 0.78, 60, 2, 2),
        ]),
      ],
      binding,
      videoSourceId,
      3,
    );

    expect(consolidated.result.status).toBe("complete");
    expect(consolidated.result.cards).toHaveLength(1);
    const card101 = consolidated.result.cards[0]!;
    expect(card101.id).toBe("101");
    expect(card101.identitySimilarity).toBe(0.94);
    expect(card101.level.value).toBe(90);
    expect(card101.card_rank.value).toBe(5);
    expect(card101.awake_count).toEqual({ value: null, reason: "unread-or-disagreeing" });

    expect(() => validateRecognitionResult(consolidated.result, binding, source, videoSourceId)).not.toThrow();
    const finished = batch.finish("v1", consolidated.result, 200);
    expect(finished).toBe(true);

    const observed = observedScreenshotBox(consolidated.result, source, hex64("d"), 1_760_000_000_000, [1920, 1080]);
    expect(observed.cards).toHaveLength(1);
    expect(observed.cards[0]!.identity.value).toBe("101");
    expect(observed.cards[0]!.fields.level.value).toBe(90);
    expect(observed.cards[0]!.fields.rank.value).toBe(5);
    expect(observed.cards[0]!.fields.awake.value).toBeNull();
  });
});
