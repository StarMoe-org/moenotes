import "@/styles/deck-workspace.css";
import "@/styles/guess-music.css";
import ChartDataTool from "@/components/chart-data/ChartDataTool";
import GuideView from "@/components/chart-data/GuideView";
import DeckWorkspace from "@/components/deck/DeckWorkspace";
import DeckEngineNotice from "@/components/deck/DeckEngineNotice";
import DesignSystemPage from "@/components/design-system/DesignSystemPage";
import ArenaRankingTool from "@/components/events/ArenaRankingTool";
import EventTracker, { type TrackerSong } from "@/components/events/EventTracker";
import GuessMusicTool from "@/components/guess-music/GuessMusicTool";
import NewsDetail from "@/components/news/NewsDetail";
import NewsExplorer from "@/components/news/NewsExplorer";
import SearchPage from "@/components/search/SearchPage";
import PageHeader from "@/components/shell/PageHeader";
import AssetViewer from "@/components/tools/AssetViewer";
import ChartPreview3D from "@/components/tools/ChartPreview3D";
import Live2DViewer from "@/components/tools/Live2DViewer";
import MusicRankingTool from "@/components/tools/MusicRankingTool";
import ProfileMakerTool, { type ProfileMakerStrings } from "@/components/tools/profile-maker/ProfileMakerTool";
import SongPuzzleTool from "@/components/tools/SongPuzzleTool";
import StoryPlayerTool from "@/components/tools/StoryPlayerTool";
import type { AppLocale } from "@/config/locales";
import { PRIMARY_SERVER } from "@/config/servers";
import { t } from "@/i18n";
import { getChartDataGuide } from "@/i18n/guides/chart-data";
import { getDeckGuide } from "@/i18n/guides/deck";
import { localizePath } from "@/i18n/routing";
import {
  getBuildCards,
  getBuildCharacters,
  getBuildDeckArenas,
  getBuildDeckCardLookup,
  getBuildDeckEvents,
  getBuildDeckPowerLookup,
  getBuildEvents,
  getBuildMusic,
  getBuildStories,
  getBuildSupportCards,
} from "@/lib/masterdata/build-data";
import { getBuildGuessSongs } from "@/lib/masterdata/build-guess-music";
import { filterReleasedCharacterFacets, getBuildReleasedCharacterServers } from "@/lib/characters/release";
import { restrictFacetServers } from "@/lib/servers/facets";
import { getBuildServers } from "@/lib/masterdata/build-servers";
import { getBlockedLive2DModelIds } from "@/lib/live2d/site-access";
import { getBuildThemeBands } from "@/lib/masterdata/build-settings";
import { getBuildArenaCatalogs } from "@/lib/masterdata/build-arena";
import { getBuildPlayerCatalogue } from "@/lib/masterdata/player-fields";
import { getBuildRecognitionSource } from "@/lib/masterdata/recognition-source";
import { getBuildGameSaveTables } from "@/lib/masterdata/save-tables";
import { getBuildProfileCatalog } from "@/lib/profile-maker/catalog-server";
import { getRoutePathById } from "@/lib/route/registry";
import { storyEpisodeLabel } from "@/lib/story/labels";
import { isStoryReleasedAcrossServers, storyReleaseDates } from "@/lib/story/release";
import type { StoryPickerStory } from "@/lib/story/player-data";

export async function DeckWorkspaceServerPage({
  locale,
  page,
}: {
  locale: AppLocale;
  page: "deck" | "box";
}) {
  const [members, snaps, songs, servers, deckEvents, deckArenas] = await Promise.all([
    getBuildCards(locale),
    getBuildSupportCards(locale),
    getBuildMusic(locale),
    getBuildServers(),
    getBuildDeckEvents(locale),
    getBuildDeckArenas(),
  ]);
  const [playerCatalogues, recognitionSources, saveTables] = await Promise.all([
    Promise.all(servers.map(getBuildPlayerCatalogue)).then((list) => list.filter((value) => value !== null)),
    Promise.all(servers.map(getBuildRecognitionSource)).then((list) => list.filter((value) => value !== null)),
    Promise.all(servers.map(getBuildGameSaveTables)).then((list) => list.filter((value) => value !== null)),
  ]);
  return (
    <DeckWorkspace
      locale={locale}
      page={page}
      members={members}
      snaps={snaps}
      songs={songs}
      servers={servers}
      playerCatalogues={playerCatalogues}
      recognitionSources={recognitionSources}
      saveTables={saveTables}
      deckEvents={deckEvents}
      deckArenas={deckArenas}
    />
  );
}

