export const storageKeys = {
  settings: "moenotes:settings",
  sidebarOpen: "moenotes:sidebar-open",
  /** Which navigation groups the reader folded, as JSON `Record<groupId, boolean>` in local storage. */
  navGroups: "moenotes:nav-groups",
  /** The group the previous page belonged to, so entering a group from outside opens it once (session-scoped). */
  navActiveGroup: "moenotes:nav-active-group",
  /** The desktop drawer's scroll offset, restored across page loads (session-scoped). */
  sidebarScroll: "moenotes:sidebar-scroll",
  /** The last `/api/me` answer ("signed-in" / "signed-out" / "unavailable"), so the drawer's foot paints correctly. */
  accountState: "moenotes:account-state",
  /** One private bot invite in this tab, valid for at most five minutes through Passport sign-in. */
  saveLink: "moenotes:save-link",
  filterDrawerOpen: "moenotes:filter-drawer-open",
  browserNoticeDismissed: "moenotes:browser-notice-dismissed",
  jointStatementNoticeDismissed: "moenotes:notice-joint-statement-20261213",
  scrollPrefix: "moenotes:scroll:",
  assetCacheBypass: "moenotes:asset-cache-bypass",
  chartLiveSettings: "moenotes:chart-live-settings",
  storyPlayerVolumes: "moenotes:story-player-volumes",
  /** The gacha simulator's chosen gacha and the reader's changes to it (src/lib/gacha/simulator.ts). */
  gachaSimulator: "moenotes:gacha-simulator:v1",
  /** Whether the simulator plays the 3D animation, and whether that is muted: "1" / "0". */
  gachaStage: "moenotes:gacha-stage",
  gachaStageMuted: "moenotes:gacha-stage-muted",
  newsSeen: "moenotes:news-seen",
  homeLayout: "moenotes:home-layout:v1",
  accentPalette: "moenotes:accent-palette",
  audioDock: "moenotes:audio-dock:v1",
  /** Shared with the song title preference (src/lib/music/title-preference.ts): "1" / "0". */
  forceJapaneseTitles: "moenotes:force-ja-titles",
  /** Last synchronized MasterData dataVersion fingerprint in browser storage. */
  masterdataVersion: "moenotes:masterdata-version",
  /** Session-scoped cache-bypass flag set during manual MasterData refresh landing. */
  masterdataBypassSession: "moenotes:masterdata-bypass",
  /** Circuit-breaker counter & timestamp preventing infinite manual refresh loops. */
  masterdataRefreshCount: "moenotes:masterdata-refresh-count",
  masterdataRefreshTs: "moenotes:masterdata-refresh-ts",
} as const;
