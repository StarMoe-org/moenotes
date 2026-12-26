# Story player

`/tools/story-player` plays the game's story episodes (ADV) with [ournotes-player](https://github.com/StarMoe-org/ournotes-player)'s
story player (`ournotes-player/story`): the stage, Live2D characters, camera and effects, the talk window, music, sound
effects and voices, as the game's story screen shows them. `?story=<advId>` opens one episode (the address follows the
episode shown). Story pages (`/story/:id`) and the other talks' reader dialog link to it ("Live2D 播放") when the story
site has the episode.

Components: `src/components/tools/StoryPlayer*`, `StoryStage.tsx`, `StoryControls.tsx`, `StoryPickerDialog.tsx` and
`story-icons.tsx`; the story pages' link is `src/components/story/StoryPlayerLink.tsx`. Data and helpers in
`src/lib/story/player-data.ts` (pure), `player-settings.ts` (volumes, speeds) and `player-client.ts` (network, page
scripts); copy `storyPlayer.*`.

## Data

The browser loads story data **directly from static CDN URLs** — there is no `/api/v1/story-site` backend route,
proxy fallback, or server-side assembly envelope.

When `assetConfig.storyPoolCdn` (derived from `PUBLIC_ASSET_POOL_CDN` + `/story-pool/`) is configured, the browser
reads the shared static story pool:

```text
{storyPoolCdn}/meta/pool-ready-<region>.json       pool index (moenotes.story-index-lite/1)
{storyPoolCdn}/meta/media-maps/<region>/<advId>.json  Stage 2 media map (preferred when releaseRoot is set)
{storyPoolCdn}/meta/adv-field-map.json            Stage 2 ADV field map
{storyPoolCdn}/meta/manifests/<region>/<advId>.json Stage 1 thin manifest fallback
{storyPoolCdn}/assets/<sha256>.<ext>[.gz]         content-addressed pool blobs
{storyPoolCdn}/models/<id>.json                   Live2D model manifests
```

Stage 2 assembly fetches the five Story TextAsset tables (`Episode`, `Text`, `Sound`, `SoundCueSheet`, optional
`Video`) directly from the immutable static `assetConfig.releaseRoot`, assembles the episode documents in the browser
(worker with main-thread fallback), and streams real media and models straight from `storyPoolCdn` (IndexedDB-backed
`storyPlayerFetch`). Stage 1 loads the pool thin manifest and its pool blobs/models directly.

When `storyPoolCdn` is unset (local dev or a legacy static deployment), the browser reads the regional **story sites**
directly: `assetConfig.storySite` (`PUBLIC_STORY_SITE`, default `https://storage.bdon.moe/moenotes`) and
`assetConfig.storySiteJp` (`PUBLIC_STORY_SITE_JP`, default `https://storage.bdon.moe/moenotes/jp`):

```text
{storySite}/stories.json                 story index (ournotes.stories/1: titles, languages, sizes), read at runtime
{storySite}/stories/<advId>.json         story manifest the player loads (common files + one group per language)
{storySite}/models/<id>.json             the Live2D models the stories reference (format /2)
{storySite}/assets/<sha256>.<ext>[.gz]   content-addressed files; .gz ones the player decodes itself
```

They are separate sites because JP Live2D model ids overlap the international ones. An episode on both sites remains
associated with its source region.

The site is kept up to date by the `story-site` workflow of StarMoe-org/nnnotes (its `.github/STORY_SITE.md`):
moenotes-masterdata-sync dispatches it when new master data is served, and it builds and uploads the stories the
bucket lacks. The bucket's CORS allows `https://bdon.moe` (and `http://localhost:4321` for the dev server); a preview on another
origin needs that origin added there.
The player version (`ournotes-player` in package.json) must read what that workflow writes (`STORY_PLAYER_REF` there).

- The picker intersects the static CDN index with the locally built story catalog (`getBuildStories`: names, groups,
  episode numbers and banners, localized at build time) and applies `isStoryReleasedForServer` in the browser against
  each region's own MasterData release date, rejecting unknown, missing-date and malformed-date records (untimed
  categories stay public). `StoryPlayerTool` additionally keeps the picker locked until every region listing a story
  has officially released it. Chapter and episode artwork keep their source server; entries played from the JP site
  use the JP Japanese asset catalog.