export function DeckGuideServerPage({ locale }: { locale: AppLocale }) {
  const guide = getDeckGuide(locale);
  const badge = (
    <a
      href={localizePath(getRoutePathById("deck"), locale)}
      className="button button-flat"
    >
      {t(locale, "deckWorkspace.title")}
    </a>
  );
  return (
    <PageHeader locale={locale} titleKey="deckWorkspace.deckGuide.title" titleBadge={badge}>
      <div className="mn-cd">
        <div className="mn-cd-main">
          <DeckEngineNotice locale={locale} />
          <GuideView guide={guide} />
        </div>
      </div>
    </PageHeader>
  );
}

export async function DesignSystemServerPage({ locale }: { locale: AppLocale }) {
  const bands = await getBuildThemeBands(locale);
  return <DesignSystemPage locale={locale} bands={bands} />;
}

export function AssetViewerServerPage({ locale }: { locale: AppLocale }) {
  return (
    <PageHeader locale={locale} titleKey="nav.items.assetViewer">
      <AssetViewer locale={locale} />
    </PageHeader>
  );
}

export async function ChartPreview3DServerPage({ locale }: { locale: AppLocale }) {
  const songs = await getBuildMusic(locale);
  return (
    <PageHeader locale={locale} titleKey="nav.items.chartPreview">
      <ChartPreview3D locale={locale} songs={songs} />
    </PageHeader>
  );
}

export async function Live2DViewerServerPage({ locale }: { locale: AppLocale }) {
  const [data, servers, releasedCharacterServers] = await Promise.all([
    getBuildCharacters(locale),
    getBuildServers(),
    getBuildReleasedCharacterServers(locale),
  ]);
  const now = Date.now();
  const blockedModelIds = Object.fromEntries(await Promise.all(
    servers.map(async (server) => [server, await getBlockedLive2DModelIds(server, now)] as const),
  ));
  const characters = await filterReleasedCharacterFacets(data.characters, releasedCharacterServers);
  const bandServers = new Map<number, Set<(typeof servers)[number]>>();
  for (const character of characters) {
    const set = bandServers.get(character.bandId) ?? new Set<(typeof servers)[number]>();
    character.servers.forEach((server) => set.add(server));
    bandServers.set(character.bandId, set);
  }
  const pickerCharacters = characters.map((character) => ({
    id: character.id,
    name: character.name,
    bandId: character.bandId,
    servers: character.servers,
  }));
  const pickerBands = data.bands.flatMap((band) => {
    const safe = restrictFacetServers(band, [...(bandServers.get(band.id) ?? [])]);
    return safe ? [{ id: safe.id, name: safe.name, servers: safe.servers }] : [];
  }).sort((a, b) => a.id - b.id);
  return (
    <PageHeader locale={locale} titleKey="nav.items.live2dViewer">
      <Live2DViewer locale={locale} servers={servers} characters={pickerCharacters} bands={pickerBands} blockedModelIds={blockedModelIds} />
    </PageHeader>
  );
}

export async function StoryPlayerServerPage({ locale }: { locale: AppLocale }) {
  const now = Date.now();
  const stories: StoryPickerStory[] = (await getBuildStories(locale))
    .filter((story) => isStoryReleasedAcrossServers(story, now))
    .map((story) => ({
    advId: story.advId,
    assetServer: story.servers[0] ?? PRIMARY_SERVER,
    category: story.category,
    servers: story.servers,
    releaseDates: storyReleaseDates(story),
    title: story.title,
    groupId: story.groupId,
    groupTitle: story.groupTitle || story.bandName,
    groupSubtitle: story.category === "main" || story.category === "event" ? story.bandName : "",
    groupImage:
      (story.category === "main" || story.category === "event") && (story.chapterBanner || story.chapterImage)
        ? `Story/${story.chapterBanner ? "Banner" : "Image"}/Chapter/${story.chapterBanner || story.chapterImage}`
        : "",
    episodeLabel: storyEpisodeLabel(locale, story),
    episodeKind: story.episodeKind,
    episodeNote: story.episodeKind === "another" ? (story.characterNames[0] ?? "") : "",
    image:
      (story.category === "main" || story.category === "event" || story.category === "friendship") &&
      (story.assets.banner || story.assets.image)
        ? `Story/Banner/${story.assets.banner ? "Episode" : "Chapter"}/${story.assets.banner || story.assets.image}`
        : "",
    searchText: story.searchText,
  }));

  return (
    <PageHeader locale={locale} titleKey="nav.items.storyPlayer">
      <StoryPlayerTool locale={locale} stories={stories} />
    </PageHeader>
  );
}

