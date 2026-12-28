# Chart preview (3D)

`/tools/chart-preview` plays a chart with [ournotes-player](https://github.com/empty-sekai/ournotes-player)
(WebGL2 + WebAudio, auto play); the credit `chartPreview3d.credit` sits under the stage. Each difficulty on the song
detail page offers **2D preview** (the chart sheet dialog, `src/components/music/ChartSheetDialog.tsx`,
[chart-renderer.md](chart-renderer.md)) and **3D preview**, a link to
`/tools/chart-preview?music=<musicId>&difficulty=<easy|normal|hard|expert>`.

The 3D previewer's components are `src/components/tools/ChartPreview3D*` and `ChartStage.tsx`, its copy
`chartPreview3d.*` and `music.preview2d*` / `music.preview3d*` (the 2D sheet's own copy is `music.chartPreview.*`).

## Data

Besides the score, the player needs the live scene, note skins, effects,
shaders and sounds. It reads a static **chart site** published by moenotes-assets at `/chart-site/`
(`chart-site` command / `POST /chart-site/build`, see its `docs/CHART_SITE.md`):

```text
{chartSite}/charts/<musicId>_<difficulty>.json   chart manifest (musicId = MasterLiveMusic id)
{chartSite}/assets/<sha256>.<ext>                content-addressed files shared by all charts
```

The frontend reads `chart-site/` from [moenotes-assets](https://github.com/StarMoe-org/moenotes-assets)
under `PUBLIC_ASSET_RELEASE_ROOT`, or the configured `PUBLIC_CHART_SITE` when no release root is set.
The publisher combines shared stage, note and effect files with exported scores, BGM, sound definitions and jackets.
The site must allow CORS for the frontend origin.

Build the base with the same player version as the `ournotes-player` dependency in `package.json`.
A chart is about 40–45 MB, mostly shared stage, note and effect files, so a second chart downloads much less.
The `assets/` files are kept in the browser once downloaded (the player file cache, `src/lib/cache/player-files.ts`,
shared with the Live2D viewer and the story player; [browser-cache.md](browser-cache.md)): opening a chart again fetches only its manifest, and another
difficulty of the song only the files it does not share. ChartPlayer's own loader takes no fetch function, so the stage
loads the store (`loadChartAssets`, `src/lib/music/chart-preview-client.ts`) and gives the player `assets`.

## Frontend

- `ournotes-player` is the npm package at an exact version and imported dynamically by
  `src/components/tools/ChartStage.tsx` and `src/lib/music/chart-preview-client.ts`, so it only loads on the preview
  page. moenotes is AGPL-3.0, like the player.
- The stage frame carries the Moenotes signature and is what goes fullscreen, so the signature stays on the picture.
- Songs are chosen in `MusicSelectDialog` (`src/components/music/`), a generic song + difficulty picker: a modal with
  the music list's full filters (`useMusicFilters` / `MusicFilters`, shared with the music list) and every song.
  Picking closes the dialog and loads the chart.
