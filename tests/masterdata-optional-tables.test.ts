import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { optionalTable, table, type ColumnarTable, type DeckData } from "../src/lib/deck/deck-data";
import { state as buildCoreState } from "../src/lib/masterdata/build-core";
import { gachaDetailsOn, getBuildDeckArenas } from "../src/lib/masterdata/build-data";

const REQUIRED_GACHA_TABLES = [
  "MasterBand.json",
  "MasterCharacter.json",
  "MasterDegree.json",
  "MasterGacha.json",
  "MasterGachaBonus.json",
  "MasterGachaBonusLot.json",
  "MasterGachaGimmick.json",
  "MasterGachaLot.json",
  "MasterGachaPrize.json",
  "MasterGachaProduct.json",
  "MasterGachaStepUp.json",
  "MasterGachaView.json",
  "MasterHomeSpot.json",
  "MasterItem.json",
  "MasterLiveMusic.json",
  "MasterLiveMusicCategory.json",
  "MasterLiveMusicScore.json",
  "MasterLiveMusicTag.json",
  "MasterMemberCard.json",
  "MasterSound.json",
  "MasterSoundCueSheet.json",
  "MasterStamp.json",
  "MasterSupportCard.json",
  "MasterText.json",
] as const;

function minimalDeckData(master: Record<string, ColumnarTable> = {}): DeckData {
  return {
    format: "nnnotes.deck-data/1",
    provenance: { region: "tw", deck: { commit: "0123abcd" }, replay: { musicLengthsMs: {} } },
    master,
    charts: [],
  };
}

describe("retired 1.1.0.100 MasterData tables", () => {
  test("build gacha details and deck arenas fall back to empty lists without MasterGachaViewLabel or MasterArenaMusic", async () => {
    const dir = mkdtempSync(join(tmpdir(), "moenotes-md-110-"));
    const regionDir = join(dir, "hk-tw-mo");
    mkdirSync(regionDir, { recursive: true });
    for (const file of REQUIRED_GACHA_TABLES) {
      writeFileSync(join(regionDir, file), JSON.stringify({ _allData: [] }));
    }
    writeFileSync(join(regionDir, "MasterGacha.json"), JSON.stringify({
      _allData: [{
        _id: 1, _nameTextId: "", _descriptionTextId: "", _lotGroupId: 1, _startAt: "", _endAt: "",
        _priority: 1, _isLimited: false, _bannerAssetName: "", _logoAssetName: "", _viewLabelId: 3,
      }],
    }));

    const prevDir = process.env.MOENOTES_MASTERDATA_DIR;
    const prevServers = process.env.MOENOTES_SERVERS;
    const snapshotKey = Symbol.for("moenotes.masterdata.build-snapshot");
    const serversKey = Symbol.for("moenotes.masterdata.build-servers");
    const globals = globalThis as Record<symbol, unknown>;
    const snapshotState = globals[snapshotKey] as { manifest?: unknown; index?: unknown; tables: Map<string, unknown> } | undefined;
    const prevBuildServers = globals[serversKey];
    const clearCaches = () => {
      if (snapshotState) {
        delete snapshotState.manifest;
        delete snapshotState.index;
        snapshotState.tables.clear();
      }
      buildCoreState.tables.clear();
      buildCoreState.selectors.clear();
    };

    try {
      process.env.MOENOTES_MASTERDATA_DIR = dir;
      process.env.MOENOTES_SERVERS = "tw";
      delete globals[serversKey];
      clearCaches();

      const gachas = await gachaDetailsOn("tw", "en-US");
      expect(gachas).toHaveLength(1);
      expect(gachas[0]?.viewLabel).toBe("");

      const arenas = await getBuildDeckArenas();
      expect(arenas).toEqual([{ server: "tw", songs: [] }]);
    } finally {
      if (prevDir === undefined) delete process.env.MOENOTES_MASTERDATA_DIR;
      else process.env.MOENOTES_MASTERDATA_DIR = prevDir;
      if (prevServers === undefined) delete process.env.MOENOTES_SERVERS;
      else process.env.MOENOTES_SERVERS = prevServers;
      globals[serversKey] = prevBuildServers;
      clearCaches();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("only optional tables may be missing and present tables must have valid columns and rows", () => {
    const data = minimalDeckData();
    expect(optionalTable(data, "MasterArenaMusic")).toEqual([]);
    expect(() => table(data, "MasterArenaMusic")).toThrow("deck-table:MasterArenaMusic");

    data.master.MasterArenaMusic = { columns: ["_id", "_liveMusicId"], rows: [[7, 100001]] };
    expect(optionalTable(data, "MasterArenaMusic", ["id"])).toEqual([{ id: 7, liveMusicId: 100001 }]);
    expect(() => table(data, "MasterArenaMusic", ["musicType"])).toThrow("deck-table:MasterArenaMusic");
    data.master.MasterArenaMusic = { columns: ["_id", "_id"], rows: [] };
    expect(() => optionalTable(data, "MasterArenaMusic")).toThrow("deck-table:MasterArenaMusic");
    data.master.MasterArenaMusic = { columns: ["_id"], rows: [[1, 2]] };
    expect(() => optionalTable(data, "MasterArenaMusic")).toThrow("deck-row:MasterArenaMusic");
  });
});
