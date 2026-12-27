import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ADV_FIELD_MAP } from "../src/lib/story/assembly/field-map";
import { buildEpisodeDocument } from "../src/lib/story/assembly/build-episode";
import { buildStoryDocument } from "../src/lib/story/assembly/build-story";
import { buildSceneDocument } from "../src/lib/story/assembly/build-scene";
import { buildLanguageDocument, buildUiDocument } from "../src/lib/story/assembly/build-ui";
import { buildAssembledStoryBundle } from "../src/lib/story/assembly/build-manifest";
import { assembleStoryDocuments } from "../src/lib/story/assembly/worker";
import { mergeMotionPacksIntoPrefab } from "../src/lib/story/assembly/motion-pack";
import { STORY_LANGUAGE_CODES } from "../src/lib/story/assembly/constants";
import type {
  AdvFieldMap,
  PoolFileDescriptor,
  ScriptTablesBundle,
  StoryLanguageCode,
  StoryMediaMap,
} from "../src/lib/story/assembly/types";

const PYTHON_EXE = "C:/Users/admin/AppData/Local/Programs/Python/Python313/python.exe";
const ASSETS_WORKTREE = process.env.MOENOTES_ASSETS_WORKTREE
  || "C:/Users/admin/.gemini/antigravity/worktrees/moenotes-assets/moenotes-assets-fork-20261225-1722-cc6d3ae5";

function desc(ch: string, ext = "json", size = 10): PoolFileDescriptor {
  return { asset: `assets/${ch.repeat(64)}.${ext}`, size };
}

function makeMediaMap(playbackMode: 0 | 1 = 0): StoryMediaMap {
  const map: StoryMediaMap = {
    format: "moenotes.story-media-map/1",
    advId: 10001,
    asset: "adv_script_sample",
    playbackMode,
    master: {
      _id: 10001,
      _advEpisodeAsset: "adv_script_sample",
      _titleTextId: 777,
      _playbackMode: playbackMode === 1 ? 0 : 1,
      _sheetName: "main",
    },
    resources: [{ kind: "stage", address: "Adv/Stage/stg_a", present: true }],
    models: { model_a: "models/model_a.json" },
    storyModels: { "Character/Live2D/g/n/model/n": "model_a" },
    audioIndex: { voice_sheet: "audio/voice_sheet", bgm_sheet: "audio/bgm_sheet" },
    media: {
      frames: "frames.json",
      effects: null,
      postEffects: null,
      stills: "stills.json",
      talkWindows: "talkWindows.json",
      chat: "chat.json",
      videos: null,
      crilips: null,
    },
    stages: {},
    baseTemplates: {
      sceneBase: desc("1"),
      uiBase: desc("2"),
      fontsByLang: { ja: desc("3"), en: desc("4"), "zh-Hant": desc("5"), "zh-Hans": desc("6"), ko: desc("7") },
    },
    commonMediaFiles: {
      "audio/voice_sheet/v1.m4a": desc("8", "m4a", 100),
      "textures/bg.png": desc("9", "png", 200),
    },
    requires: {
      cubismCore: true,
      motionSync: playbackMode === 0,
      baseCommands: ["Talk", "In", "FadeIn"],
    },
    titlesByLang: { ja: "テスト", en: "Sample" },
    chatStatusTextsByLang: { ja: { incoming: "着信中" }, en: { incoming: "Incoming" } },
    audio: true,
    audioFormat: "aac",
  };
  if (playbackMode === 1) {
    map.overlay = {
      hostKind: "afterlive",
      hostDoc: desc("a"),
      simpleUiByLang: { ja: desc("b") },
      simpleFontsByLang: { ja: desc("c") },
    };
  }
  return map;
}