- A `?story=` is only an id hint: it selects only an entry already present in the browser's release-filtered index,
  never an arbitrary manifest URL. Pool fetches are pinned to `storyPoolCdn` and reject non-pool origins and traversal
  paths fail-closed. The story-page link checks the direct CDN regional index instead of probing a public manifest
  with `HEAD`.
- The story starts in the first of the locale's text languages that the episode has (masterdata's order,
  `assetLanguageOrder`); the controls' labels follow the locale. Switching the language in the header goes through
  the player (`setLanguage`: it loads that language's files and restarts at the current line), not a reload.
- A story's `assets/` files, its models' included, are kept in the browser once downloaded (`storyPlayerFetch`: the
  player file cache of `src/lib/cache/player-files.ts`), so replaying an episode or switching its language fetches only
  the manifests again. The settings' Data tab shows what is kept (backgrounds with the images, voices and music with the
  audio) and clears it ([browser-cache.md](browser-cache.md)).

**Deployment note:** static CDN URLs are publicly addressable and CORS-enabled for the site. Spoiler gating is a
frontend presentation rule over MasterData release dates, not access control over the underlying bucket; hiding raw
files would require restricting the bucket/CDN itself.

## Layout

- The header shows the episode's banner, group and title (a link to its story page), its size in the chosen language,
  the previous / next episode, the language (a dropdown), the help dialog (ⓘ) and the picker (a dialog: the three
  lists, a search over all of them, the current episode marked).
- The stage is the player's own root without its control bar (`controls: false`), 13:6 (the game's ADV viewport);
  the frame goes fullscreen. The signature is the light logo SVG (the story screen is dark).
- `StoryControls` lies over the stage's bottom: play / pause, next line, auto, fast-forward (×1 → ×1.5 → ×1.7 → ×2),
  skip (with its confirmation, which holds the playback), the line bar (a seek restarts at that line) and a video bar
  while a movie or clip plays, settings and fullscreen, all as SVG icons. It hides while the story plays and the
  pointer rests (touch screens bring it back with the button at the top right). The settings panel holds the music,
  sound effect, voice and video volumes with their mute switches (kept in this browser) and the fast-forward speed.
  A tap on the story screen is the next line; keys: Space / Enter next line, A auto, F fast-forward, K play / pause.
  An Overlay episode (home spot and post-live talks) has no auto and no fast-forward, as in the game.
- The end of an episode offers to play it again or to go on to the next one.
- An episode that needs what the player does not reproduce yet is refused before loading (`StoryCommandError`); the stage
  says so and names the part, instead of showing it wrongly.

## Page scripts

ournotes-player bundles none of these; each is its maker's software under its own license, loaded as a classic script
before the first story (`loadStoryRuntimes`):

| Script | Config | Needed for | Without it |
|---|---|---|---|
| Live2D Cubism Core for Web | `PUBLIC_CUBISM_CORE` (Live2D's distribution by default; shared with the Live2D viewer) | every story | the story does not load |
| CRI Core of Live2D's MotionSync plugin (`live2dcubismmotionsynccore.min.js`, 5.0.4) | `PUBLIC_CUBISM_MOTIONSYNC_CORE` (default: the copy in the storage bucket, `vendor/cubism-motionsync-core-5.0.4/`) | voice lip sync of models with a MotionSync controller (most story models) | those mouths stay still while speaking (the others use the story data's CRI Lips analysis) |
| Spine 4.2 spine-core build defining `spine` | `PUBLIC_SPINE_RUNTIME` (unset by default) | the characters of home spot talks | the spot is drawn without them; the talk plays |

The MotionSync Core is Redistributable Code of the Live2D Proprietary Software License Agreement, which bdon.moe
accepted: the bucket serves Live2D's file as is (sha256 `60e2a8ba9b422a0f8a3d7e066739352e9b903cc1011339984ad922e80a3cd19a`,
from the Cubism SDK for Web MotionSync Plugin; the player accepts Core 5.0.4 only) under a versioned path with a
year-long cache. It is not committed to this repository. The help dialog credits it and links the agreement, or says
that voice lip sync is missing when the script does not load. Another deployment serving it must accept Live2D's
agreement itself. Serving the Spine runtime is a licensing decision of the deployment.

