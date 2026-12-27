import { describe, expect, test } from "bun:test";
import { assetConfig } from "../src/config/assets";
import type { GameServer } from "../src/config/servers";
import type { StoryCategory, StoryViewModel } from "../src/lib/story/data";
import { getStoryScriptTableUrl, type StoryScriptTable } from "../src/lib/story/assets";
import type { ServerFaceted } from "../src/lib/servers/facets";
import {
  buildReleasedStoriesDocument,
  parseExportArgs,
  parseWhitelistNow,
  RELEASED_STORIES_FORMAT,
} from "../scripts/export-released-story-ids";

const NOW = Date.UTC(2026, 9, 27, 12, 0, 0); // 2026-10-27T12:00:00.000Z

function makeStory(
  advId: number,
  asset: string,
  category: StoryCategory,
  startAt: string,
  servers: GameServer[],
  serverVariants?: ServerFaceted<StoryViewModel>["serverVariants"],
): ServerFaceted<StoryViewModel> {
  const base = {
    id: `adv-${advId}`,
    advId,
    category,
    startAt,
    assets: { advEpisodeAsset: asset },
  } as unknown as StoryViewModel;
  return { ...base, servers, ...(serverVariants ? { serverVariants } : {}) };
}

describe("export-released-story-ids whitelist", () => {
  const stories = [
    makeStory(10003, "adv_script_future_10003", "main", "2026/11/10 12:00:00", ["tw", "jp", "en", "kr"]),
    makeStory(10001, "adv_script_main_10001", "main", "2026/10/01 12:00:00", ["tw", "jp", "en", "kr"]),
    makeStory(10002, "adv_script_event_10002", "event", "2026/10/20 12:00:00", ["tw", "jp"], {
      jp: { startAt: "2026/11/01 12:00:00" },
    }),
    makeStory(10004, "adv_script_friend_10004", "friendship", "", ["tw", "jp"]),
    makeStory(10005, "adv_script_live_10005", "live-result", "", ["tw", "jp"]),
    makeStory(10006, "adv_script_tutorial_10006", "tutorial", "null", ["tw", "jp"]),
    makeStory(10007, "adv_script_broken_date_10007", "main", "", ["tw"]),
  ];

  test("excludes future stories and keeps released and untimed categories per server", () => {
    const doc = buildReleasedStoriesDocument(stories, NOW);
    expect(doc.format).toBe(RELEASED_STORIES_FORMAT);
    expect(doc.generatedAt).toBe("2026-10-27T12:00:00.000Z");
    expect(Object.keys(doc.byRegion)).toEqual(["tw", "jp", "en", "kr"]);

    // Future story is released nowhere yet.
    for (const region of ["tw", "jp", "en", "kr"]) {
      expect(doc.byRegion[region]!.advIds).not.toContain(10003);
      expect(doc.byRegion[region]!.assets).not.toContain("adv_script_future_10003");
    }

    for (const region of ["tw", "jp"] as const) {
      for (const id of [10001, 10004, 10005, 10006]) expect(doc.byRegion[region]!.advIds).toContain(id);
      for (const asset of ["adv_script_main_10001", "adv_script_friend_10004", "adv_script_live_10005", "adv_script_tutorial_10006"]) {
        expect(doc.byRegion[region]!.assets).toContain(asset);
      }
    }

    // Untimed categories only pass for servers that actually have the story; bad dates fail closed.
    for (const region of ["en", "kr"] as const) {
      expect(doc.byRegion[region]!.advIds).toEqual([10001]);
    }
    expect(doc.byRegion.tw!.advIds).not.toContain(10007);
    expect(doc.byRegion.tw!.assets).not.toContain("adv_script_broken_date_10007");

    // Output lists are sorted and the whole document is deterministic for a fixed `now`.
    expect(doc.byRegion.tw!.advIds).toEqual([...doc.byRegion.tw!.advIds].sort((a, b) => a - b));
    expect(JSON.stringify(buildReleasedStoriesDocument(stories, NOW))).toBe(JSON.stringify(doc));
  });

  test("a tw-released story that is not yet released in jp only appears in byRegion.tw", () => {
    const doc = buildReleasedStoriesDocument(stories, NOW);
    expect(doc.byRegion.tw!.advIds).toContain(10002);
    expect(doc.byRegion.tw!.assets).toContain("adv_script_event_10002");
    for (const region of ["jp", "en", "kr"]) {
      expect(doc.byRegion[region]!.advIds).not.toContain(10002);
      expect(doc.byRegion[region]!.assets).not.toContain("adv_script_event_10002");
    }
  });

  test("uses per-server variant advEpisodeAsset and assetRegion keys", () => {
    const story = makeStory(10100, "adv_script_tw_name", "main", "2026/10/01 12:00:00", ["tw", "jp"], {
      jp: { startAt: "2026/10/02 12:00:00", assets: { advEpisodeAsset: "adv_script_jp_name" } as StoryViewModel["assets"] },
    });
    const doc = buildReleasedStoriesDocument([story], NOW);
    expect(doc.byRegion.tw!.assets).toEqual(["adv_script_tw_name"]);
    expect(doc.byRegion.jp!.assets).toEqual(["adv_script_jp_name"]);
  });

  test("parses --now and --out flags in both separate and = forms", () => {
    expect(parseWhitelistNow("1793006400000")).toBe(1793006400000);
    expect(parseWhitelistNow("2026-10-27T12:00:00.000Z")).toBe(NOW);
    expect(() => parseWhitelistNow("not-a-date")).toThrow();

    expect(parseExportArgs(["--out", "out/whitelist.json", "--now", "2026-10-27T12:00:00.000Z"]))
      .toEqual({ out: "out/whitelist.json", now: NOW });
    expect(parseExportArgs(["--out=out.json", `--now=${NOW}`])).toEqual({ out: "out.json", now: NOW });
    expect(parseExportArgs([])).toEqual({ out: undefined, now: undefined });
    expect(() => parseExportArgs(["--now"])).toThrow();
  });
});

describe("site.py route paths align with getStoryScriptTableUrl", () => {
  test("static release URLs match site.py routes() keys for all five asset locales", () => {
    const previous = { ...assetConfig };
    const root = "https://cdn.example.test/versions/abc/versions/def";
    try {
      Object.assign(assetConfig, { api: root, releaseRoot: root, region: "tw" });
      const asset = "adv_script_mygo_001_1_01";
      const tables: StoryScriptTable[] = ["Episode", "Text", "Sound", "SoundCueSheet", "Video"];
      for (const [locale, expectedPrefix] of [
        ["zh-CN", "zh-Hans"],
        ["zh-TW", "zh-Hant"],
        ["ja-JP", "jp/ja"],
        ["en-US", "en/en"],
        ["ko-KR", "kr/ko"],
      ] as const) {
        for (const table of tables) {
          const name = `${asset}-${table}`;
          // Exactly what updater/site.py routes() emits: prefix + locale + "/" + key + "/" + name.
          const sitePyRouteKey = `${expectedPrefix}/Adv/Episode/${asset}/${name}/${name}.json`;
          expect(getStoryScriptTableUrl(asset, table, locale)).toBe(`${root}/${sitePyRouteKey}`);
        }
      }
    } finally {
      Object.assign(assetConfig, previous);
    }
  });
});
