# Profile Maker (`/tools/profile-maker`)

Web-based custom profile card editor for MoeNotes (Issue #134), compatible with *BanG Dream! Our Notes* MasterData artwork and `ProfileCardSaveData` coordinates.

## Architecture Overview

- **Types & Constants**:
  - `src/types/profile-maker.ts`: `ProfileDocument` (`schemaVersion: 1`), `ProfileLayer` (`image | text | shape`), `ProfileServerCatalog`, editor state/actions, and Unity save-data interop contracts.
  - `src/lib/profile-maker/constants.ts`: Logical canvas dimensions (`1224 × 688`), preview corner radius (`20px`), `MAX_ITEMS = 200`, `MAX_HISTORY = 50`, `BASE_UNIT_HEIGHT = 300`, shape code mappings (`57344..57348`), font stacks (`0 | 1 | 2`), and default aspect ratios.
- **Core Model & Interop**:
  - `src/lib/profile-maker/document.ts`: Unity center-origin ↔ Web top-left coordinate/rotation conversions (`webX = W/2 + unityX`, `webY = H/2 - unityY`, `webRotDeg = -unityRotDeg`), document normalization/serialization, layer factories, `ensureBackgroundFirst`, and visibility clamping (`>= 0.2`).
  - `src/lib/profile-maker/game-compat.ts`: Bidirectional `importUnitySaveData` / `exportUnitySaveData` conversion with catalog matching and unresolved-asset warnings.
  - `src/lib/profile-maker/storage.ts`: Draft auto-save/restore via `safe-storage`.
- **2D Canvas Rendering & Export**:
  - `src/lib/profile-maker/image-loader.ts`: `ProfileImageLoader` using `cachedFetch` (`mode: "cors", credentials: "omit"`) + `createImageBitmap` with in-flight deduplication to avoid tainted-canvas export errors.
  - `src/lib/profile-maker/shapes.ts`: `Path2D` generators for `circle`, `square`, `star`, `heart`, and `speechBubble`.
  - `src/lib/profile-maker/renderer.ts`: Shared `renderProfileDocument` pure 2D Canvas renderer used by both the live viewport and offscreen PNG export (including round-join outlined text wrapping).
  - `src/lib/profile-maker/exporter.ts`: `1x` (`1224×688`) and `2x` (`2448×1376`, default) PNG rendering, optional `20px` rounded-corner transparent clip, download, and clipboard copy.
- **Asset Catalog Adapter**:
  - `src/lib/profile-maker/catalog-server.ts`: Server-side MasterData aggregation across backgrounds (including band rooms/stages/studios), card transparent art, full cards, support snaps, character sprites, stickers, titles, and band logos.
  - `src/lib/profile-maker/catalog-client.ts`: Server-aware URL resolution (`useContentServer`, `serverAssetUrl`) and client search/character/band filtering.
- **Editor State & UI**:
  - `src/lib/profile-maker/store.ts`: Immutable `profileEditorReducer` and `useProfileEditor` with 50-step undo/redo, 200-layer limit, and live preview/commit coalescing.
  - `src/components/tools/profile-maker/*`: Classic Material Design full-bleed responsive workbench (`lg+` 3-column studio, `sm..lg` 2-column landscape split, `< sm` stacked portrait layout with AudioDock offset clearance), pointer-based drag-to-reorder layer list with thumbnails, Pointer Events single-finger drag / 8-handle resize / `45°` rotation snap / two-finger pinch zoom & rotate, and export/import dialog.
