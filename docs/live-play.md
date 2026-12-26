# Live play

`/tools/live-play` plays a chart in the browser, by touch, keyboard or on its own. It runs NotesSL, the game's own live
screen built for WebGL, in an iframe. The song detail page links to it per difficulty:
`/tools/live-play?music=<musicId>&difficulty=<easy|normal|hard|expert>`.

Nothing is downloaded before the start button is pressed.

## Hosting

| Setting | Default | Content |
| --- | --- | --- |
| `PUBLIC_LIVE_PLAYER_SITE` | `https://storage.bdon.moe/moenotes/live-player` | The NotesSL web build: `index.html`, `Build/`, `StreamingAssets/` |
| `PUBLIC_LIVE_PLAYER_ASSETS` | `https://storage.bdon.moe/moenotes/live-assets` | The game's asset files, at the paths of the game's CDN (`asset/Android/…`). The CDN answers no other site, so a copy is needed |

Both must be served over HTTPS. The asset copy needs `Access-Control-Allow-Origin` for the player's origin when the two
differ. Serve `Build/*` compressed (`.wasm` as `application/wasm`): 85 MB raw, 26 MB with brotli.

The player reads master data from `metadata.bdon.moe` and the sounds from the chart site (`assetConfig.chartSite`,
[chart-preview.md](chart-preview.md)).

## Messages

The page and the player exchange `{ type: "notes-sl:*" }` objects with `postMessage`; `src/lib/music/live-player.ts` builds
and reads them. The page takes messages only from its own iframe and the player's origin.

| To the player | Fields |
| --- | --- |
| `play` | `music`, `difficulty`, `auto`, `settings`. Kept until the player is ready |
| `pause`, `exit` | |

| From the player | Fields |
| --- | --- |
| `loader` | `progress` of the program's download |
| `state` | `phase` (`booting`, `ready`, `loading`, `playing`, `error`), `progress`, `error` |
| `audio` | `running`: whether the browser lets the player sound. If not, the song waits until the player itself is touched |
| `result` | Score, rank, combo and judgement counts; `finished` is false when the live was left early |
| `error` | `code`, `message` of a command that was not carried out |

## Frontend

- `ChartPicker` holds the chosen chart and its address, and is shared with the 3D chart preview. The chart cannot be
  changed while a live loads or runs.
- `LiveStage` holds the iframe, which stays after a live, so the next song starts without loading the program again.
  On touch screens starting goes fullscreen (`useStageFullscreen`, shared with `ChartStage`).
- Settings (`src/lib/music/live-play-settings.ts`) use the game's defaults and ranges and are sent with every `play`.
