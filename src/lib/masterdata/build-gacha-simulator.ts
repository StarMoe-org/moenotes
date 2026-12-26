import type { AppLocale } from "@/config/locales";
import type { GameServer } from "@/config/servers";
import { groupDraws, prizeKey, type SimulatorCard, type SimulatorGacha } from "@/lib/gacha/simulator";
import { memo, mergedList } from "@/lib/masterdata/build-core";
import { cardsOn, gachaDetailsOn, supportCardsOn } from "@/lib/masterdata/build-data";
import type { ServerFaceted } from "@/lib/servers/facets";
import { isReleaseFacetPublicAcrossServers } from "@/lib/story/release";

function simulatorGachasOn(server: GameServer, locale: AppLocale): Promise<SimulatorGacha[]> {
  return memo(`simulator-gachas:${server}:${locale}`, async () => (await gachaDetailsOn(server, locale))
    .filter((gacha) => gacha.draws.length > 0)
    .map((gacha) => ({
      id: gacha.id,
      name: gacha.name,
      bannerPath: gacha.bannerPath,
      startAt: gacha.startAt,
      endAt: gacha.endAt,
      isLimited: gacha.isLimited,
      category: gacha.category,
      searchText: gacha.searchText,
      groups: groupDraws(gacha.draws),
      ten: gacha.drawPlans.ten,
      items: gacha.items,
    })));
}

function simulatorCardsOn(server: GameServer, locale: AppLocale): Promise<SimulatorCard[]> {
  return memo(`simulator-cards:${server}:${locale}`, async () => {
    const [members, supports] = await Promise.all([cardsOn(server, locale), supportCardsOn(server, locale)]);
    return [
      ...members.map((card) => ({
        kind: "member" as const, id: card.id, assetId: card.assetId, characterId: card.characterId, bandId: card.bandId, rarity: card.rarity, cardType: card.cardType,
        name: card.characterName, title: card.title, searchText: card.searchText,
      })),
      ...supports.map((card) => ({
        kind: "support" as const, id: card.id, assetId: card.assetId, characterId: card.characterIds[0] ?? 0, bandId: card.bandId, rarity: card.rarity, cardType: card.cardType,
        name: card.name, title: card.title, searchText: card.searchText,
      })),
    ];
  });
}

/** The released gachas with their prizes, and once each the cards those gachas can bring. */
export async function getBuildGachaSimulator(locale: AppLocale, now: number): Promise<{ gachas: ServerFaceted<SimulatorGacha>[]; cards: ServerFaceted<SimulatorCard>[] }> {
  const [allGachas, allCards] = await Promise.all([
    mergedList(`simulator-gachas:${locale}`, (server) => simulatorGachasOn(server, locale), (gacha) => gacha.id),
    mergedList(`simulator-cards:${locale}`, (server) => simulatorCardsOn(server, locale), prizeKey),
  ]);
  const gachas = allGachas.filter((gacha) => isReleaseFacetPublicAcrossServers(gacha, now));
  const used = new Set(gachas.flatMap((gacha) => [gacha.groups, ...Object.values(gacha.serverVariants ?? {}).map((variant) => variant.groups ?? [])]
    .flat().flatMap((group) => group.ids.map((id) => prizeKey({ kind: group.kind, id })))));
  return { gachas, cards: allCards.filter((card) => used.has(prizeKey(card))) };
}