const SAMPLE_TABLES: ScriptTablesBundle = {
  episode: [
    {
      _index: 0,
      _command: 2,
      _advTextID: "t1",
      _voiceIDs: [11, 12, 999],
      _bgmID: 0,
      _seID: 5,
      _advID: 10001,
      _isNoWait: false,
      _ignoreData: false,
      _targetTextIDs: [],
      _targetName: "",
      _parameter1: "",
      _parameter2: "P2",
      _parameter3: null,
      _duration: 0.0,
    },
    {
      _index: 1,
      _command: 68,
      _motionName: "MotionA",
      _targetName: "c1",
      _parameter1: "loop",
      _parameter4: 3,
    },
  ],
  text: [
    {
      _id: "t1",
      _japanese: "こんにちは",
      _english: "Hello",
      _traditionalChinese: "你好",
      _simplifiedChinese: "你好",
      _korean: "안녕",
    },
  ],
  sound: [
    { _id: 11, _cueName: "voice_001", _cueSheetName: "vs" },
    { _id: 12, _cueName: "voice_002", _cueSheetName: "vs" },
  ],
  soundCueSheet: [{ _id: "vs", _cueSheetName: "voice_sheet" }],
  video: [{ _id: 4, _assetName: "clip_4" }],
};

describe("story assembly pure builders (M8)", () => {
  test("buildEpisodeDocument prunes C# Default values, maps acronyms and keeps language-invariant text", () => {
    const fieldMap: AdvFieldMap = {
      ...DEFAULT_ADV_FIELD_MAP,
      textAssetToPlayer: { ...DEFAULT_ADV_FIELD_MAP.textAssetToPlayer, _metaPayload: "MetaPayload", _advTextID: "AdvTextID" },
    };
    const tables: ScriptTablesBundle = {
      ...SAMPLE_TABLES,
      episode: [
        ...(SAMPLE_TABLES.episode as Array<Record<string, unknown>>),
        { _index: 2, _command: 999, _isNoWait: true, _metaPayload: {}, _advTextID: "0" },
      ],
    };
    const ep = buildEpisodeDocument(tables, makeMediaMap(0), { advFieldMap: fieldMap });

    expect(Object.keys(ep).sort()).toEqual([
      "advId", "asset", "commandCount", "commands", "cuesheets", "master", "resources", "sounds", "text", "title", "videos",
    ].sort());
    expect(ep.commandCount).toBe(3);
    const commands = ep.commands as Array<Record<string, unknown>>;
    const first = commands[0]!;
    expect(first.i).toBe(0);
    expect(first.cmd).toBe("Talk");
    expect(first.raw).toBe(2);
    expect(first.AdvTextID).toBe("t1");
    expect(first.VoiceIDs).toEqual([11, 12, 999]);
    expect(first.voiceCues).toEqual(["voice_001", "voice_002"]);
    expect(first.SeID).toBe(5);
    expect(first.AdvID).toBe(10001);
    expect(first.Parameter2).toBe("P2");
    expect("lines" in first).toBe(false);
    for (const dropped of ["BgmID", "IsNoWait", "IgnoreData", "TargetTextIDs", "TargetName", "Parameter1", "Parameter3", "Duration"]) {
      expect(dropped in first).toBe(false);
    }

    const last = commands[2]!;
    expect(last.cmd).toBe("Cmd999");
    expect(last.IsNoWait).toBe(true);
    expect("MetaPayload" in last && typeof last.MetaPayload === "object" && last.MetaPayload !== null
      && Object.keys(last.MetaPayload as object).length === 0).toBe(true);
    expect(last.AdvTextID).toBe("0");

    expect(ep.sounds).toEqual({
      "11": { _id: 11, _cueName: "voice_001", _cueSheetName: "vs" },
      "12": { _id: 12, _cueName: "voice_002", _cueSheetName: "vs" },
    });
    expect(ep.cuesheets).toEqual({ vs: { _id: "vs", _cueSheetName: "voice_sheet" } });
    expect(ep.videos).toEqual({ "4": { _id: 4, _assetName: "clip_4" } });
    expect((ep.text as Record<string, Record<string, string>>)["t1"]).toEqual({
      japanese: "こんにちは", english: "Hello", traditionalChinese: "你好", simplifiedChinese: "你好", korean: "안녕",
    });

    const master = ep.master as Record<string, unknown>;
    expect(master._titleTextId).toBe("777");
    expect(typeof master._titleTextId).toBe("string");
    expect(master._playbackMode).toBe(0);

    // Language is never an input to buildEpisodeDocument; repeated builds are byte-identical.
    const second = buildEpisodeDocument(tables, makeMediaMap(0), { advFieldMap: fieldMap });
    expect(JSON.stringify(ep)).toBe(JSON.stringify(second));

    // _titleTextID fallback and fallbackMasterText fill when a column is empty.
    const mm = makeMediaMap(0);
    mm.master = { ...mm.master, _titleTextID: "999" } as Record<string, unknown>;
    delete (mm.master as Record<string, unknown>)._titleTextId;
    const ep2 = buildEpisodeDocument({
      ...SAMPLE_TABLES,
      text: [{ _id: "t1", _japanese: "JA only" }],
    }, mm, { fallbackMasterText: { t1: { english: "Fallback EN", ja: "fallback ja" } } });
    expect((ep2.master as Record<string, unknown>)._titleTextId).toBe("999");
    expect(ep2.title).toBeNull();
  });

  test("story, scene, ui and language documents match runtime contracts", () => {
    const mm = makeMediaMap(0);
    const story = buildStoryDocument({ advId: 10001 }, mm);
    expect(story.episode).toBe("episode.json");
    expect(story.scene).toBe("scene.json");
    expect(story.ui).toBe("ui/ui.json");
    expect(story.audio).toEqual({ voice_sheet: "audio/voice_sheet", bgm_sheet: "audio/bgm_sheet" });
    expect(story.models).toEqual({ "Character/Live2D/g/n/model/n": "model_a" });
    expect(story.frames).toBe("frames.json");
    expect(story.chat).toBe("chat.json");
    expect(story.crilips).toBeNull();

    const baseScene = { settings: { playerSettings: { _initializeEpisodes: [] } }, cameraManager: { x: 1 }, stages: { old: { a: 1 } } };
    const scene = buildSceneDocument(baseScene, { stg_new: { nodes: [] } });
    expect((scene.settings as Record<string, unknown>).playerSettings).toEqual({ _initializeEpisodes: [] });
    expect(Object.keys(scene.stages as Record<string, unknown>)).toEqual(["old", "stg_new"]);
    expect("stg_new" in (baseScene.stages as Record<string, unknown>)).toBe(false);

    const ui = buildUiDocument({ nodes: [1], chatStatusTexts: { old: "x" } }, { incoming: "New" });
    expect(ui.chatStatusTexts).toEqual({ incoming: "New" });

    const expectedModes: Record<StoryLanguageCode, [number, string, number]> = {
      ja: [0, "japanese", 0],
      en: [1, "english", -100],
      "zh-Hant": [2, "traditionalChinese", 5],
      "zh-Hans": [3, "simplifiedChinese", 5],
      ko: [4, "korean", 5],
    };
    for (const code of STORY_LANGUAGE_CODES) {
      const doc = buildLanguageDocument(code);
      const [mode, field, lineSpacing] = expectedModes[code];
      expect(doc.format).toBe("ournotes.story-language/1");
      expect(doc.language).toBe(code);
      expect(doc.mode).toBe(mode);
      expect(doc.field).toBe(field);
      expect(doc.lineSpacing).toBe(lineSpacing);
      expect(doc.fonts).toBe("open");
      expect(doc.roles).toEqual({});
    }

    const prefab = { list: [1, 2] };
    const merged = mergeMotionPacksIntoPrefab(prefab, []);
    expect(merged).toEqual(prefab);
    expect(merged).not.toBe(prefab);
  });

  test("buildAssembledStoryBundle assembles ADV and Overlay afterlive bundles with virtual SHA descriptors", async () => {
    const tables = { ...SAMPLE_TABLES, episode: [
      ...(SAMPLE_TABLES.episode as Array<Record<string, unknown>>),
      { _index: 3, _command: 3, _ignoreData: true }, // ignored Delay must not enter requires.commands
    ] };

    const adv = await buildAssembledStoryBundle({
      tables,
      mediaMap: makeMediaMap(0),
      sceneBase: { settings: {}, stages: { stg: {} } },
      uiBase: { nodes: [] },
      language: "zh-Hant",
    });
    expect(adv.manifest.format).toBe("ournotes.story-manifest/2");
    expect(adv.manifest.root).toBe("../");
    expect(adv.manifest.language).toBe("zh-Hant");
    expect(adv.manifest.host).toBeUndefined();
    expect(Object.keys(adv.manifest.languages).sort()).toEqual([...STORY_LANGUAGE_CODES].sort());
    expect(adv.manifest.requires.commands).toEqual(["FadeIn", "In", "MotionLoop", "Talk"]);
    expect(adv.manifest.files["story.json"]).toBeDefined();
    expect(adv.virtualAssets.size).toBeGreaterThan(5);

    // Non-chat/identical chatStatusTexts case: two languages sharing identical ui output share SHA.
    const sameUi = await buildAssembledStoryBundle({
      tables,
      mediaMap: makeMediaMap(0),
      sceneBase: {},
      uiBase: { nodes: [] },
      chatStatusTextsByLang: { ja: {}, en: {}, "zh-Hant": {}, "zh-Hans": {}, ko: {} },
    });
    const uiAssets = new Set(STORY_LANGUAGE_CODES.map((lang) =>
      (sameUi.manifest.languages[lang]!.files["ui/ui.json"] as { asset: string }).asset));
    expect(uiAssets.size).toBe(1);

    const overlayMm = makeMediaMap(1);
    overlayMm.overlay = {
      hostKind: "afterlive",
      simpleUiByLang: { ja: desc("b") },
      simpleFontsByLang: { ja: desc("c") },
    };
    overlayMm.commonMediaFiles["host/host.json"] = desc("a");
    const overlay = await buildAssembledStoryBundle({
      tables,
      mediaMap: overlayMm,
      sceneBase: {},
      uiBase: {},
    });
    expect(overlay.manifest.host).toEqual({ kind: "afterlive", doc: "host/host.json", ui: "ui/simple/ui.json" });
    expect(overlay.manifest.story.playbackMode).toBe(1);
    expect(overlay.manifest.files["host/host.json"]).toBeDefined();
    for (const lang of STORY_LANGUAGE_CODES) {
      const files = overlay.manifest.languages[lang]!.files;
      expect(files["ui/simple/ui.json"]).toBeDefined();
      expect(files["ui/simple/fonts.json"]).toBeDefined();
      expect("ui/simple/ui.json" in overlay.manifest.files).toBe(false);
    }

    const pure = await assembleStoryDocuments({
      tables,
      mediaMap: makeMediaMap(0),
      sceneBase: {},
      uiBase: {},
    });
    expect(pure.manifest.advId).toBe(10001);
    expect(pure.virtualAssets.size).toBe(adv.virtualAssets.size);
  });
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("100-episode TS vs Python (C# EnrichCommands mirror) parity gate", () => {
  test("100/100 episodes have identical command keys and values", () => {
    expect(existsSync(PYTHON_EXE)).toBe(true);
    const worktreeAdvStory = join(ASSETS_WORKTREE, "CSharp", "AdvStory.cs");
    expect(existsSync(worktreeAdvStory)).toBe(true);

    const rand = mulberry32(20261225);
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
    const commandIds = Object.keys(DEFAULT_ADV_FIELD_MAP.commands).map(Number);
    const fieldMap: AdvFieldMap = {
      format: "moenotes.adv-field-map/1",
      commands: { ...DEFAULT_ADV_FIELD_MAP.commands },
      textAssetToPlayer: {
        ...DEFAULT_ADV_FIELD_MAP.textAssetToPlayer,
        _metaPayload: "MetaPayload",
      },
    };

    const categories = ["adv", "overlay", "chat", "multi-character", "motionloop"];
    const coverage = { adv: 0, overlay: 0, chat: 0, "multi-character": 0, motionloop: 0 };
    const episodes: Array<{ episodeRows: Record<string, unknown>[]; soundRows: Record<string, unknown>[] }> = [];

    for (let e = 0; e < 100; e++) {
      const kind = categories[e % categories.length]!;
      coverage[kind as keyof typeof coverage]++;
      const soundRows: Record<string, unknown>[] = Array.from({ length: 12 }, (_, s) => ({
        _id: 1000 + s,
        _cueName: `cue_${e}_${s}`,
        _cueSheetName: s % 2 === 0 ? "voice_sheet" : "bgm_sheet",
        _volume: 1,
        _loop: s % 3 === 0,
      }));
      const rowCount = 8 + Math.floor(rand() * 30);
      const episodeRows: Record<string, unknown>[] = [];
      for (let r = 0; r < rowCount; r++) {
        const command = kind === "chat" && r % 3 === 0
          ? pick([36, 37, 38, 39, 65])
          : kind === "motionloop" && r % 2 === 0
            ? 68
            : pick(commandIds);
        const voiceCount = Math.floor(rand() * 4);
        const voiceIds = voiceCount === 0
          ? []
          : Array.from({ length: voiceCount }, () => (rand() < 0.8 ? 1000 + Math.floor(rand() * 12) : 5555));
        const row: Record<string, unknown> = {
          _index: r,
          _command: command,
          _advTextID: rand() < 0.75 ? `txt_${e}_${r}` : "",
          _voiceIDs: voiceIds,
          _bgmID: pick([0, 0, 42, 77]),
          _seID: pick([0, 0, 15]),
          _advID: e % 7 === 0 ? 20000 + e : 0,
          _isNoWait: rand() < 0.3,
          _ignoreData: rand() < 0.12,
          _ignoreLipSync: rand() < 0.15,
          _duration: pick([0, 0, 0.5, 1.25, 3]),
          _delaySeconds: pick([0, 0.25]),
          _targetName: pick(["", "char_a", "char_b"]),
          _targetAssetName: pick(["", "bg_01", "still_02"]),
          _targetTextIDs: rand() < 0.5 ? [] : [`txt_${e}_${r}`, "txt_extra"],
          _targetChatID: command >= 36 && command <= 39 ? 100 + (r % 5) : 0,
          _motionName: command === 21 || command === 68 ? pick(["Idle", "MotionA", "misc_loop_a"]) : "",
          _expressionName: pick(["", "smile", "sad"]),
          _motionFadeIn: pick([0, 0.2, 0.5]),
          _positionType: pick([0, 0, 1, 2]),
          _targetStatus: pick([0, 0, 1, 2]),
          _parameter1: pick(["", "0.5", "stop", "loop"]),
          _parameter2: pick(["", "P2", "0.75"]),
          _parameter3: pick(["", "3", "left"]),
          _parameter4: pick(["", "0", "1.0"]),
          _key: pick(["", "key_a"]),
          _metaPayload: rand() < 0.4 ? {} : (rand() < 0.5 ? null : { tag: r }),
          _canvasLayers: rand() < 0.7 ? [] : [1],
        };
        episodeRows.push(row);
      }
      episodes.push({ episodeRows, soundRows });
    }

    expect(Object.values(coverage)).toEqual([20, 20, 20, 20, 20]);

    const pyScript = [
      "import json, sys",
      "from updater.story_assembly import enrich_commands_reference",
      "payload = json.load(sys.stdin)",
      "fm = payload['fieldMap']",
      "result = [enrich_commands_reference(e['episodeRows'], e['soundRows'], fm) for e in payload['episodes']]",
      "json.dump(result, sys.stdout, ensure_ascii=False, separators=(',', ':'))",
    ].join("\n");

    const proc = spawnSync(PYTHON_EXE, ["-B", "-c", pyScript], {
      cwd: ASSETS_WORKTREE,
      input: JSON.stringify({ fieldMap, episodes }),
      encoding: "utf-8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
      maxBuffer: 64 * 1024 * 1024,
    });
    if (proc.status !== 0) {
      throw new Error(`Python parity reference failed: ${proc.stderr}`);
    }
    const pyResults = JSON.parse(proc.stdout) as Array<Array<Record<string, unknown>>>;
    expect(pyResults).toHaveLength(100);

    let matched = 0;
    for (let e = 0; e < 100; e++) {
      const ep = episodes[e]!;
      const tsEpisode = buildEpisodeDocument({
        episode: ep.episodeRows,
        text: [],
        sound: ep.soundRows,
        soundCueSheet: [],
        video: [],
      }, makeMediaMap(e % 2 === 1 ? 1 : 0), { advFieldMap: fieldMap });
      const tsCommands = tsEpisode.commands as Array<Record<string, unknown>>;
      expect(tsCommands).toEqual(pyResults[e]!);
      for (let c = 0; c < tsCommands.length; c++) {
        expect(Object.keys(tsCommands[c]!).sort()).toEqual(Object.keys(pyResults[e]![c]!).sort());
      }
      matched++;
    }
    expect(matched).toBe(100);
  }, 60_000);
});