export async function GuessMusicServerPage({ locale }: { locale: AppLocale }) {
  const [songs, servers] = await Promise.all([getBuildGuessSongs(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.guessMusic">
      <GuessMusicTool locale={locale} songs={songs} servers={servers} />
    </PageHeader>
  );
}

export async function MusicRankingServerPage({ locale }: { locale: AppLocale }) {
  const [songs, deckCards] = await Promise.all([getBuildMusic(locale), getBuildDeckCardLookup(locale)]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.musicRanking">
      <MusicRankingTool locale={locale} songs={songs} deckCards={deckCards} />
    </PageHeader>
  );
}

export async function SongPuzzleServerPage({ locale }: { locale: AppLocale }) {
  const songs = await getBuildMusic(locale);
  return (
    <PageHeader locale={locale} titleKey="nav.items.songPuzzle">
      <SongPuzzleTool locale={locale} songs={songs} />
    </PageHeader>
  );
}

function getProfileMakerStrings(locale: AppLocale): ProfileMakerStrings {
  return {
    toolbarAriaLabel: t(locale, "profileMaker.toolbarAriaLabel"),
    undo: t(locale, "profileMaker.undo"),
    redo: t(locale, "profileMaker.redo"),
    addText: t(locale, "profileMaker.addText"),
    addShape: t(locale, "profileMaker.addShape"),
    previewMode: t(locale, "profileMaker.previewMode"),
    cornerMask: t(locale, "profileMaker.cornerMask"),
    angleSnap: t(locale, "profileMaker.angleSnap"),
    backgroundToBottom: t(locale, "profileMaker.backgroundToBottom"),
    zoomOut: t(locale, "profileMaker.zoomOut"),
    zoomIn: t(locale, "profileMaker.zoomIn"),
    zoomFit: t(locale, "profileMaker.zoomFit"),
    resetCanvas: t(locale, "profileMaker.resetCanvas"),
    resetConfirmTitle: t(locale, "profileMaker.resetConfirmTitle"),
    resetConfirmMessage: t(locale, "profileMaker.resetConfirmMessage"),
    resetConfirmAction: t(locale, "profileMaker.resetConfirmAction"),
    cancel: t(locale, "profileMaker.cancel"),
    close: t(locale, "profileMaker.close"),
    exportImport: t(locale, "profileMaker.exportImport"),

    tabAssets: t(locale, "profileMaker.tabAssets"),
    tabInspector: t(locale, "profileMaker.tabInspector"),
    tabLayers: t(locale, "profileMaker.tabLayers"),

    categories: {
      backgrounds: t(locale, "profileMaker.categories.backgrounds"),
      "member-characters": t(locale, "profileMaker.categories.memberCharacters"),
      "member-cards": t(locale, "profileMaker.categories.memberCards"),
      "support-cards": t(locale, "profileMaker.categories.supportCards"),
      "character-sprites": t(locale, "profileMaker.categories.characterSprites"),
      stamps: t(locale, "profileMaker.categories.stamps"),
      degrees: t(locale, "profileMaker.categories.degrees"),
      "band-logos": t(locale, "profileMaker.categories.bandLogos"),
    },
    shapes: {
      circle: t(locale, "profileMaker.shapes.circle"),
      square: t(locale, "profileMaker.shapes.square"),
      star: t(locale, "profileMaker.shapes.star"),
      heart: t(locale, "profileMaker.shapes.heart"),
      speechBubble: t(locale, "profileMaker.shapes.speechBubble"),
    },
    fontPresets: {
      0: t(locale, "profileMaker.fontPresets.sans"),
      1: t(locale, "profileMaker.fontPresets.serif"),
      2: t(locale, "profileMaker.fontPresets.mono"),
    },
    alignments: {
      left: t(locale, "profileMaker.alignments.left"),
      center: t(locale, "profileMaker.alignments.center"),
      right: t(locale, "profileMaker.alignments.right"),
    },

    assetsHeading: t(locale, "profileMaker.assetsHeading"),
    searchPlaceholder: t(locale, "profileMaker.searchPlaceholder"),
    allCharacters: t(locale, "profileMaker.allCharacters"),
    allBands: t(locale, "profileMaker.allBands"),
    noAssetsFound: t(locale, "profileMaker.noAssetsFound"),
    loadMoreAssets: t(locale, "profileMaker.loadMoreAssets"),

    layersHeading: t(locale, "profileMaker.layersHeading"),
    showAllLayers: t(locale, "profileMaker.showAllLayers"),
    unlockAllLayers: t(locale, "profileMaker.unlockAllLayers"),
    noLayers: t(locale, "profileMaker.noLayers"),
    layerVisible: t(locale, "profileMaker.layerVisible"),
    layerHidden: t(locale, "profileMaker.layerHidden"),
    layerLocked: t(locale, "profileMaker.layerLocked"),
    layerUnlocked: t(locale, "profileMaker.layerUnlocked"),
    duplicateLayer: t(locale, "profileMaker.duplicateLayer"),
    deleteLayer: t(locale, "profileMaker.deleteLayer"),
    bringToFront: t(locale, "profileMaker.bringToFront"),
    moveForward: t(locale, "profileMaker.moveForward"),
    moveBackward: t(locale, "profileMaker.moveBackward"),
    sendToBack: t(locale, "profileMaker.sendToBack"),
    layerKindImage: t(locale, "profileMaker.layerKindImage"),
    layerKindText: t(locale, "profileMaker.layerKindText"),
    layerKindShape: t(locale, "profileMaker.layerKindShape"),

    inspectorHeading: t(locale, "profileMaker.inspectorHeading"),
    canvasSettingsHeading: t(locale, "profileMaker.canvasSettingsHeading"),
    canvasEmptyHint: t(locale, "profileMaker.canvasEmptyHint"),
    documentTitle: t(locale, "profileMaker.documentTitle"),
    backgroundColor: t(locale, "profileMaker.backgroundColor"),
    layerLockedNotice: t(locale, "profileMaker.layerLockedNotice"),
    unlockLayer: t(locale, "profileMaker.unlockLayer"),
    layerName: t(locale, "profileMaker.layerName"),
    positionX: t(locale, "profileMaker.positionX"),
    positionY: t(locale, "profileMaker.positionY"),
    width: t(locale, "profileMaker.width"),
    height: t(locale, "profileMaker.height"),
    scaleX: t(locale, "profileMaker.scaleX"),
    scaleY: t(locale, "profileMaker.scaleY"),
    rotation: t(locale, "profileMaker.rotation"),
    opacity: t(locale, "profileMaker.opacity"),
    preserveAspectRatio: t(locale, "profileMaker.preserveAspectRatio"),
    flipX: t(locale, "profileMaker.flipX"),
    flipY: t(locale, "profileMaker.flipY"),
    textContent: t(locale, "profileMaker.textContent"),
    fontSize: t(locale, "profileMaker.fontSize"),
    lineSpacing: t(locale, "profileMaker.lineSpacing"),
    textAlign: t(locale, "profileMaker.textAlign"),
    fontPreset: t(locale, "profileMaker.fontPreset"),
    textColor: t(locale, "profileMaker.textColor"),
    outlineColor: t(locale, "profileMaker.outlineColor"),
    outlineThickness: t(locale, "profileMaker.outlineThickness"),
    shapeType: t(locale, "profileMaker.shapeType"),
    fillColor: t(locale, "profileMaker.fillColor"),

    canvasAriaLabel: t(locale, "profileMaker.canvasAriaLabel"),
    cornerMaskIndicator: t(locale, "profileMaker.cornerMaskIndicator"),
    rotateHandleLabel: t(locale, "profileMaker.rotateHandleLabel"),
    resizeHandleLabel: t(locale, "profileMaker.resizeHandleLabel"),
    previewModeBadge: t(locale, "profileMaker.previewModeBadge"),
    panCanvas: t(locale, "profileMaker.panCanvas"),
    panelSwitcherAriaLabel: t(locale, "profileMaker.panelSwitcherAriaLabel"),
    dragToReorder: t(locale, "profileMaker.dragToReorder"),
    canvasSettingsButton: t(locale, "profileMaker.canvasSettingsButton"),
    centerLayer: t(locale, "profileMaker.centerLayer"),
    fitCanvasCover: t(locale, "profileMaker.fitCanvasCover"),
    deselectLayer: t(locale, "profileMaker.deselectLayer"),
    moreActions: t(locale, "profileMaker.moreActions"),
    filtersToggle: t(locale, "profileMaker.filtersToggle"),

    exportImportTitle: t(locale, "profileMaker.exportImportTitle"),
    tabExportPng: t(locale, "profileMaker.tabExportPng"),
    tabExportJson: t(locale, "profileMaker.tabExportJson"),
    tabImportJson: t(locale, "profileMaker.tabImportJson"),
    exportScale: t(locale, "profileMaker.exportScale"),
    exportScale1x: t(locale, "profileMaker.exportScale1x"),
    exportScale2x: t(locale, "profileMaker.exportScale2x"),
    applyCornerRadius: t(locale, "profileMaker.applyCornerRadius"),
    downloadPng: t(locale, "profileMaker.downloadPng"),
    copyPng: t(locale, "profileMaker.copyPng"),
    copyPngSuccess: t(locale, "profileMaker.copyPngSuccess"),
    copyPngUnsupported: t(locale, "profileMaker.copyPngUnsupported"),
    copyPngFailed: t(locale, "profileMaker.copyPngFailed"),
    exportPngFailed: t(locale, "profileMaker.exportPngFailed"),
    exporting: t(locale, "profileMaker.exporting"),
    exportProgress: t(locale, "profileMaker.exportProgress"),
    exportEncoding: t(locale, "profileMaker.exportEncoding"),
    exportPartialWarning: t(locale, "profileMaker.exportPartialWarning"),
    exportDocumentJson: t(locale, "profileMaker.exportDocumentJson"),
    exportDocumentJsonHint: t(locale, "profileMaker.exportDocumentJsonHint"),
    exportGameSaveJson: t(locale, "profileMaker.exportGameSaveJson"),
    exportGameSaveJsonHint: t(locale, "profileMaker.exportGameSaveJsonHint"),
    importFromFile: t(locale, "profileMaker.importFromFile"),
    importJsonLabel: t(locale, "profileMaker.importJsonLabel"),
    importJsonPlaceholder: t(locale, "profileMaker.importJsonPlaceholder"),
    importButton: t(locale, "profileMaker.importButton"),
    importSuccess: t(locale, "profileMaker.importSuccess"),
    importInvalidError: t(locale, "profileMaker.importInvalidError"),
    importWarningsHeading: t(locale, "profileMaker.importWarningsHeading"),
    draftSaveQuotaWarning: t(locale, "profileMaker.draftSaveQuotaWarning"),
  };
}

export async function ProfileMakerServerPage({ locale }: { locale: AppLocale }) {
  const [catalog, servers] = await Promise.all([getBuildProfileCatalog(locale), getBuildServers()]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.profileMaker" hideHeader>
      <h1 className="sr-only">{t(locale, "nav.items.profileMaker")}</h1>
      <ProfileMakerTool locale={locale} servers={servers} catalog={catalog} strings={getProfileMakerStrings(locale)} />
    </PageHeader>
  );
}

export function ChartDataServerPage({ locale }: { locale: AppLocale }) {
  return (
    <PageHeader locale={locale} titleKey="nav.items.chartData">
      <ChartDataTool locale={locale} guide={getChartDataGuide(locale)} />
    </PageHeader>
  );
}

export async function ArenaRankingServerPage({ locale }: { locale: AppLocale }) {
  const [arenaCatalogs, deckCards, deckPower, servers] = await Promise.all([
    getBuildArenaCatalogs(locale),
    getBuildDeckCardLookup(locale),
    getBuildDeckPowerLookup(locale),
    getBuildServers(),
  ]);
  return (
    <PageHeader locale={locale} titleKey="nav.items.arenaRanking">
      <ArenaRankingTool locale={locale} arenaCatalogs={arenaCatalogs} deckCards={deckCards} deckPower={deckPower} servers={servers} />
    </PageHeader>
  );
}

export async function EventTrackerServerPage({ locale }: { locale: AppLocale }) {
  const [events, music, deckCards, servers] = await Promise.all([
    getBuildEvents(locale),
    getBuildMusic(locale),
    getBuildDeckCardLookup(locale),
    getBuildServers(),
  ]);
  const songs: Record<string, TrackerSong> = Object.fromEntries(
    music.map((song) => [
      String(song.id),
      { title: song.title, jacketUrl: song.jacketUrl, bandName: song.bandName, servers: song.servers },
    ]),
  );
  return (
    <PageHeader locale={locale} titleKey="nav.items.eventTracker">
      <EventTracker locale={locale} events={events} songs={songs} deckCards={deckCards} servers={servers} />
    </PageHeader>
  );
}

export function NewsServerPage({ locale }: { locale: AppLocale }) {
  return (
    <PageHeader locale={locale} titleKey="nav.items.news">
      <NewsExplorer locale={locale} />
    </PageHeader>
  );
}

export function NewsDetailServerPage({ locale }: { locale: AppLocale }) {
  return (
    <PageHeader locale={locale} titleKey="news.detailTitle">
      <NewsDetail locale={locale} />
    </PageHeader>
  );
}

export function SearchServerPage({
  locale,
  titleKey,
}: {
  locale: AppLocale;
  titleKey: string;
}) {
  return (
    <PageHeader locale={locale} titleKey={titleKey}>
      <SearchPage locale={locale} />
    </PageHeader>
  );
}
