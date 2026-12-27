import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getBandSmallIconUrl } from "../src/lib/cards/assets";
import { normalizeItems } from "../src/lib/items/data";
import { formatMasterDate, formatScheduleRange } from "../src/lib/schedule";
import { normalizeStories, type StoryMasterData } from "../src/lib/story/data";
import { BandFilter } from "../src/components/shared/filters/BandFilter";

describe("live audit regression fixes", () => {
  test("formatMasterDate normalizes zh-TW thin spaces to ASCII spaces for SSR hydration parity", () => {
    const formatted = formatMasterDate("2026/12/19 15:00:00", "zh-TW", true, "Asia/Shanghai");
    expect(formatted).toBe("2026/12/19 15:00");
    expect(formatted).not.toContain("\u2009");
    const range = formatScheduleRange("2026/12/19 15:00:00", "2026/12/28 14:59:59", "zh-TW", "Asia/Shanghai");
    expect(range).not.toContain("\u2009");
  });

  test("getBandSmallIconUrl returns empty string for bandId <= 0 and BandFilter skips broken imgs", () => {
    expect(getBandSmallIconUrl(0)).toBe("");
    expect(getBandSmallIconUrl(-1)).toBe("");
    expect(getBandSmallIconUrl(2)).toContain("Band/2/band_small_Icon");
    const html = renderToStaticMarkup(
      <BandFilter
        bands={[{ id: 0, name: "Mixed" }]}
        selectedBands={[]}
        allLabel="All"
      />,
    );
    expect(html).not.toContain("Band/0");
    expect(html).not.toContain("<img");
    expect(html).toContain(">Mixed<");
  });

  test("normalizeItems strips TextMeshPro size tags from names and descriptions", () => {
    const items = normalizeItems(
      [
        {
          id: 68,
          type: 1,
          inventoryDisplayGroup: 1,
          nameTextId: "n68",
          descriptionTextId: "d68",
          imagePath: "",
          orderNum: 1,
          max: 99,
          value: 0,
          startAt: "",
          endAt: "",
          displayTargetIds: [],
        },
      ],
      [
        { id: "n68", simplifiedChinese: "测试道具", japanese: "", english: "", traditionalChinese: "", korean: "" },
        { id: "d68", simplifiedChinese: "<size=30>[DIMENSIONAL OVERLAP]梦限大MewType</size>", japanese: "", english: "", traditionalChinese: "", korean: "" },
      ],
      "zh-CN",
    );
    expect(items[0]?.desc).toBe("[DIMENSIONAL OVERLAP]梦限大MewType");
    expect(items[0]?.searchText).not.toContain("<size");
  });

  test("normalizeStories strips capitalized and unclosed TextMeshPro size tags from chapter descriptions", () => {
    const data: StoryMasterData = {
      texts: [
        { id: "t1", simplifiedChinese: "第一话", japanese: "", english: "", traditionalChinese: "", korean: "" },
        { id: "c1", simplifiedChinese: "光，自指缝间洒落。", japanese: "", english: "", traditionalChinese: "", korean: "" },
        { id: "d1", simplifiedChinese: "<Size=21>被遗忘的旋律", japanese: "", english: "", traditionalChinese: "", korean: "" },
        { id: "b1", simplifiedChinese: "MyGO!!!!!", japanese: "", english: "", traditionalChinese: "", korean: "" },
      ],
      advs: [{ id: 1001, advEpisodeAsset: "adv_script_test_1001", playbackMode: 0, sheetName: "", titleTextId: "t1" }],
      episodes: [
        {
          id: 1,
          advId: 1001,
          chapterId: 7,
          characterId: 0,
          descriptionTextId: "",
          episodeNumber: 1,
          isAnotherEpisode: false,
          isExtraEpisode: false,
          banner: "",
          image: "",
          thumbnail: "",
          characterRank: 0,
          eventPoint: 0,
          eventStoryRewardGroupId: 0,
          isEventSecondHalfEpisode: false,
          storyFriendshipEpisodeId: 0,
          storyRewardGroupId: 0,
          unlockEpisodeNumber: 0,
          playerRank: 0,
          bandRank: 0,
        },
      ],
      chapters: [
        {
          id: 7,
          bandId: 1,
          banner: "",
          image: "",
          icon: "",
          isSpecialStory: false,
          mainCharacterIds: [],
          musicId: 0,
          eventId: 0,
          nameTextId: "c1",
          descriptionTextId: "d1",
          startAt: "",
          endAt: "",
        },
      ],
      friendshipEpisodes: [],
      homeTapEpisodes: [],
      liveResultEpisodes: [],
      homeSpots: [],
      friendships: [],
      characters: [],
      bands: [{ id: 1, nameTextID: "b1", bandNameTextId: "b1", colorCode: "#3388bb", orderNum: 1 }],
    };
    const stories = normalizeStories(data, "zh-CN");
    expect(stories[0]?.chapterDescription).toBe("被遗忘的旋律");
    expect(stories[0]?.chapterDescription).not.toContain("<Size");
  });
});
