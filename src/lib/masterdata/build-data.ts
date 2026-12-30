import { DEFAULT_LOCALE, FALLBACK_LOCALE, SUPPORTED_LOCALES, type AppLocale } from "@/config/locales";
import { PRIMARY_SERVER, type GameServer } from "@/config/servers";
import { serverReleaseFetcher } from "@/lib/assets/release";
import { buildFetch } from "@/lib/build/fetch";
import { getBuildServers } from "@/lib/masterdata/build-servers";
import { buildThemeBandColors, type ThemeBandColor } from "@/lib/masterdata/build-settings";
import {
  eachServer,
  memo,
  mergedList,
  mergedValue,
  perLocaleSearchTexts,
  primaryTextRows,
  table,
  texts,
  titleRow,
  toSearchTextRecord,
} from "@/lib/masterdata/build-core";
import type { ContentSearchEntry } from "@/lib/search/content-entry";
import { mergeServerLists, mergeServerValues, type ServerFaceted, type ServerFacetedValue } from "@/lib/servers/facets";
import {
  normalizeCards,
  type CardViewModel,
  type RawBand,
  type RawCharacter,
  type RawMemberCard,
  type RawText,
} from "@/lib/cards/data";
import {
  normalizeSkill,
  type RawSkillCondition,
  type RawSkillConditionSet,
  type RawSkillCumulativeCondition,
  type RawSkillDefinition,
  type RawSkillEffect,
  type RawSkillIcon,
  type RawSkillTarget,
  type SkillViewModel,
} from "@/lib/cards/skills";
import {
  buildLevelCurve,
  buildMemberCardGrowth,
  type MemberCardGrowth,
  type ParameterRates,
  type RawCardLevel,
  type RawMemberCardAwake,
  type RawMemberCardLevelLimit,
  type RawMemberCardRank,
} from "@/lib/cards/growth";
import type { DeckPowerLookup } from "@/lib/game-api/arena-ranking";
import type { DeckCardLookup } from "@/lib/game-api/music-ranking";
import type { DeckEvent, DeckArenaMusic } from "@/lib/deck/goals";
import type { DeckArenaCatalog } from "@/lib/deck/arena";
import { buildSupportCardGrowth, type RawSupportCardRank, type SupportCardGrowth } from "@/lib/support-cards/growth";
import { getRoutePathById } from "@/lib/route/registry";
import {
  costumeCharacterId,
  isCostumeReleased,
  normalizeCharacterCostumes,
  normalizeCharacters,
  normalizeRankRewards,
  normalizeFriendshipRankRewards,
  characterFriendshipIds,
  type CharacterProgressionData,
  type CharacterViewModel,
  type RawCharacterCostume,
  type RawCharacterCostumeGroup,
  type RawCharacterFriendshipRankReward,
  type RawCharacterRankReward,
  type RawCharacter as RawCharacterDetail,
} from "@/lib/characters/data";
import { normalizeSupportCards, type RawSupportCard, type SupportCardViewModel } from "@/lib/support-cards/data";
import { normalizeSupportSkill, type RawSupportSkillEffect } from "@/lib/support-cards/skills";
import {
  buildMusicLiveDetail,
  normalizeMusic,
  type MusicLiveDetail,
  type MusicViewModel,
  type RawBand as RawMusicBand,
  type RawCharacter as RawMusicCharacter,
  type RawLiveMusicCategory,
  type RawLiveScoreRank,
  type RawMusic,
  type RawMusicScore,
} from "@/lib/music/data";
import type { MusicDifficulty } from "@/lib/music/difficulty";
import {
  buildComboTiers,
  buildScoreRewards,
  fullComboRewards,
  type MusicScoreRewardModel,
  type RawLiveMusicComboReward,
  type RawLiveMusicScoreReward,
} from "@/lib/music/live-rewards";
import { normalizeItems, type ItemViewModel, type RawItem } from "@/lib/items/data";
import {
  normalizeBandItems,
  groupSkillLevelResources,
  type BandItemUpgradesPayload,
  type BandItemViewModel,
  type RawBandItem,
  type RawBandItemLevel,
  type RawBandItemSkillEffect,
  type RawSkillLevelResource,
} from "@/lib/band-items/data";
import { normalizeStamps, type RawStamp, type StampViewModel } from "@/lib/stamps/data";
import { normalizeComics, type ComicViewModel, type RawComic } from "@/lib/comics/data";
import { localizeMasterText, masterTextFieldOrder } from "@/lib/masterdata/localize-text";
import {
  normalizeStories,
  storyNeighbors,
  type RawAdv,
  type RawAdvChat,
  type RawAdvPlayTime,
  type RawAnimeStillSubtitle,
  type RawCharacterFriendship,
  type RawHomeSpot,
  type RawStoryChapter,
  type RawStoryCharacter,
  type RawStoryEpisode,
  type RawStoryFriendshipEpisode,
  type RawStoryHomeSpotTapTalkEpisode,
  type RawStoryLiveResultEpisode,
  type RawStoryLoginLanding,
  type RawStoryReward,
  type StoryNeighbor,
  type StoryViewModel,
} from "@/lib/story/data";
import { fetchAndParseStory, type ParsedStoryScript, type StoryScriptLookups } from "@/lib/story/parser";
import { getStoryScriptTableUrl, type StoryScriptTable } from "@/lib/story/assets";
import { plainRichText } from "@/lib/story/rich-text";
import {
  normalizeGachas,
  toGachaSummary,
  type GachaDetailViewModel,
  type GachaViewModel,
  type RawGacha,
  type RawGachaBonus,
  type RawGachaBonusLot,
  type RawGachaGimmick,
  type RawGachaLot,
  type RawGachaPrize,
  type RawGachaProduct,
  type RawGachaStepUp,
  type RawGachaView,
  type RawGachaViewLabel,
} from "@/lib/gacha/data";
import { buildHomeData, type HomeData, type RawHomeBanner } from "@/lib/home/data";
import { normalizeDegrees, type DegreeViewModel, type RawDegree } from "@/lib/degrees/data";
import { normalizeBackgrounds, type BackgroundViewModel, type RawBackground } from "@/lib/backgrounds/data";
import { createRewardResolver, type RawHomeSpot as RawRewardHomeSpot, type RewardResolver, type RewardViewModel } from "@/lib/rewards/resources";
import {
  normalizeRewardEntries,
  rewardEntrySlug,
  toRewardEntrySummary,
  type RawLimitedMission,
  type RawLimitedMissionGroup,
  type RawLoginBonus,
  type RawLoginBonusSlot,
  type RawMonthlyPass,
  type RawMonthlyPassDailyReward,
  type RawMonthlyPassGroupReward,
  type RawRewardRow,
  type RawSeasonPass,
  type RawSeasonPassLevel,
  type RawSeasonPassLevelReward,
  type RawSeasonPassMission,
  type RewardEntryDetail,
  type RewardEntryKind,
  type RewardEntrySummary,
} from "@/lib/rewards/data";
import {
  normalizeEvents,
  toEventSummary,
  type EventDetailViewModel,
  type EventMissionLookups,
  type EventViewModel,
  type RawChallengeMusic,
  type RawChallengeMusicBoostBonus,
  type RawChallengeMusicRankingReward,
  type RawEvent,
  type RawEventAchievementLoopReward,
  type RawEventAchievementReward,
  type RawEventBoxGacha,
  type RawEventBoxGachaReward,
  type RawEventEffect,
  type RawEventMission,
  type RawEventPickUpCard,
  type RawEventRankingReward,
  type RawLiveEventPoint,
  type RawLiveEventReward,
} from "@/lib/events/data";
import {
  exchangeSearchText,
  normalizeExchanges,
  type ExchangeCategoryViewModel,
  type ExchangeDetailViewModel,
  type NormalizedExchanges,
  type RawExchange,
  type RawExchangeCategory,
  type RawExchangeProduct,
} from "@/lib/exchange/data";
import { exchangePath } from "@/lib/exchange/links";

export type { ContentSearchEntry };

/*
 * Build-time view models of the merged catalog (docs/servers.md). Every `…On(server, locale)` selector computes one
 * server's view from its own MasterData; the exported `getBuild…` selectors merge the build's servers by id, so an
 * entity carries the servers that have it and what differs between them (ServerFaceted). A merged entity is a
 * superset of the plain view model, so pages that do not tell servers apart keep working with the base fields.
 */

export interface CharacterBandModel {
  id: number;
  name: string;
  description: string;
  color: string;
}

export interface CardDetailData {
  card: CardViewModel | null;
  skills: SkillViewModel[];
  growth: MemberCardGrowth;
}

export interface SupportCardDetailData {
  card: SupportCardViewModel | null;
  skills: SkillViewModel[];
  growth: SupportCardGrowth;
}

export interface CharacterDetailData {
  character: CharacterViewModel | null;
  cards: CardViewModel[];
}

export interface StoryDetailData {
  title: string;
  script: ParsedStoryScript | null;
  characters: RawStoryCharacter[];
  texts: RawText[];
  /** The story list entry (episode numbering, chapter, artwork); null for an ADV no story list refers to. */
  story: ServerFaceted<StoryViewModel> | null;
  previous: StoryNeighbor | null;
  next: StoryNeighbor | null;
  /** Servers whose MasterData has the ADV. */
  servers: GameServer[];
  /** The server the script was read from (and whose files it plays): the first of `servers`. */
  server: GameServer;
}

export interface StoryReaderLookup {
  characters: RawStoryCharacter[];
  texts: RawText[];
}

