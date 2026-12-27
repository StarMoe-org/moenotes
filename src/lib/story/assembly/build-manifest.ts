import {
  DYNAMIC_ASSEMBLED_FILES,
  STORY_LANGUAGE_CODES,
  isStoryLanguageCode,
} from "./constants";
import { buildEpisodeDocument, isTruthyValue } from "./build-episode";
import { buildStoryDocument } from "./build-story";
import { buildSceneDocument } from "./build-scene";
import { buildLanguageDocument, buildUiDocument } from "./build-ui";
import type {
  AssembledStoryBundle,
  AssembleStoryInput,
  PoolFileDescriptor,
  StoryLanguageCode,
  StoryManifest,
} from "./types";

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) hex += (view[i] ?? 0).toString(16).padStart(2, "0");
  return hex;
}

const POOL_WEBM_ASSET = /^assets\/[0-9a-f]{64}\.webm$/;

function externalVideoBase(assetBase: string | undefined): URL | null {
  if (typeof assetBase !== "string" || !assetBase) return null;
  try {
    const url = new URL(assetBase);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.search = "";
    url.hash = "";
    if (!url.pathname.endsWith("/")) url.pathname = `${url.pathname}/`;
    return url;
  } catch {
    return null;
  }
}

export async function buildAssembledStoryBundle(input: AssembleStoryInput): Promise<AssembledStoryBundle> {
  const { mediaMap } = input;
  const titlesByLang = input.titlesByLang ?? mediaMap.titlesByLang ?? {};
  const chatStatusByLang = input.chatStatusTextsByLang ?? mediaMap.chatStatusTextsByLang ?? {};
  const language: StoryLanguageCode = isStoryLanguageCode(input.language) ? input.language : "ja";

  const episode = input.episodeDocument
    ? structuredClone(input.episodeDocument)
    : buildEpisodeDocument(input.tables ?? { episode: [], text: [], sound: [], soundCueSheet: [], video: [] }, mediaMap, {
        ...(input.advFieldMap ? { advFieldMap: input.advFieldMap } : {}),
        titlesByLang,
        ...(input.fallbackMasterText ? { fallbackMasterText: input.fallbackMasterText } : {}),
      });
  const story = buildStoryDocument(episode, mediaMap);
  const scene = buildSceneDocument(input.sceneBase, input.stageDocs ?? {});

  const virtualAssets = new Map<string, Uint8Array>();
  const registerJson = async (doc: unknown): Promise<{ asset: string; size: number }> => {
    const bytes = new TextEncoder().encode(JSON.stringify(doc));
    const sha = await computeSha256Hex(bytes);
    const asset = `assets/${sha}.json`;
    if (!virtualAssets.has(asset)) virtualAssets.set(asset, bytes);
    return { asset, size: bytes.byteLength };
  };

  const files: Record<string, unknown> = { ...(mediaMap.commonMediaFiles ?? {}) } as Record<string, PoolFileDescriptor>;
  for (const key of DYNAMIC_ASSEMBLED_FILES) delete files[key];
  delete files["ui/fonts.json"];
  delete files["ui/simple/ui.json"];
  delete files["ui/simple/fonts.json"];

  files["episode.json"] = await registerJson(episode);
  files["story.json"] = await registerJson(story);
  files["scene.json"] = await registerJson(scene);

  const episodeCommands = Array.isArray(episode.commands)
    ? (episode.commands as Array<Record<string, unknown>>)
    : [];
  const commandSet = new Set<string>();
  for (const row of episodeCommands) {
    if (!row || isTruthyValue(row.IgnoreData)) continue;
    if (typeof row.cmd === "string" && row.cmd) commandSet.add(row.cmd);
  }
  for (const cmd of mediaMap.requires?.baseCommands ?? []) {
    if (typeof cmd === "string" && cmd) commandSet.add(cmd);
  }
  const requiredCommands = [...commandSet].sort();

  const languages: Record<string, { files: Record<string, unknown> }> = {};
  for (const lang of STORY_LANGUAGE_CODES) {
    const uiDoc = buildUiDocument(input.uiBase, chatStatusByLang[lang] ?? {});
    const langDoc = buildLanguageDocument(lang);
    const groupFiles: Record<string, unknown> = {
      ...(mediaMap.languageFilesByLang?.[lang] ?? {}),
      "ui/ui.json": await registerJson(uiDoc),
      "ui/languages.json": await registerJson(langDoc),
    };
    const fontDescriptor = mediaMap.baseTemplates?.fontsByLang?.[lang];
    if (fontDescriptor) groupFiles["ui/fonts.json"] = fontDescriptor;

    if (mediaMap.playbackMode === 1 && mediaMap.overlay) {
      const overlay = mediaMap.overlay;
      const simpleUi = overlay.simpleUiByLang[lang]
        ?? overlay.simpleUiByLang[language]
        ?? Object.values(overlay.simpleUiByLang)[0];
      const simpleFonts = overlay.simpleFontsByLang[lang]
        ?? overlay.simpleFontsByLang[language]
        ?? Object.values(overlay.simpleFontsByLang)[0];
      if (simpleUi) groupFiles["ui/simple/ui.json"] = simpleUi;
      if (simpleFonts) groupFiles["ui/simple/fonts.json"] = simpleFonts;
    }
    languages[lang] = { files: groupFiles };
  }

  if (mediaMap.playbackMode === 1) {
    if (!files["host/host.json"] && mediaMap.overlay?.hostDoc) {
      files["host/host.json"] = mediaMap.overlay.hostDoc;
    }
  }

  const externalFiles: Record<string, string> = {};
  if (input.externalVideo === true || (input.externalVideo !== false && input.protocolVersion === 2)) {
    const base = externalVideoBase(input.assetBase);
    if (base) {
      const moveWebm = (map: Record<string, unknown>) => {
        for (const [logicalPath, descriptor] of Object.entries(map)) {
          if (!logicalPath.endsWith(".webm") || !descriptor || typeof descriptor !== "object") continue;
          const asset = (descriptor as PoolFileDescriptor).asset;
          if (typeof asset !== "string" || !POOL_WEBM_ASSET.test(asset)) continue;
          externalFiles[logicalPath] = new URL(asset, base).href;
          delete map[logicalPath];
        }
      };
      moveWebm(files);
      for (const group of Object.values(languages)) moveWebm(group.files);
    }
  }

  const cleanTitles: Partial<Record<StoryLanguageCode, string>> = {};
  for (const lang of STORY_LANGUAGE_CODES) {
    const value = titlesByLang[lang];
    if (typeof value === "string" && value.trim()) cleanTitles[lang] = value;
  }

  const master = (episode.master ?? {}) as Record<string, unknown>;
  const audio = Boolean(mediaMap.audio);
  const manifest: StoryManifest = {
    format: "ournotes.story-manifest/2",
    root: "../",
    advId: mediaMap.advId,
    asset: mediaMap.asset,
    story: {
      advId: mediaMap.advId,
      asset: mediaMap.asset,
      sheetName: typeof master._sheetName === "string" ? master._sheetName : "",
      playbackMode: mediaMap.playbackMode,
      titles: cleanTitles,
      groups: [],
      commands: requiredCommands,
      commandCount: episodeCommands.length,
      language,
      languages: [...STORY_LANGUAGE_CODES],
    },
    language,
    audio,
    audioFormat: audio ? (mediaMap.audioFormat || "aac") : null,
    fonts: "open",
    models: { ...(mediaMap.models ?? {}) },
    requires: {
      commands: requiredCommands,
      cubismCore: mediaMap.requires?.cubismCore ?? true,
      motionSync: Boolean(mediaMap.requires?.motionSync),
    },
    files,
    languages,
    ...(Object.keys(externalFiles).length > 0 ? { externalFiles } : {}),
  };

  if (mediaMap.playbackMode === 1) {
    manifest.host = {
      kind: mediaMap.overlay?.hostKind ?? "afterlive",
      doc: "host/host.json",
      ui: "ui/simple/ui.json",
    };
  }

  return {
    manifest,
    virtualAssets,
    episode,
    story,
    scene,
  };
}