## Checking a change

The bucket answers CORS for `https://bdon.moe` and the dev server's `http://localhost:4321`, so `bun run dev` plays the
bucket's stories; another origin reads a local copy of a few stories (`PUBLIC_STORY_SITE=http://127.0.0.1:8787`,
serving an `nnnotes web` site directory with CORS). Open `/tools/story-player?story=<advId>`. After bumping the
`ournotes-player` dependency, check that a story loads and plays, that a language switch keeps the stage, and that the
controls still drive it (`StoryControls` uses the player's public API: play, pause, next, setAuto, setSpeed, skip,
seekToLine, seekVideo, setVolume, and the session's `setDialogOpen` for the skip confirmation); revisit
`patches/ournotes-player@0.1.8.patch` at the same time (below).

0.1.8 is patched locally (`patches/ournotes-player@0.1.8.patch`, applied by `bun install` through
`patchedDependencies`):

- `AdvStageData.resolveShared` reads `components` of a volume profile that may be null — a slot left unassigned in
  Unity, which the newest stages export (`adv_bkg_stage_000383` carries `[null]`, the event 11 episodes) — and the
  story refuses to play instead of disabling that stage's volume.
- `Image.Type.Filled` images (`m_Type` 3) draw (`UIImage.filled`, uGUI's `GenerateFilledSprite` / `RadialCut`), and
  the image records carry `m_FillAmount` / `m_FillMethod` / `m_FillOrigin` / `m_FillClockwise`. The chat battery's
  `Battery/Fill` of the newest event episodes has a sprite; without the patch the phone stops the story with
  `image type 3 not implemented`. `tests/story-player-filled-image.test.ts` covers the geometry.
- A URP particle material's main texture may be `_BaseMap` (`Universal Render Pipeline/Particles/Unlit`) instead of
  `_MainTex`; the canvas draws it under that property (`textureKey`). The snow frame of ADV 11009
  (`adv_frame_snow/Root/EfSnow`) stopped the story with `particle material texture _BaseMap not implemented`. A
  secondary map (`_BumpMap`, `_EmissionMap`) is not sampled by the canvas and is skipped with a warning instead of
  refusing the story.
- Frame particle Animators may animate `ParticleSystem.looping` (`FxParticleSystem.accessor`); the snow frame of
  ADV 11009 animates it on its two emitters.

Keep the patch while the `ournotes-player` version predates these fixes; 0.2.0 resolves objects by id and returns null
for such a slot, so the volume-profile hunk there goes away with the data format migration (0.2.0 still needs filled
images). After editing the patch or the package, a running `next dev` can keep the player it compiled before the
reinstall; restart it once with `bun run dev:fresh` (clears `.next`) to load the new code.

The published sites are audited headlessly: `bun run check:story-playback` loads every story of both sites (ADV and
Overlay) with the pinned player and the local patch — no browser, WebGL or Live2D Cubism Core; the Character rows are
left out, so the models themselves are not checked, and GL-only work (shader compilation, drawing) is not exercised —
and lists the stories the player refuses. It is the check for a story-site update the pinned player cannot play,
before a reader reports it.
`.github/workflows/story-playback.yml` runs it when the story site dispatches `story-site-updated`, daily with `--new`
as a backstop (a no-change day is a few seconds), on changes to the player pin or patch, and manually; the dispatch and
daily runs use `--new`, which audits only the stories new or changed since the last successful run (the index
fingerprints are kept in the cache). A failing dispatch or daily run opens or updates the "Story playback audit
failed" issue with the failing stories. For a smaller run: `--story=<advId>` (repeatable),
`--mode=adv|overlay`, `--limit=<n>`, `--site=<root>`; `--help` lists the rest.

The player gives every uGUI draw of the story (screen canvases, story UI, chat) the values the engine sets outside the
canvas: `_RendererColor`, `unity_SpriteColor`, `unity_SpriteProps` and `_GlobalMipBias` (`UIDraw.spriteGlobals`). A URP
2D Shader Graph on an Image reads them: the grayscale layer of the anime stills (`Graphs_UIGrayscale`, nine Ave Mujica
episodes such as ADV 10021) stops the story without them. `tests/story-player-canvas-globals.test.ts` covers it.