export function cardsOn(server: GameServer, locale: AppLocale): Promise<CardViewModel[]> {
  return memo(`cards:${server}:${locale}`, async () => {
    const [cards, characters, bands, textTable, gekisouSkills] = await Promise.all([
      table<RawMemberCard>("MasterMemberCard.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      table<RawBand>("MasterBand.json", server),
      texts(server),
      table<{ id: number; gekisouMissionType: number }>("MasterGekisouSkill.json", server).catch(() => ({
        _allData: [] as Array<{ id: number; gekisouMissionType: number }>,
      })),
    ]);
    return normalizeCards(cards._allData, characters._allData, bands._allData, textTable._allData, locale, gekisouSkills._allData);
  });
}

export function getBuildCards(locale: AppLocale): Promise<ServerFaceted<CardViewModel>[]> {
  return mergedList(`cards:${locale}`, (server) => cardsOn(server, locale), (card) => card.id);
}

/**
 * Character progression: costumes, rank / friendship rewards, from the MasterCharacterCostume /
 * MasterCharacterRank / MasterCharacterFriendshipRank tables. Voice lines are `/character-voices.json`
 * (build-character-voices.ts), loaded when the page's voice section opens.
 */
export function characterProgressionOn(server: GameServer, locale: AppLocale): Promise<Map<number, CharacterProgressionData>> {
  return memo(`character-progression:${server}:${locale}`, async () => {
    const [
      costumeTable,
      costumeGroupTable,
      rankRewardTable,
      friendshipRewardTable,
      textTable,
      resolve,
      characters,
    ] = await Promise.all([
      table<RawCharacterCostume>("MasterCharacterCostume.json", server),
      table<RawCharacterCostumeGroup>("MasterCharacterCostumeGroup.json", server),
      table<RawCharacterRankReward>("MasterCharacterRankReward.json", server),
      table<RawCharacterFriendshipRankReward>("MasterCharacterFriendshipRankReward.json", server),
      texts(server),
      rewardResolverOn(server, locale),
      table<RawCharacterDetail>("MasterCharacter.json", server),
    ]);
    const friendships = await table<RawCharacterFriendship>("MasterCharacterFriendship.json", server).catch(() => ({ _allData: [] as RawCharacterFriendship[] }));

    const byCharacter = new Map<number, CharacterProgressionData>();

    for (const char of characters._allData) {
      const charId = char.id;

      const costumes = normalizeCharacterCostumes(
        costumeTable._allData.filter((entry) => costumeCharacterId(entry) === charId),
        costumeGroupTable._allData.filter((entry) => costumeCharacterId(entry) === charId),
        textTable._allData,
        locale,
      );

      const rankRewards = normalizeRankRewards(rankRewardTable._allData, charId, resolve);
      const friendshipRewards = normalizeFriendshipRankRewards(friendshipRewardTable._allData, characterFriendshipIds(friendships._allData, charId), resolve);

      byCharacter.set(charId, { costumes, rankRewards, friendshipRewards });
    }

    return byCharacter;
  });
}

export async function getBuildCharacterProgression(
  locale: AppLocale,
  characterId: number,
): Promise<ServerFacetedValue<CharacterProgressionData> | null> {
  const now = Date.now();
  const perServer = await eachServer(async (server) => {
    const map = await characterProgressionOn(server, locale);
    const progression = map.get(characterId);
    if (!progression) return null;
    return { ...progression, costumes: progression.costumes.filter((costume) => isCostumeReleased(costume, now)) };
  });
  return mergeServerValues(perServer);
}

export function supportCardsOn(server: GameServer, locale: AppLocale): Promise<SupportCardViewModel[]> {
  return memo(`support-cards:${server}:${locale}`, async () => {
    const [cards, characters, bands, textTable] = await Promise.all([
      table<RawSupportCard>("MasterSupportCard.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      table<RawBand>("MasterBand.json", server),
      texts(server),
    ]);
    return normalizeSupportCards(cards._allData, characters._allData, bands._allData, textTable._allData, locale);
  });
}

export function getBuildSupportCards(locale: AppLocale): Promise<ServerFaceted<SupportCardViewModel>[]> {
  return mergedList(`support-cards:${locale}`, (server) => supportCardsOn(server, locale), (card) => card.id);
}

export function charactersOn(server: GameServer, locale: AppLocale): Promise<{ characters: CharacterViewModel[]; bands: CharacterBandModel[] }> {
  return memo(`characters:${server}:${locale}`, async () => {
    const [characters, bands, textTable] = await Promise.all([
      table<RawCharacterDetail>("MasterCharacter.json", server),
      table<RawBand & { descriptionTextID?: string; descriptionTextId?: string }>("MasterBand.json", server),
      texts(server),
    ]);
    const normalized = normalizeCharacters(characters._allData, bands._allData, textTable._allData, locale)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const textMap = new Map(textTable._allData.map((entry) => [entry.id, entry]));
    const resolvedBands = bands._allData.map((band) => ({
      id: band.id,
      name: localizeMasterText(textMap.get(band.nameTextID), locale) || band.nameTextID,
      description: localizeMasterText(textMap.get(band.descriptionTextID || band.descriptionTextId || ""), locale),
      color: band.mainColorCode?.trim() || "var(--primary)",
    }));
    return { characters: normalized, bands: resolvedBands };
  });
}

export function getBuildCharacters(locale: AppLocale): Promise<{ characters: ServerFaceted<CharacterViewModel>[]; bands: ServerFaceted<CharacterBandModel>[] }> {
  return memo(`characters:${locale}`, async () => {
    const perServer = await eachServer((server) => charactersOn(server, locale));
    return {
      characters: mergeServerLists(perServer.map(([server, data]) => [server, data.characters] as const), (character) => character.id),
      bands: mergeServerLists(perServer.map(([server, data]) => [server, data.bands] as const), (band) => band.id),
    };
  });
}

const CORE_THEME_LOCALES: readonly AppLocale[] = ["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"];

/**
 * All 13 locales' theme band palettes cached in one epoch-scoped core selector (`theme-bands-by-locale`) so
 * `AppShell` renders (including 404s) avoid firing 14 `memo()` calls or rebuilding UI-only locales per request.
 */
export function getBuildThemeBandsByLocale(): Promise<Partial<Record<AppLocale, readonly ThemeBandColor[]>>> {
  return memo("theme-bands-by-locale", async () => {
    try {
      const coreEntries = await Promise.all(
        CORE_THEME_LOCALES.map(async (code) => {
          const { bands, characters } = await getBuildCharacters(code);
          return [code, buildThemeBandColors(bands, characters)] as const;
        }),
      );
      const byCore = new Map<AppLocale, ThemeBandColor[]>(coreEntries);
      const fallback = byCore.get(FALLBACK_LOCALE) ?? [];
      const out: Partial<Record<AppLocale, readonly ThemeBandColor[]>> = {};
      for (const code of SUPPORTED_LOCALES) {
        out[code] = byCore.get(code) ?? fallback;
      }
      return out;
    } catch {
      return {};
    }
  });
}

export function musicOn(server: GameServer, locale: AppLocale): Promise<MusicViewModel[]> {
  return memo(`music:${server}:${locale}`, async () => {
    const [music, scores, characters, bands, textTable, sounds, cueSheets, events, challengeMusic] = await Promise.all([
      table<RawMusic>("MasterLiveMusic.json", server),
      table<RawMusicScore>("MasterLiveMusicScore.json", server),
      table<RawMusicCharacter>("MasterCharacter.json", server),
      table<RawMusicBand>("MasterBand.json", server),
      texts(server),
      table<{ id: number; cueName: string; soundCueSheetID: number }>("MasterSound.json", server),
      table<{ id: number; cueSheetName: string }>("MasterSoundCueSheet.json", server),
      table<RawEvent>("MasterEvent.json", server).catch(() => ({ _allData: [] as RawEvent[] })),
      table<RawChallengeMusic>("MasterChallengeMusic.json", server).catch(() => ({ _allData: [] as RawChallengeMusic[] })),
    ]);
    const sheetNames = new Map(cueSheets._allData.map((sheet) => [sheet.id, sheet.cueSheetName]));
    const soundCues = sounds._allData.map((sound) => ({ id: sound.id, cueName: sound.cueName, cueSheetName: sheetNames.get(sound.soundCueSheetID) ?? "" }));
    return normalizeMusic(music._allData, scores._allData, characters._allData, bands._allData, textTable._allData, locale, soundCues, {
      events: events._allData,
      challengeMusic: challengeMusic._allData,
    });
  });
}

export function getBuildMusic(locale: AppLocale): Promise<ServerFaceted<MusicViewModel>[]> {
  return mergedList(`music:${locale}`, (server) => musicOn(server, locale), (song) => song.id);
}

export function itemsOn(server: GameServer, locale: AppLocale): Promise<ItemViewModel[]> {
  return memo(`items:${server}:${locale}`, async () => {
    const [items, textTable] = await Promise.all([
      table<RawItem>("MasterItem.json", server),
      texts(server),
    ]);
    return normalizeItems(items._allData, textTable._allData, locale);
  });
}

export function getBuildItems(locale: AppLocale): Promise<ServerFaceted<ItemViewModel>[]> {
  return mergedList(`items:${locale}`, (server) => itemsOn(server, locale), (item) => item.id);
}

export function bandItemsOn(server: GameServer, locale: AppLocale): Promise<BandItemViewModel[]> {
  return memo(`band-items:${server}:${locale}`, async () => {
    const [items, levels, skillEffects, bands, textTable] = await Promise.all([
      table<RawBandItem>("MasterBandItem.json", server),
      table<RawBandItemLevel>("MasterBandItemLevel.json", server),
      table<RawBandItemSkillEffect>("MasterBandItemSkillEffect.json", server),
      table<RawBand>("MasterBand.json", server),
      texts(server),
    ]);
    return normalizeBandItems(items._allData, levels._allData, skillEffects._allData, bands._allData, textTable._allData, locale);
  });
}

export function getBuildBandItems(locale: AppLocale): Promise<ServerFaceted<BandItemViewModel>[]> {
  return mergedList(`band-items:${locale}`, (server) => bandItemsOn(server, locale), (item) => item.id);
}

/**
 * Body of `/band-item-upgrades.json`. Only the groups band items use are kept (the shared table also holds member and
 * support card costs). Servers whose groups serialize identically share one `groupSets` entry; material names are
 * read from the primary server's MasterText, the same source the search index titles use.
 */
export function getBuildBandItemUpgrades(): Promise<BandItemUpgradesPayload> {
  return memo("band-item-upgrades", async () => {
    const [rows, primaryItems] = await Promise.all([primaryTextRows(), table<RawItem>("MasterItem.json", PRIMARY_SERVER)]);
    const itemById = new Map(primaryItems._allData.map((item) => [item.id, item]));
    const payload: BandItemUpgradesPayload = { items: {}, groupSets: [], servers: {} };
    const setIndexByJson = new Map<string, number>();
    const usedItems = new Set<number>();

    for (const [server, [bandItems, resources]] of await eachServer((server) => Promise.all([
      table<RawBandItem>("MasterBandItem.json", server),
      table<RawSkillLevelResource>("MasterSkillLevelResource.json", server),
    ]))) {
      const wanted = new Set(bandItems._allData.map((item) => item.resourceGroupId));
      const groups = groupSkillLevelResources(resources._allData.filter((row) => wanted.has(row.group)));
      const json = JSON.stringify(groups);
      let index = setIndexByJson.get(json);
      if (index === undefined) {
        index = payload.groupSets.push(groups) - 1;
        setIndexByJson.set(json, index);
        for (const steps of Object.values(groups)) for (const [, costs] of steps) for (const [itemId] of costs) usedItems.add(itemId);
      }
      payload.servers[server] = index;
    }

    for (const itemId of [...usedItems].sort((a, b) => a - b)) {
      const item = itemById.get(itemId);
      payload.items[String(itemId)] = { name: titleRow(rows, item?.nameTextId), imagePath: item?.imagePath ?? "" };
    }
    return payload;
  });
}

export function gachaDetailsOn(server: GameServer, locale: AppLocale): Promise<GachaDetailViewModel[]> {
  return memo(`gacha-details:${server}:${locale}`, async () => {
    const [gachas, lots, prizes, views, products, cards, supportCards, items, textTable, bonuses, bonusLots, stepUps, gimmicks, viewLabels, resolveReward] = await Promise.all([
      table<RawGacha>("MasterGacha.json", server),
      table<RawGachaLot>("MasterGachaLot.json", server),
      table<RawGachaPrize>("MasterGachaPrize.json", server),
      table<RawGachaView>("MasterGachaView.json", server),
      table<RawGachaProduct>("MasterGachaProduct.json", server),
      cardsOn(server, locale),
      supportCardsOn(server, locale),
      itemsOn(server, locale),
      texts(server),
      table<RawGachaBonus>("MasterGachaBonus.json", server),
      table<RawGachaBonusLot>("MasterGachaBonusLot.json", server),
      table<RawGachaStepUp>("MasterGachaStepUp.json", server),
      table<RawGachaGimmick>("MasterGachaGimmick.json", server),
      table<RawGachaViewLabel>("MasterGachaViewLabel.json", server).catch(() => ({ _allData: [] as RawGachaViewLabel[] })),
      rewardResolverOn(server, locale),
    ]);
    return normalizeGachas(gachas._allData, lots._allData, prizes._allData, views._allData, products._allData, cards, supportCards, items, textTable._allData, locale, {
      bonuses: bonuses._allData,
      bonusLots: bonusLots._allData,
      stepUps: stepUps._allData,
      gimmicks: gimmicks._allData,
      viewLabels: viewLabels._allData,
      resolveReward,
    });
  });
}

export function gachasOn(server: GameServer, locale: AppLocale): Promise<GachaViewModel[]> {
  return memo(`gachas:${server}:${locale}`, async () => (await gachaDetailsOn(server, locale)).map(toGachaSummary));
}

export function getBuildGachas(locale: AppLocale): Promise<ServerFaceted<GachaViewModel>[]> {
  return mergedList(`gachas:${locale}`, (server) => gachasOn(server, locale), (gacha) => gacha.id);
}

export function getBuildGachaDetail(locale: AppLocale, gachaId: number): Promise<ServerFacetedValue<GachaDetailViewModel> | null> {
  return mergedValue(`gacha-detail:${locale}:${gachaId}`, async (server) => (await gachaDetailsOn(server, locale)).find((gacha) => gacha.id === gachaId) ?? null);
}

export function homeOn(server: GameServer, locale: AppLocale): Promise<HomeData> {
  return memo(`home:${server}:${locale}`, async () => {
    const [banners, gachas, rewards, music, cards, supportCards, events, { characters }, gachaDetails, exchanges, chapters, textTable, shops, shopProducts, stories] = await Promise.all([
      table<RawHomeBanner>("MasterHomeBanner.json", server),
      gachasOn(server, locale),
      rewardEntriesOn(server, locale),
      musicOn(server, locale),
      cardsOn(server, locale),
      supportCardsOn(server, locale),
      eventsOn(server, locale),
      charactersOn(server, locale),
      gachaDetailsOn(server, locale),
      exchangesOn(server, locale),
      table<RawStoryChapter>("MasterStoryChapter.json", server),
      texts(server),
      table<{ id: number; nameTextId: string }>("MasterShop.json", server).catch(() => ({ _allData: [] as Array<{ id: number; nameTextId: string }> })),
      table<{ shopId: number; resourceType: number; resourceId: number }>("MasterShopProduct.json", server).catch(() => ({ _allData: [] as Array<{ shopId: number; resourceType: number; resourceId: number }> })),
      storiesOn(server, locale),
    ]);
    // Banner targets: exchange shops (displayType 3, 11), story chapters (1), shop packs (4); birthday stories.
    const textMap = new Map(textTable._allData.map((entry) => [entry.id, entry]));
    const productsByShop = new Map<number, Array<{ resourceType: number; resourceId: number }>>();
    for (const product of shopProducts._allData) {
      const list = productsByShop.get(product.shopId) ?? [];
      list.push({ resourceType: product.resourceType, resourceId: product.resourceId });
      productsByShop.set(product.shopId, list);
    }
    // A character's first birthday story (list order) opens from the home page's birthday entry.
    const birthdayStories = new Map<number, number>();
    for (const story of stories) {
      const characterId = story.birthday?.characterId;
      if (characterId && !birthdayStories.has(characterId)) birthdayStories.set(characterId, story.advId);
    }
    return buildHomeData(banners._allData, gachas, rewards, music, cards, supportCards, Date.now(), {
      events,
      characters,
      gachaPickups: gachaDetails.map((gacha) => ({ id: gacha.id, pickupMemberIds: gacha.pickupMemberIds })),
      targets: {
        exchanges: new Map(exchanges.details.map((exchange) => [exchange.id, { id: exchange.id, title: exchange.name, link: { routeId: "exchange", detailId: exchange.id } }])),
        chapters: chapters._allData.map((chapter) => ({ id: chapter.id, banner: chapter.banner, title: localizeMasterText(textMap.get(chapter.nameTextId), locale) })),
        shops: new Map(shops._allData.map((shop) => [shop.id, { title: localizeMasterText(textMap.get(shop.nameTextId), locale), products: productsByShop.get(shop.id) ?? [] }])),
        birthdayStories,
      },
    });
  });
}

/** Every build server has a home page; the primary server's supplies the base. */
export async function getBuildHomeData(locale: AppLocale): Promise<ServerFacetedValue<HomeData>> {
  return (await mergedValue(`home:${locale}`, (server) => homeOn(server, locale)))!;
}

export function degreesOn(server: GameServer, locale: AppLocale): Promise<DegreeViewModel[]> {
  return memo(`degrees:${server}:${locale}`, async () => {
    const [degrees, characters, textTable, rankRewards] = await Promise.all([
      table<RawDegree>("MasterDegree.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      texts(server),
      // Unlock conditions: the character rank rewards that hand a title out (resourceType 17).
      table<RawCharacterRankReward>("MasterCharacterRankReward.json", server).catch(() => ({ _allData: [] as RawCharacterRankReward[] })),
    ]);
    return normalizeDegrees(degrees._allData, characters._allData, textTable._allData, locale, rankRewards._allData);
  });
}

export function getBuildDegrees(locale: AppLocale): Promise<ServerFaceted<DegreeViewModel>[]> {
  return mergedList(`degrees:${locale}`, (server) => degreesOn(server, locale), (degree) => degree.id);
}

export function backgroundsOn(server: GameServer, locale: AppLocale): Promise<BackgroundViewModel[]> {
  return memo(`backgrounds:${server}:${locale}`, async () => {
    const [backgrounds, textTable] = await Promise.all([
      table<RawBackground>("MasterBackground.json", server),
      texts(server),
    ]);
    return normalizeBackgrounds(backgrounds._allData, textTable._allData, locale);
  });
}

export function getBuildBackgrounds(locale: AppLocale): Promise<ServerFaceted<BackgroundViewModel>[]> {
  return mergedList(`backgrounds:${locale}`, (server) => backgroundsOn(server, locale), (background) => background.id);
}

/** Names and artwork of the resources a server's rewards hand out (MasterData resourceType / resourceId). */
export function rewardResolverOn(server: GameServer, locale: AppLocale): Promise<RewardResolver> {
  return memo(`reward-resolver:${server}:${locale}`, async () => {
    const [items, cards, supportCards, music, stamps, degrees, spots, textTable] = await Promise.all([
      itemsOn(server, locale),
      cardsOn(server, locale),
      supportCardsOn(server, locale),
      musicOn(server, locale),
      stampsOn(server, locale),
      degreesOn(server, locale),
      table<RawRewardHomeSpot>("MasterHomeSpot.json", server),
      texts(server),
    ]);
    return createRewardResolver({ items, cards, supportCards, music, stamps, degrees, spots: spots._allData, texts: textTable._allData }, locale);
  });
}

export function rewardEntryDetailsOn(server: GameServer, locale: AppLocale): Promise<RewardEntryDetail[]> {
  return memo(`reward-entries:${server}:${locale}`, async () => {
    const [
      resolve, music, textTable,
      seasonPasses, seasonPassLevels, seasonPassLevelRewards, seasonPassRewards, seasonPassMissions,
      missionGroups, missions, missionRewards, loginBonuses, loginBonusSlots,
      exchanges, chapters, episodes, advs, bands, characters,
      monthlyPasses, monthlyPassDailyRewards, monthlyPassFirstTimeRewards, monthlyPassContinuationRewards,
    ] = await Promise.all([
      rewardResolverOn(server, locale),
      musicOn(server, locale),
      texts(server),
      table<RawSeasonPass>("MasterSeasonPass.json", server),
      table<RawSeasonPassLevel>("MasterSeasonPassLevel.json", server),
      table<RawSeasonPassLevelReward>("MasterSeasonPassLevelReward.json", server),
      table<RawRewardRow>("MasterSeasonPassReward.json", server),
      table<RawSeasonPassMission>("MasterSeasonPassMission.json", server),
      table<RawLimitedMissionGroup>("MasterLimitedMissionGroup.json", server),
      table<RawLimitedMission>("MasterLimitedMission.json", server),
      table<RawRewardRow>("MasterMissionReward.json", server),
      table<RawLoginBonus>("MasterLoginBonus.json", server),
      table<RawLoginBonusSlot>("MasterLoginBonusSlot.json", server),
      table<{ id: number; nameTextId: string }>("MasterExchange.json", server),
      table<{ id: number; nameTextId: string }>("MasterStoryChapter.json", server),
      table<{ id: number; episodeNumber: number; advId: number }>("MasterStoryEpisode.json", server),
      table<{ id: number; titleTextId: string }>("MasterAdv.json", server),
      table<RawBand>("MasterBand.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      // Monthly passes: newer tables, read as empty where a server lacks them or serves them broken.
      table<RawMonthlyPass>("MasterMonthlyPass.json", server).catch(() => ({ _allData: [] as RawMonthlyPass[] })),
      table<RawMonthlyPassDailyReward>("MasterMonthlyPassDailyReward.json", server).catch(() => ({ _allData: [] as RawMonthlyPassDailyReward[] })),
      table<RawMonthlyPassGroupReward>("MasterMonthlyPassFirstTimeReward.json", server).catch(() => ({ _allData: [] as RawMonthlyPassGroupReward[] })),
      table<RawMonthlyPassGroupReward>("MasterMonthlyPassContinuationReward.json", server).catch(() => ({ _allData: [] as RawMonthlyPassGroupReward[] })),
    ]);
    return normalizeRewardEntries({
      seasonPasses: seasonPasses._allData,
      seasonPassLevels: seasonPassLevels._allData,
      seasonPassLevelRewards: seasonPassLevelRewards._allData,
      seasonPassRewards: seasonPassRewards._allData,
      seasonPassMissions: seasonPassMissions._allData,
      missionGroups: missionGroups._allData,
      missions: missions._allData,
      missionRewards: missionRewards._allData,
      loginBonuses: loginBonuses._allData,
      loginBonusSlots: loginBonusSlots._allData,
      monthlyPasses: monthlyPasses._allData,
      monthlyPassDailyRewards: monthlyPassDailyRewards._allData,
      monthlyPassFirstTimeRewards: monthlyPassFirstTimeRewards._allData,
      monthlyPassContinuationRewards: monthlyPassContinuationRewards._allData,
      exchanges: exchanges._allData,
      chapters: chapters._allData,
      episodes: episodes._allData,
      advs: advs._allData,
      bands: bands._allData,
      characters: characters._allData,
      music: music.map((song) => ({ id: song.id, title: song.title })),
      texts: textTable._allData,
    }, resolve, locale);
  });
}

export function rewardEntriesOn(server: GameServer, locale: AppLocale): Promise<RewardEntrySummary[]> {
  return memo(`reward-summaries:${server}:${locale}`, async () => (await rewardEntryDetailsOn(server, locale)).map(toRewardEntrySummary));
}

export function getBuildRewardEntries(locale: AppLocale): Promise<ServerFaceted<RewardEntrySummary>[]> {
  return mergedList(`reward-summaries:${locale}`, (server) => rewardEntriesOn(server, locale), (entry) => entry.slug);
}

export function getBuildRewardEntryDetail(locale: AppLocale, slug: string): Promise<ServerFacetedValue<RewardEntryDetail> | null> {
  return mergedValue(`reward-entry:${locale}:${slug}`, async (server) => (await rewardEntryDetailsOn(server, locale)).find((entry) => entry.slug === slug) ?? null);
}

export function eventDetailsOn(server: GameServer, locale: AppLocale): Promise<EventDetailViewModel[]> {
  return memo(`event-details:${server}:${locale}`, async () => {
    const [
      events, effects, pickUpCards, achievementRewards, loopRewards, livePoints, liveRewards, challengePoints, challengeRewards, rewards,
      eventMissions, exchanges, chapters, episodesRaw, advs, boxGachas, boxGachaRewards, rankingRewards, challengeMusic, challengeBoosts, challengeMusicRanking,
      characters, bands, textTable, resolve, cards, supportCards, music, stories,
      rawGachas, gachaLots, gachaPrizes, gachaSummaries, homeBanners,
    ] = await Promise.all([
      table<RawEvent>("MasterEvent.json", server),
      table<RawEventEffect>("MasterEventEffect.json", server),
      table<RawEventPickUpCard>("MasterEventPickUpCard.json", server),
      table<RawEventAchievementReward>("MasterEventAchievementReward.json", server),
      table<RawEventAchievementLoopReward>("MasterEventAchievementLoopReward.json", server),
      table<RawLiveEventPoint>("MasterLiveEventPoint.json", server),
      table<RawLiveEventReward>("MasterLiveEventReward.json", server),
      table<RawLiveEventPoint>("MasterChallengeLiveEventPoint.json", server),
      table<RawLiveEventReward>("MasterChallengeLiveEventReward.json", server),
      table<RawRewardRow>("MasterReward.json", server),
      table<RawEventMission>("MasterEventMission.json", server),
      table<RawExchange>("MasterExchange.json", server),
      table<RawStoryChapter>("MasterStoryChapter.json", server),
      table<RawStoryEpisode>("MasterStoryEpisode.json", server),
      table<RawAdv>("MasterAdv.json", server),
      table<RawEventBoxGacha>("MasterEventBoxGacha.json", server),
      table<RawEventBoxGachaReward>("MasterEventBoxGachaReward.json", server),
      table<RawEventRankingReward>("MasterEventRankingReward.json", server),
      table<RawChallengeMusic>("MasterChallengeMusic.json", server),
      table<RawChallengeMusicBoostBonus>("MasterChallengeMusicBoostBonus.json", server),
      table<RawChallengeMusicRankingReward>("MasterChallengeMusicRankingReward.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      table<RawBand>("MasterBand.json", server),
      texts(server),
      rewardResolverOn(server, locale),
      cardsOn(server, locale),
      supportCardsOn(server, locale),
      musicOn(server, locale),
      storiesOn(server, locale),
      // The gachas featuring each event's cards (relatedGachas).
      table<RawGacha>("MasterGacha.json", server),
      table<RawGachaLot>("MasterGachaLot.json", server),
      table<RawGachaPrize>("MasterGachaPrize.json", server),
      gachasOn(server, locale),
      table<RawHomeBanner>("MasterHomeBanner.json", server).catch(() => ({ _allData: [] as RawHomeBanner[] })),
    ]);
    const missionLookups: EventMissionLookups = {
      exchanges: exchanges._allData,
      chapters: chapters._allData,
      episodes: episodesRaw._allData,
      advs: advs._allData.map((adv) => ({ id: adv.id, nameTextId: adv.titleTextId })),
    };
    const gachaNames = new Map(gachaSummaries.map((gacha) => [gacha.id, gacha]));
    return normalizeEvents({
      events: events._allData,
      effects: effects._allData,
      pickUpCards: pickUpCards._allData,
      achievementRewards: achievementRewards._allData,
      loopRewards: loopRewards._allData,
      livePoints: livePoints._allData,
      liveRewards: liveRewards._allData,
      challengePoints: challengePoints._allData,
      challengeRewards: challengeRewards._allData,
      eventMissions: eventMissions._allData,
      missionLookups,
      boxGachas: boxGachas._allData,
      boxGachaRewards: boxGachaRewards._allData,
      rankingRewards: rankingRewards._allData,
      challengeMusic: challengeMusic._allData,
      challengeBoostBonuses: challengeBoosts._allData,
      challengeMusicRankingRewards: challengeMusicRanking._allData,
      rewards: rewards._allData,
      characters: characters._allData,
      bands: bands._allData,
      texts: textTable._allData,
      homeBanners: homeBanners._allData,
    }, {
      cards, supportCards, music, stories,
      gachas: {
        gachas: rawGachas._allData.flatMap((gacha) => {
          const summary = gachaNames.get(gacha.id);
          return summary ? [{ id: gacha.id, name: summary.name, bannerPath: summary.bannerPath, startAt: summary.startAt, endAt: summary.endAt, lotGroupId: gacha.lotGroupId }] : [];
        }),
        lots: gachaLots._allData,
        prizes: gachaPrizes._allData,
      },
    }, resolve, locale);
  });
}

export function eventsOn(server: GameServer, locale: AppLocale): Promise<EventViewModel[]> {
  return memo(`events:${server}:${locale}`, async () => (await eventDetailsOn(server, locale)).map(toEventSummary));
}

export function getBuildEvents(locale: AppLocale): Promise<ServerFaceted<EventViewModel>[]> {
  return mergedList(`events:${locale}`, (server) => eventsOn(server, locale), (event) => event.id);
}

/** Per server, the events the deck page offers event goals for, with their challenge songs and effect templates. */
export function getBuildDeckEvents(locale: AppLocale): Promise<{ server: GameServer; events: DeckEvent[] }[]> {
  return memo(`deck-events:${locale}`, async () => (await eachServer(async (server) => {
    const [events, challengeMusics, tryMusics, rawEffects, summaries] = await Promise.all([
      table<RawEvent>("MasterEvent.json", server),
      table<RawChallengeMusic>("MasterChallengeMusic.json", server),
      table<{ id: number; eventId: number; liveMusicId: number; liveMusicType?: number }>("MasterTryMusic.json", server).catch(() => ({
        _allData: [] as { id: number; eventId: number; liveMusicId: number; liveMusicType?: number }[],
      })),
      table<RawEventEffect>("MasterEventEffect.json", server).catch(() => ({ _allData: [] as RawEventEffect[] })),
      eventsOn(server, locale),
    ]);
    return events._allData.map((event): DeckEvent => {
      const effects = rawEffects._allData
        .filter((row) => row.eventId === event.id && (row.resourceTypeConstraint === 2 || row.resourceTypeConstraint === 3) && (row.eventBonusType === 0 || row.eventBonusType === 1 || row.eventBonusType === 2) && row.tagId === 0)
        .map((row) => ({
          resourceType: row.resourceTypeConstraint as 2 | 3,
          characterId: row.characterId,
          bandId: row.bandId,
          cardType: row.cardType,
          tagId: 0 as const,
          memberCardId: row.memberCardId,
          supportCardId: row.supportCardId,
          bonusType: row.eventBonusType as 0 | 1 | 2,
          perRank: [
            row.rank1EffectValue,
            row.rank2EffectValue,
            row.rank3EffectValue,
            row.rank4EffectValue,
            row.rank5EffectValue,
          ] as const,
        }));
      const eventTryMusics = tryMusics._allData.filter((row) => row.eventId === event.id).map((row) => ({
        id: row.id,
        musicId: row.liveMusicId,
        ...(typeof row.liveMusicType === "number" && ((row.liveMusicType >= 1 && row.liveMusicType <= 5) || row.liveMusicType === 99)
          ? { musicType: row.liveMusicType }
          : {}),
      }));
      return {
        id: event.id,
        name: summaries.find((summary) => summary.id === event.id)?.name ?? String(event.id),
        startAt: event.startAt,
        endAt: event.endAt,
        itemId: event.eventItemId || null,
        challengeMusics: challengeMusics._allData.filter((row) => row.eventId === event.id).map((row) => ({
          id: row.id,
          musicId: row.liveMusicId,
          ...(typeof row.musicType === "number" && ((row.musicType >= 1 && row.musicType <= 5) || row.musicType === 99)
            ? { musicType: row.musicType }
            : {}),
        })),
        ...(eventTryMusics.length > 0 ? { tryMusics: eventTryMusics } : {}),
        ...(effects.length > 0 ? { effects } : {}),
      };
    });
  })).map(([server, events]) => ({ server, events })));
}

/** Arena songs and 1.1.0.100+ Gekiso Arena league/regulation schedules per server. */
export function getBuildDeckArenas(): Promise<{ server: GameServer; songs: DeckArenaMusic[]; catalog?: DeckArenaCatalog }[]> {
  return memo("deck-arenas", async () => (await eachServer(async server => {
    const [rows, seasons, leagues, regulations] = await Promise.all([
      table<{ id: number; liveMusicId: number }>("MasterArenaMusic.json", server).catch(() => ({ _allData: [] as Array<{ id: number; liveMusicId: number }> })),
      table<{ id: number; startAt: string; endAt: string }>("MasterArenaSeason.json", server).catch(() => null),
      table<{ id: number; bandId: number; startAt: string }>("MasterArenaLeague.json", server).catch(() => null),
      table<{ id: number; leagueId: number; liveMusicType: number; gekisouMission1: number; gekisouMission2: number; gekisouMission3: number; startAt: string; endAt: string }>("MasterArenaLeagueRegulation.json", server).catch(() => null),
    ]);
    const songs = rows._allData.map(row => ({ id: row.id, musicId: row.liveMusicId }));
    const catalog: DeckArenaCatalog | undefined = seasons && leagues && regulations ? {
      seasons: seasons._allData.map(row => ({ id: Number(row.id), startAt: String(row.startAt ?? ""), endAt: String(row.endAt ?? "") })),
      leagues: leagues._allData.map(row => ({ id: Number(row.id), bandId: Number(row.bandId), startAt: String(row.startAt ?? "") })),
      regulations: regulations._allData.map(row => ({
        id: Number(row.id),
        leagueId: Number(row.leagueId),
        musicType: Number(row.liveMusicType),
        missions: [Number(row.gekisouMission1), Number(row.gekisouMission2), Number(row.gekisouMission3)],
        startAt: String(row.startAt ?? ""),
        endAt: String(row.endAt ?? ""),
      })),
    } : undefined;
    return { songs, ...(catalog ? { catalog } : {}) };
  })).map(([server, data]) => ({ server, ...data })));
}

export function getBuildEventDetail(locale: AppLocale, eventId: number): Promise<ServerFacetedValue<EventDetailViewModel> | null> {
  return mergedValue(`event-detail:${locale}:${eventId}`, async (server) => (await eventDetailsOn(server, locale)).find((event) => event.id === eventId) ?? null);
}

export function stampsOn(server: GameServer, locale: AppLocale): Promise<StampViewModel[]> {
  return memo(`stamps:${server}:${locale}`, async () => {
    const [stamps, characters, textTable] = await Promise.all([
      table<RawStamp>("MasterStamp.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      texts(server),
    ]);
    return normalizeStamps(stamps._allData, characters._allData, textTable._allData, locale);
  });
}

export function getBuildStamps(locale: AppLocale): Promise<ServerFaceted<StampViewModel>[]> {
  return mergedList(`stamps:${locale}`, (server) => stampsOn(server, locale), (stamp) => stamp.id);
}

export function exchangesOn(server: GameServer, locale: AppLocale): Promise<NormalizedExchanges> {
  return memo(`exchanges:${server}:${locale}`, async () => {
    const [exchanges, categories, products, items, events, gachas, resolve, textTable] = await Promise.all([
      table<RawExchange>("MasterExchange.json", server),
      table<RawExchangeCategory>("MasterExchangeCategory.json", server),
      table<RawExchangeProduct>("MasterExchangeProduct.json", server),
      itemsOn(server, locale),
      // Only names and the event item: the event and gacha lists are built for their own pages anyway.
      eventDetailsOn(server, locale),
      gachasOn(server, locale),
      rewardResolverOn(server, locale),
      texts(server),
    ]);
    return normalizeExchanges({
      exchanges: exchanges._allData,
      categories: categories._allData,
      products: products._allData,
      items,
      events: events.map((event) => ({ id: event.id, name: event.name, eventItemId: event.eventItem?.id ?? 0 })),
      gachas: gachas.map((gacha) => ({ id: gacha.id, name: gacha.name })),
      texts: textTable._allData,
      resolve,
    }, locale);
  });
}

/** Exchange categories with their shops (the products only appear on each shop's own page). */
export function getBuildExchange(locale: AppLocale): Promise<ServerFaceted<ExchangeCategoryViewModel>[]> {
  return mergedList(`exchanges:${locale}`, async (server) => (await exchangesOn(server, locale)).categories, (category) => category.id);
}

/** Every shop of every server, for the detail pages' params, breadcrumbs and the site search. */
export function getBuildExchangeSummaries(locale: AppLocale): Promise<ServerFaceted<ExchangeDetailViewModel>[]> {
  return mergedList(`exchange-details:${locale}`, async (server) => (await exchangesOn(server, locale)).details, (exchange) => exchange.id);
}

export function getBuildExchangeDetail(locale: AppLocale, exchangeId: number): Promise<ServerFacetedValue<ExchangeDetailViewModel> | null> {
  return mergedValue(`exchange-detail:${locale}:${exchangeId}`, async (server) => (await exchangesOn(server, locale)).details.find((exchange) => exchange.id === exchangeId) ?? null);
}

export function comicsOn(server: GameServer, locale: AppLocale): Promise<ComicViewModel[]> {
  return memo(`comics:${server}:${locale}`, async () => {
    const [comics, characters, textTable] = await Promise.all([
      table<RawComic>("MasterLoadingComics.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      texts(server),
    ]);
    return normalizeComics(comics._allData, characters._allData, textTable._allData, locale);
  });
}

export function getBuildComics(locale: AppLocale): Promise<ServerFaceted<ComicViewModel>[]> {
  return mergedList(`comics:${locale}`, (server) => comicsOn(server, locale), (comic) => comic.id);
}

/** Band names of every server (the base name where they differ). */
export function getBuildBandNames(locale: AppLocale): Promise<Array<[number, string]>> {
  return memo(`band-names:${locale}`, async () => {
    const perServer = await eachServer(async (server) => {
      const [bands, textTable] = await Promise.all([
        table<RawBand>("MasterBand.json", server),
        texts(server),
      ]);
      const textMap = new Map(textTable._allData.map((entry) => [entry.id, entry]));
      return bands._allData.map((band) => ({ id: band.id, name: localizeMasterText(textMap.get(band.nameTextID), locale) || `Band ${band.id}` }));
    });
    return mergeServerLists(perServer, (band) => band.id).map((band): [number, string] => [band.id, band.name]);
  });
}

export function storiesOn(server: GameServer, locale: AppLocale): Promise<StoryViewModel[]> {
  return memo(`stories:${server}:${locale}`, async () => {
    const [chapters, episodes, friendshipEpisodes, homeTapEpisodes, liveResultEpisodes, advs, homeSpots, friendships, characters, bands, textTable, events, loginLandings, playTimes, storyRewards, resolveReward] = await Promise.all([
      table<RawStoryChapter>("MasterStoryChapter.json", server),
      table<RawStoryEpisode>("MasterStoryEpisode.json", server),
      table<RawStoryFriendshipEpisode>("MasterStoryFriendshipEpisode.json", server),
      table<RawStoryHomeSpotTapTalkEpisode>("MasterStoryHomeSpotTapTalkEpisode.json", server),
      table<RawStoryLiveResultEpisode>("MasterStoryLiveResultEpisode.json", server),
      table<RawAdv>("MasterAdv.json", server),
      table<RawHomeSpot>("MasterHomeSpot.json", server),
      table<RawCharacterFriendship>("MasterCharacterFriendship.json", server),
      table<RawStoryCharacter>("MasterCharacter.json", server),
      table<RawBand>("MasterBand.json", server),
      texts(server),
      table<RawEvent>("MasterEvent.json", server),
      // Birthday chapters, play times and clear rewards; tables a server may lack or serve broken read as empty.
      table<RawStoryLoginLanding>("MasterStoryLoginLanding.json", server).catch(() => ({ _allData: [] as RawStoryLoginLanding[] })),
      table<RawAdvPlayTime>("MasterAdvPlayTime.json", server).catch(() => ({ _allData: [] as RawAdvPlayTime[] })),
      table<RawStoryReward>("MasterStoryReward.json", server).catch(() => ({ _allData: [] as RawStoryReward[] })),
      rewardResolverOn(server, locale),
    ]);
    return normalizeStories({
      loginLandings: loginLandings._allData,
      playTimes: playTimes._allData,
      storyRewards: storyRewards._allData,
      resolveReward,
      eventChapters: events._allData.map((event) => ({ chapterId: event.storyChapterId, eventId: event.id, startAt: event.startAt, endAt: event.endAt })).filter((entry) => entry.chapterId > 0),
      chapters: chapters._allData,
      episodes: episodes._allData,
      friendshipEpisodes: friendshipEpisodes._allData,
      homeTapEpisodes: homeTapEpisodes._allData,
      liveResultEpisodes: liveResultEpisodes._allData,
      advs: advs._allData,
      homeSpots: homeSpots._allData,
      friendships: friendships._allData,
      characters: characters._allData,
      bands: bands._allData,
      texts: textTable._allData,
    }, locale);
  });
}

export function getBuildStories(locale: AppLocale): Promise<ServerFaceted<StoryViewModel>[]> {
  return mergedList(`stories:${locale}`, (server) => storiesOn(server, locale), (story) => story.id);
}

/** Character names for the story readers; every server has the same characters. */
export function getBuildStoryReaderLookup(): Promise<StoryReaderLookup> {
  return memo("story-reader-lookup", async () => {
    const [characters, textTable] = await Promise.all([
      table<RawStoryCharacter>("MasterCharacter.json", PRIMARY_SERVER),
      texts(PRIMARY_SERVER),
    ]);
    const characterTextIds = new Set(characters._allData.flatMap((entry) => [entry.nameTextID, entry.shortNameTextID]));
    return {
      characters: characters._allData,
      texts: textTable._allData.filter((entry) => characterTextIds.has(entry.id)),
    };
  });
}

const EMPTY_CARD_DETAIL: CardDetailData = { card: null, skills: [], growth: { levelCurve: [], awakeSteps: [], rankSteps: [] } };

export function cardDetailOn(server: GameServer, locale: AppLocale, cardId: number): Promise<CardDetailData | null> {
  return memo(`card-detail:${server}:${locale}:${cardId}`, async () => {
    const [
      cards,
      rawCards,
      levels,
      levelLimits,
      awakes,
      ranks,
      liveSkills,
      liveEffects,
      leaderSkills,
      leaderEffects,
      gekisouSkills,
      gekisouEffects,
      icons,
      conditionSets,
      conditions,
      cumulativeConditions,
      targets,
      characters,
      bands,
      textTable,
    ] = await Promise.all([
      cardsOn(server, locale),
      table<RawMemberCard>("MasterMemberCard.json", server),
      table<RawCardLevel>("MasterMemberCardLevel.json", server),
      table<RawMemberCardLevelLimit>("MasterMemberCardLevelLimit.json", server),
      table<RawMemberCardAwake>("MasterMemberCardAwake.json", server),
      table<RawMemberCardRank>("MasterMemberCardRank.json", server),
      table<RawSkillDefinition>("MasterLiveSkill.json", server),
      table<RawSkillEffect>("MasterLiveSkillEffect.json", server),
      table<RawSkillDefinition>("MasterLeaderSkill.json", server),
      table<RawSkillEffect>("MasterLeaderSkillEffect.json", server),
      table<RawSkillDefinition>("MasterGekisouSkill.json", server),
      table<RawSkillEffect>("MasterGekisouSkillEffect.json", server),
      table<RawSkillIcon>("MasterSkillIcon.json", server),
      table<RawSkillConditionSet>("MasterSkillConditionSet.json", server),
      table<RawSkillCondition>("MasterSkillCondition.json", server),
      table<RawSkillCumulativeCondition>("MasterSkillCumulativeCondition.json", server),
      table<RawSkillTarget>("MasterSkillTarget.json", server),
      table<RawCharacter>("MasterCharacter.json", server),
      table<RawBand>("MasterBand.json", server),
      texts(server),
    ]);
    const card = cards.find((entry) => entry.id === cardId) ?? null;
    const rawCard = rawCards._allData.find((entry) => entry.id === cardId);
    if (!card || !rawCard) return null;
    const growth = buildMemberCardGrowth(rawCard, levels._allData, levelLimits._allData, awakes._allData, ranks._allData);
    const characterMap = new Map(characters._allData.map((entry) => [entry.id, entry]));
    const bandMap = new Map(bands._allData.map((entry) => [entry.id, entry]));
    const skills = [
      normalizeSkill("leader", card.leaderSkillId, leaderSkills._allData, leaderEffects._allData, icons._allData, textTable._allData, locale, conditionSets._allData, conditions._allData, cumulativeConditions._allData, targets._allData, characterMap, bandMap),
      normalizeSkill("live", card.liveSkillId, liveSkills._allData, liveEffects._allData, icons._allData, textTable._allData, locale, conditionSets._allData, conditions._allData, cumulativeConditions._allData, targets._allData, characterMap, bandMap),
      normalizeSkill("gekisou", card.gekisouSkillId, gekisouSkills._allData, gekisouEffects._allData, icons._allData, textTable._allData, locale, conditionSets._allData, conditions._allData, cumulativeConditions._allData, targets._allData, characterMap, bandMap),
    ].filter((entry): entry is SkillViewModel => entry !== null);
    return { card, skills, growth };
  });
}

/** The card as every server has it; `servers` is empty when none has it. */
export async function getBuildCardDetail(locale: AppLocale, cardId: number): Promise<ServerFacetedValue<CardDetailData>> {
  return await mergedValue(`card-detail:${locale}:${cardId}`, (server) => cardDetailOn(server, locale, cardId)) ?? { value: EMPTY_CARD_DETAIL, servers: [] };
}

const EMPTY_SUPPORT_CARD_DETAIL: SupportCardDetailData = { card: null, skills: [], growth: { levelCurve: [], rankSteps: [] } };

export function supportCardDetailOn(server: GameServer, locale: AppLocale, cardId: number): Promise<SupportCardDetailData | null> {
  return memo(`support-card-detail:${server}:${locale}:${cardId}`, async () => {
    const [
      cards,
      rawCards,
      levels,
      ranks,
      supportSkills,
      supportEffects,
      gekisouSkills,
      gekisouEffects,
      icons,
      conditionSets,
      conditions,
      cumulativeConditions,
      targets,
      textTable,
      characters,
      bands,
    ] = await Promise.all([
      supportCardsOn(server, locale),
      table<RawSupportCard>("MasterSupportCard.json", server),
      table<RawCardLevel>("MasterSupportCardLevel.json", server),
      table<RawSupportCardRank>("MasterSupportCardRank.json", server),
      table<RawSkillDefinition>("MasterSupportSkill.json", server),
      table<RawSupportSkillEffect>("MasterSupportSkillEffect.json", server),
      table<RawSkillDefinition>("MasterGekisouSupportSkill.json", server),
      table<RawSupportSkillEffect>("MasterGekisouSupportSkillEffect.json", server),
      table<RawSkillIcon>("MasterSkillIcon.json", server),
      table<RawSkillConditionSet>("MasterSkillConditionSet.json", server),
      table<RawSkillCondition>("MasterSkillCondition.json", server),
      table<RawSkillCumulativeCondition>("MasterSkillCumulativeCondition.json", server),
      table<RawSkillTarget>("MasterSkillTarget.json", server),
      texts(server),
      table<RawCharacter>("MasterCharacter.json", server),
      table<RawBand>("MasterBand.json", server),
    ]);
    const card = cards.find((entry) => entry.id === cardId) ?? null;
    const rawCard = rawCards._allData.find((entry) => entry.id === cardId);
    if (!card || !rawCard) return null;
    const growth = buildSupportCardGrowth(rawCard, levels._allData, ranks._allData);
    const characterMap = new Map(characters._allData.map((entry) => [entry.id, entry]));
    const bandMap = new Map(bands._allData.map((entry) => [entry.id, entry]));
    const skills = [
      normalizeSupportSkill("support", card.supportSkillId01, supportSkills._allData, supportEffects._allData, icons._allData, textTable._allData, locale, conditionSets._allData, conditions._allData, cumulativeConditions._allData, characterMap, bandMap, targets._allData),
      normalizeSupportSkill("gekisou-support", card.gekisouSupportSkillId01, gekisouSkills._allData, gekisouEffects._allData, icons._allData, textTable._allData, locale, conditionSets._allData, conditions._allData, cumulativeConditions._allData, characterMap, bandMap, targets._allData),
    ].filter((entry): entry is SkillViewModel => entry !== null);
    return { card, skills, growth };
  });
}

export async function getBuildSupportCardDetail(locale: AppLocale, cardId: number): Promise<ServerFacetedValue<SupportCardDetailData>> {
  return await mergedValue(`support-card-detail:${locale}:${cardId}`, (server) => supportCardDetailOn(server, locale, cardId)) ?? { value: EMPTY_SUPPORT_CARD_DETAIL, servers: [] };
}

export async function getBuildCharacterDetail(locale: AppLocale, characterId: number): Promise<ServerFacetedValue<CharacterDetailData>> {
  const merged = await mergedValue(`character-detail:${locale}:${characterId}`, async (server): Promise<CharacterDetailData | null> => {
    const [{ characters }, cards] = await Promise.all([charactersOn(server, locale), cardsOn(server, locale)]);
    const character = characters.find((entry) => entry.id === characterId);
    return character ? { character, cards: cards.filter((entry) => entry.characterId === characterId) } : null;
  });
  return merged ?? { value: { character: null, cards: [] }, servers: [] };
}

export async function getBuildMusicDetail(locale: AppLocale, songId: number): Promise<ServerFaceted<MusicViewModel> | null> {
  return (await getBuildMusic(locale)).find((entry) => entry.id === songId) ?? null;
}

export interface MusicDetailData {
  /** The song as one server has it (per-server view, not merged). */
  song: MusicViewModel;
  /** Live-system extras of the song's row on that server. */
  live: MusicLiveDetail;
  /** Rewards paid for each difficulty's full combo (the 100 % tier of the song's combo reward group). */
  comboRewards: Array<{ difficulty: MusicDifficulty; reward: RewardViewModel }>;
  /** Rewards paid for each achieved score rank (C–SS) by the song's score reward group. */
  scoreRewards: MusicScoreRewardModel[];
}

export function musicDetailOn(server: GameServer, locale: AppLocale, songId: number): Promise<MusicDetailData | null> {
  return memo(`music-detail:${server}:${locale}:${songId}`, async () => {
    const [songs, rawMusic, categories, scoreRankTable, scoreRewardTable, comboRewardTable, textTable, characterTable, resolve] = await Promise.all([
      musicOn(server, locale),
      table<RawMusic>("MasterLiveMusic.json", server),
      table<RawLiveMusicCategory>("MasterLiveMusicCategory.json", server),
      table<RawLiveScoreRank>("MasterLiveScoreRank.json", server),
      // Some servers serve these broken (kr's MasterLiveMusicComboReward); the section is then left out.
      table<RawLiveMusicScoreReward>("MasterLiveMusicScoreReward.json", server).catch(() => ({ _allData: [] })),
      table<RawLiveMusicComboReward>("MasterLiveMusicComboReward.json", server).catch(() => ({ _allData: [] })),
      texts(server),
      table<RawMusicCharacter>("MasterCharacter.json", server),
      rewardResolverOn(server, locale),
    ]);
    const song = songs.find((entry) => entry.id === songId) ?? null;
    const raw = rawMusic._allData.find((entry) => entry.id === songId);
    if (!song || !raw) return null;
    const detail = buildMusicLiveDetail(
      raw,
      { categories: categories._allData, scoreRanks: scoreRankTable._allData },
      textTable._allData,
      characterTable._allData,
      locale,
    );
    const comboRewards = fullComboRewards(buildComboTiers(comboRewardTable._allData, raw.comboRewardGroup, resolve));
    const scoreRewards = buildScoreRewards(scoreRewardTable._allData, raw.scoreRankRewardGroup, resolve);
    return { song, live: detail, comboRewards, scoreRewards };
  });
}

/**
 * The music detail page's data: the song as the merged catalog has it, plus the live-system extras
 * read from its row on the server that lists it (MasterLiveMusic* / MasterReward). Null when no
 * server has the song.
 */
export async function getBuildMusicDetailData(locale: AppLocale, songId: number): Promise<ServerFacetedValue<MusicDetailData> | null> {
  return mergedValue(`music-detail:${locale}:${songId}`, (server) => musicDetailOn(server, locale, songId));
}

/** Total exp per level of each level group, index `level - 1`. Shared by the card and power lookups. */
function levelExpTables(rows: Array<RawCardLevel & { exp: number }>): Record<string, number[]> {
  const groups: Record<string, number[]> = {};
  for (const row of [...rows].sort((a, b) => a.level - b.level)) (groups[String(row.group)] ??= [])[row.level - 1] = row.exp;
  return groups;
}

export function deckCardLookupOn(server: GameServer, locale: AppLocale): Promise<DeckCardLookup> {
  return memo(`deck-cards:${server}:${locale}`, async () => {
    const [cards, supportCards, rawCards, rawSupportCards, memberLevels, supportLevels] = await Promise.all([
      cardsOn(server, locale),
      supportCardsOn(server, locale),
      table<RawMemberCard>("MasterMemberCard.json", server),
      table<RawSupportCard>("MasterSupportCard.json", server),
      table<RawCardLevel & { exp: number }>("MasterMemberCardLevel.json", server),
      table<RawCardLevel & { exp: number }>("MasterSupportCardLevel.json", server),
    ]);
    const memberGroups = new Map(rawCards._allData.map((card) => [card.id, card.memberCardLevelGroup]));
    const supportGroups = new Map(rawSupportCards._allData.map((card) => [card.id, card.supportCardLevelGroup]));
    // Total exp per level of each group, index `level - 1`.
    return {
      member: Object.fromEntries(cards.map((card) => [String(card.id), [card.assetId, card.characterId, card.rarity, card.cardType, card.title, memberGroups.get(card.id) ?? 0]])),
      support: Object.fromEntries(supportCards.map((card) => [String(card.id), [card.assetId, card.rarity, card.cardType, card.title, supportGroups.get(card.id) ?? 0]])),
      levelExp: { member: levelExpTables(memberLevels._allData), support: levelExpTables(supportLevels._allData) },
    } satisfies DeckCardLookup;
  });
}

/**
 * The cards a music ranking's decks can name, in the compact form the ranking block ships with: every server's cards,
 * the earlier server's entry where two have the same id.
 */
export function getBuildDeckCardLookup(locale: AppLocale): Promise<DeckCardLookup> {
  return memo(`deck-cards:${locale}`, async () => {
    const lookups = (await eachServer((server) => deckCardLookupOn(server, locale))).map(([, lookup]) => lookup).reverse();
    return {
      member: Object.assign({}, ...lookups.map((lookup) => lookup.member)),
      support: Object.assign({}, ...lookups.map((lookup) => lookup.support)),
      levelExp: {
        member: Object.assign({}, ...lookups.map((lookup) => lookup.levelExp.member)),
        support: Object.assign({}, ...lookups.map((lookup) => lookup.levelExp.support)),
      },
    } satisfies DeckCardLookup;
  });
}

function levelCurveTables(rows: RawCardLevel[]): Record<string, ParameterRates[]> {
  const byGroup = new Map<number, RawCardLevel[]>();
  for (const row of rows) {
    const list = byGroup.get(row.group);
    if (list) list.push(row);
    else byGroup.set(row.group, [row]);
  }
  const tables: Record<string, ParameterRates[]> = {};
  for (const [group, groupRows] of byGroup) tables[String(group)] = buildLevelCurve(groupRows, group);
  return tables;
}

function memberAwakeRateTables(rows: RawMemberCardAwake[]): Record<string, ParameterRates[]> {
  const byGroup = new Map<number, Map<number, ParameterRates>>();
  for (const row of rows) {
    const byCount = byGroup.get(row.group) ?? new Map<number, ParameterRates>();
    byCount.set(row.awakeCount, [row.performanceRate, row.technicRate, row.visualRate]);
    byGroup.set(row.group, byCount);
  }
  const tables: Record<string, ParameterRates[]> = {};
  for (const [group, byCount] of byGroup) {
    const max = Math.max(...byCount.keys());
    const table: ParameterRates[] = [];
    for (let count = 0; count <= max; count += 1) table.push(byCount.get(count) ?? [0, 0, 0]);
    tables[String(group)] = table;
  }
  return tables;
}

function memberRankRateTables(rows: RawMemberCardRank[]): Record<string, ParameterRates[]> {
  const byGroup = new Map<number, Map<number, ParameterRates>>();
  for (const row of rows) {
    const byRank = byGroup.get(row.group) ?? new Map<number, ParameterRates>();
    byRank.set(row.rank, [row.performanceRate, row.technicRate, row.visualRate]);
    byGroup.set(row.group, byRank);
  }
  const tables: Record<string, ParameterRates[]> = {};
  for (const [group, byRank] of byGroup) {
    const max = Math.max(...byRank.keys());
    const table: ParameterRates[] = [];
    for (let rank = 0; rank <= max; rank += 1) table.push(byRank.get(rank) ?? [0, 0, 0]);
    tables[String(group)] = table;
  }
  return tables;
}

/** Compact card base power and growth-rate tables for rebuilding deck total power on the client. */
export function deckPowerLookupOn(server: GameServer, locale: AppLocale): Promise<DeckPowerLookup> {
  return memo(`deck-power:${server}:${locale}`, async () => {
    const [rawCards, rawSupportCards, memberLevels, supportLevels, memberAwakes, memberRanks] = await Promise.all([
      table<RawMemberCard>("MasterMemberCard.json", server),
      table<RawSupportCard>("MasterSupportCard.json", server),
      table<RawCardLevel & { exp: number }>("MasterMemberCardLevel.json", server),
      table<RawCardLevel & { exp: number }>("MasterSupportCardLevel.json", server),
      table<RawMemberCardAwake>("MasterMemberCardAwake.json", server),
      table<RawMemberCardRank>("MasterMemberCardRank.json", server),
    ]);
    return {
      member: Object.fromEntries(rawCards._allData.map((card) => [
        String(card.id),
        [card.performancePowerMax, card.technicPowerMax, card.visualPowerMax, card.memberCardLevelGroup, card.memberCardAwakeGroup, card.memberCardRankGroup],
      ])),
      support: Object.fromEntries(rawSupportCards._allData.map((card) => [
        String(card.id),
        [card.performancePowerMax, card.technicPowerMax, card.visualPowerMax, card.supportCardLevelGroup],
      ])),
      memberLevels: levelCurveTables(memberLevels._allData),
      memberAwakes: memberAwakeRateTables(memberAwakes._allData),
      memberRanks: memberRankRateTables(memberRanks._allData),
      supportLevels: levelCurveTables(supportLevels._allData),
      levelExp: {
        member: levelExpTables(memberLevels._allData),
        support: levelExpTables(supportLevels._allData),
      },
    } satisfies DeckPowerLookup;
  });
}

export function getBuildDeckPowerLookup(locale: AppLocale): Promise<DeckPowerLookup> {
  return memo(`deck-power:${locale}`, async () => {
    const lookups = (await eachServer((server) => deckPowerLookupOn(server, locale))).map(([, lookup]) => lookup).reverse();
    const merge = <T>(pick: (lookup: DeckPowerLookup) => Record<string, T>): Record<string, T> =>
      Object.assign({}, ...lookups.map(pick));
    return {
      member: merge((lookup) => lookup.member),
      support: merge((lookup) => lookup.support),
      memberLevels: merge((lookup) => lookup.memberLevels),
      memberAwakes: merge((lookup) => lookup.memberAwakes),
      memberRanks: merge((lookup) => lookup.memberRanks),
      supportLevels: merge((lookup) => lookup.supportLevels),
      levelExp: {
        member: merge((lookup) => lookup.levelExp.member),
        support: merge((lookup) => lookup.levelExp.support),
      },
    } satisfies DeckPowerLookup;
  });
}

/**
 * A story reader page. Scripts are large, so the page carries one: the first server's with the ADV, read from that
 * server's asset catalog; its files play from there too.
 */
export function getBuildStoryDetail(locale: AppLocale, advId: number): Promise<StoryDetailData> {
  return memo(`story-detail:${locale}:${advId}`, async () => {
    const servers = await getBuildServers();
    const advTables = await Promise.all(servers.map((server) => table<RawAdv>("MasterAdv.json", server)));
    const available = servers.filter((_, index) => advTables[index]!._allData.some((entry) => entry.id === advId));
    const server = available[0] ?? PRIMARY_SERVER;
    const [advs, textTable, characters] = await Promise.all([
      table<RawAdv>("MasterAdv.json", server),
      texts(server),
      table<RawStoryCharacter>("MasterCharacter.json", server),
    ]);
    const adv = advs._allData.find((entry) => entry.id === advId);
    if (!adv) return { title: `ADV ${advId}`, script: null, characters: [], texts: [], story: null, previous: null, next: null, servers: [], server };
    const title = localizeMasterText(textTable._allData.find((entry) => entry.id === adv.titleTextId), locale) || `ADV ${advId}`;
    const characterTextIds = new Set(characters._allData.flatMap((entry) => [entry.nameTextID, entry.shortNameTextID]));
    const characterTexts = textTable._allData.filter((entry) => characterTextIds.has(entry.id));
    const baseFetcher = serverReleaseFetcher(server, buildFetch as typeof fetch);
    // If a server's mapped catalog lacks a script table (404), retry the default release language path once.
    const defaultTableUrls = new Map<string, string>(
      (["Episode", "Text", "Sound", "SoundCueSheet", "Video"] as StoryScriptTable[])
        .map((table) => [getStoryScriptTableUrl(adv.advEpisodeAsset, table, DEFAULT_LOCALE).split("/").at(-1) ?? "", getStoryScriptTableUrl(adv.advEpisodeAsset, table, DEFAULT_LOCALE)] as const)
        .filter(([file]) => Boolean(file)),
    );
    const fetcher = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return baseFetcher(input, init).then(async (response) => {
        if (response.status !== 404) return response;
        const fallbackUrl = defaultTableUrls.get(url.split("/").at(-1) ?? "");
        if (!fallbackUrl || fallbackUrl === url) return response;
        const retry = await baseFetcher(fallbackUrl, init).catch(() => null);
        return retry?.ok ? retry : response;
      });
    }) as typeof fetch;
    const [script, stories] = await Promise.all([
      getBuildStoryScriptLookups(server, locale)
        .then((lookups) => fetchAndParseStory(adv.advEpisodeAsset, { locale, lookups, fetcher }))
        .catch((error: unknown) => {
          console.warn(`[story] script ${adv.advEpisodeAsset} (ADV ${advId}) failed to load on ${server}; will retry on next visit:`, error);
          return null;
        }),
      getBuildStories(locale),
    ]);
    return {
      title,
      script,
      characters: characters._allData,
      texts: characterTexts,
      story: stories.find((entry) => entry.advId === advId) ?? null,
      ...storyNeighbors(stories, advId),
      servers: available,
      server,
    };
    // Never permanently memoize a real story's null script caused by a transient network/throttle failure.
  }, { cacheIf: (detail: StoryDetailData) => detail.script !== null || detail.story === null });
}

export function getBuildContentSearchIndex(): Promise<ContentSearchEntry[]> {
  return memo("content-search-index", async () => {
    const rows = await primaryTextRows();
    const entries: ContentSearchEntry[] = [];

    // Cards: title is the card's subtitle; matching also covers the character and band via per-locale searchText.
    const [rawMemberCards, defaultCards] = await Promise.all([
      table<RawMemberCard>("MasterMemberCard.json", PRIMARY_SERVER),
      getBuildCards(DEFAULT_LOCALE),
    ]);
    const cardSubtitleIds = new Map(rawMemberCards._allData.map((card) => [card.id, card.subtitleTextID]));
    const cardSearchTexts = await perLocaleSearchTexts(getBuildCards, (item) => item.id);
    for (const card of defaultCards) {
      entries.push({
        key: `card:${card.id}`,
        kind: "card",
        href: `/cards/${card.id}`,
        title: titleRow(rows, cardSubtitleIds.get(card.id)),
        searchText: toSearchTextRecord(cardSearchTexts.get(String(card.id))),
        startAt: card.startAt,
      });
    }

    // Support cards: title is the support card's own name.
    const [rawSupportCards, defaultSupportCards] = await Promise.all([
      table<RawSupportCard>("MasterSupportCard.json", PRIMARY_SERVER),
      getBuildSupportCards(DEFAULT_LOCALE),
    ]);
    const supportNameIds = new Map(rawSupportCards._allData.map((card) => [card.id, card.nameTextID]));
    const supportCardSearchTexts = await perLocaleSearchTexts(getBuildSupportCards, (item) => item.id);
    for (const card of defaultSupportCards) {
      entries.push({
        key: `support-card:${card.id}`,
        kind: "support-card",
        href: `/support-cards/${card.id}`,
        title: titleRow(rows, supportNameIds.get(card.id)),
        searchText: toSearchTextRecord(supportCardSearchTexts.get(String(card.id))),
        startAt: card.startAt,
      });
    }

    // Characters: title is the character's display name.
    const [rawCharacters, { characters: defaultCharacters }] = await Promise.all([
      table<RawCharacterDetail>("MasterCharacter.json", PRIMARY_SERVER),
      getBuildCharacters(DEFAULT_LOCALE),
    ]);
    const characterNameIds = new Map(rawCharacters._allData.map((character) => [character.id, character.nameTextID]));
    const characterSearchTexts = await perLocaleSearchTexts(async (locale) => (await getBuildCharacters(locale)).characters, (item) => item.id);
    for (const character of defaultCharacters) {
      entries.push({
        key: `character:${character.id}`,
        kind: "character",
        href: `/characters/${character.id}`,
        title: titleRow(rows, characterNameIds.get(character.id)),
        searchText: toSearchTextRecord(characterSearchTexts.get(String(character.id))),
      });
    }

    // Songs: title is the song title.
    const [rawMusic, defaultMusic] = await Promise.all([
      table<RawMusic>("MasterLiveMusic.json", PRIMARY_SERVER),
      getBuildMusic(DEFAULT_LOCALE),
    ]);
    const musicTitleIds = new Map(rawMusic._allData.map((song) => [song.id, song.titleTextID]));
    const musicSearchTexts = await perLocaleSearchTexts(getBuildMusic, (item) => item.id);
    for (const song of defaultMusic) {
      entries.push({
        key: `music:${song.id}`,
        kind: "music",
        href: `/music/${song.id}`,
        title: titleRow(rows, musicTitleIds.get(song.id)),
        searchText: toSearchTextRecord(musicSearchTexts.get(String(song.id))),
        startAt: song.startAt,
      });
    }

    // Stories (deduped by advId): title is the ADV's title.
    const [rawAdvs, defaultStories] = await Promise.all([
      table<RawAdv>("MasterAdv.json", PRIMARY_SERVER),
      getBuildStories(DEFAULT_LOCALE),
    ]);
    const advTitleIds = new Map(rawAdvs._allData.map((adv) => [adv.id, adv.titleTextId]));
    // Stories appear once per list they sit in; the search index keys them by adv, so the map keys on advId.
    const storySearchTexts = await perLocaleSearchTexts(getBuildStories, (item) => item.advId);
    const seenAdv = new Set<number>();
    for (const story of defaultStories) {
      if (seenAdv.has(story.advId)) continue;
      seenAdv.add(story.advId);
      entries.push({
        key: `story:${story.advId}`,
        kind: "story",
        href: `/story/${story.advId}`,
        title: titleRow(rows, advTitleIds.get(story.advId)),
        searchText: toSearchTextRecord(storySearchTexts.get(String(story.advId))),
        startAt: story.startAt,
      });
    }

    // Gachas: title is the gacha's name.
    const [rawGachas, defaultGachas] = await Promise.all([
      table<RawGacha>("MasterGacha.json", PRIMARY_SERVER),
      getBuildGachas(DEFAULT_LOCALE),
    ]);
    const gachaNameIds = new Map(rawGachas._allData.map((gacha) => [gacha.id, gacha.nameTextId]));
    const gachaSearchTexts = await perLocaleSearchTexts(getBuildGachas, (item) => item.id);
    for (const gacha of defaultGachas) {
      entries.push({
        key: `gacha:${gacha.id}`,
        kind: "gacha",
        href: `/gacha/${gacha.id}`,
        title: titleRow(rows, gachaNameIds.get(gacha.id)),
        searchText: toSearchTextRecord(gachaSearchTexts.get(String(gacha.id))),
        startAt: gacha.startAt,
      });
    }

    // Events: title is the event's name.
    const [rawEvents, defaultEvents] = await Promise.all([
      table<RawEvent>("MasterEvent.json", PRIMARY_SERVER),
      getBuildEvents(DEFAULT_LOCALE),
    ]);
    const eventNameIds = new Map(rawEvents._allData.map((event) => [event.id, event.nameTextId]));
    const eventSearchTexts = await perLocaleSearchTexts(getBuildEvents, (item) => item.id);
    for (const event of defaultEvents) {
      entries.push({
        key: `event:${event.id}`,
        kind: "event",
        href: `/events/${event.id}`,
        title: titleRow(rows, eventNameIds.get(event.id)),
        searchText: toSearchTextRecord(eventSearchTexts.get(String(event.id))),
        startAt: event.startAt,
      });
    }

    // Rewards (season pass / login bonus / mission / monthly pass): title is the entry's name; the slug is the href param.
    const defaultRewards = await getBuildRewardEntries(DEFAULT_LOCALE);
    const rewardNameIds = new Map<string, string>();
    const rewardTables: Array<[RewardEntryKind, string]> = [
      ["seasonPass", "MasterSeasonPass.json"],
      ["loginBonus", "MasterLoginBonus.json"],
      ["mission", "MasterLimitedMissionGroup.json"],
      ["monthlyPass", "MasterMonthlyPass.json"],
    ];
    for (const [kind, file] of rewardTables) {
      const tableRows = await table<{ id: number; nameTextId?: string; nameTextID?: string }>(file, PRIMARY_SERVER).catch(() => ({ _allData: [] }));
      for (const row of tableRows._allData) rewardNameIds.set(rewardEntrySlug(kind, row.id), row.nameTextId ?? row.nameTextID ?? "");
    }
    const rewardSearchTexts = await perLocaleSearchTexts(getBuildRewardEntries, (item) => item.slug);
    for (const reward of defaultRewards) {
      entries.push({
        key: `reward:${reward.slug}`,
        kind: "reward",
        href: `/rewards/${reward.slug}`,
        title: titleRow(rows, rewardNameIds.get(reward.slug)),
        searchText: toSearchTextRecord(rewardSearchTexts.get(reward.slug)),
        startAt: reward.startAt,
      });
    }

    // Band items: no detail route; the list page opens an item's detail overlay from `?item=<id>`.
    const [rawBandItems, defaultBandItems] = await Promise.all([
      table<RawBandItem>("MasterBandItem.json", PRIMARY_SERVER),
      getBuildBandItems(DEFAULT_LOCALE),
    ]);
    const bandItemNameIds = new Map(rawBandItems._allData.map((item) => [item.id, item.nameTextId]));
    const bandItemSearchTexts = await perLocaleSearchTexts(getBuildBandItems, (item) => item.id);
    const bandItemsPath = getRoutePathById("band-items");
    for (const item of defaultBandItems) {
      entries.push({
        key: `band-item:${item.id}`,
        kind: "band-item",
        href: `${bandItemsPath}?item=${item.id}`,
        title: titleRow(rows, bandItemNameIds.get(item.id)),
        searchText: toSearchTextRecord(bandItemSearchTexts.get(String(item.id))),
      });
    }

    // Exchange shops: title is the shop's name; matching also covers the products sold there. Shops only some server
    // has (serial-code shops) take their name id from that server's table; the primary MasterText carries every name.
    const [exchangeTables, defaultExchanges] = await Promise.all([
      eachServer((server) => table<RawExchange>("MasterExchange.json", server)),
      getBuildExchangeSummaries(DEFAULT_LOCALE),
    ]);
    const exchangeNameIds = new Map<number, string>();
    for (const [, rawExchanges] of exchangeTables) {
      for (const exchange of rawExchanges._allData) if (!exchangeNameIds.has(exchange.id)) exchangeNameIds.set(exchange.id, exchange.nameTextId);
    }
    const exchangeSearchTexts = await perLocaleSearchTexts<ExchangeDetailViewModel & { searchText: string }>(
      async (locale) => (await getBuildExchangeSummaries(locale)).map((exchange) => ({ ...exchange, searchText: exchangeSearchText(exchange) })),
      (exchange) => exchange.id,
    );
    for (const exchange of defaultExchanges) {
      entries.push({
        key: `exchange:${exchange.id}`,
        kind: "exchange",
        href: exchangePath(exchange.id),
        title: titleRow(rows, exchangeNameIds.get(exchange.id)),
        searchText: toSearchTextRecord(exchangeSearchTexts.get(String(exchange.id))),
      });
    }

    return entries;
  });
}

/** Chat avatars/sides and anime-still captions for story scripts. The caption table only exists in newer data, so it is optional. */
function getBuildStoryScriptLookups(server: GameServer, locale: AppLocale): Promise<StoryScriptLookups> {
  return memo(`story-script-lookups:${server}:${locale}`, async () => {
    const [chats, subtitles, textTable] = await Promise.all([
      table<RawAdvChat>("MasterAdvChat.json", server),
      table<RawAnimeStillSubtitle>("MasterBiliAnimeStillSubTitle.json", server).catch(() => ({ _allData: [] as RawAnimeStillSubtitle[] })),
      texts(server),
    ]);
    const textMap = new Map(textTable._allData.map((entry) => [entry.id, entry]));
    // Captions translate the Japanese drawn in the still, so Japanese readers do not need them.
    const captioned = masterTextFieldOrder(locale)[0] !== "japanese";
    return {
      chatIcons: Object.fromEntries(chats._allData.filter((chat) => chat.chatIconAssetName).map((chat) => [String(chat.id), chat.chatIconAssetName])),
      stillCaptions: !captioned ? [] : subtitles._allData.flatMap((subtitle) => {
        const text = plainRichText(localizeMasterText(textMap.get(subtitle.textID), locale)).trim();
        return text ? [{ assetName: subtitle.episodeAssetName, open: subtitle.episodeIndexOpen, close: subtitle.episodeIndexClose, text }] : [];
      }),
    };
  });
}
