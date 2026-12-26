import { ADV_FIELD_MAP_FORMAT } from "./constants";
import type { AdvFieldMap } from "./types";

const DEFAULT_COMMANDS: Record<string, string> = {
  "0": "In",
  "1": "Out",
  "2": "Talk",
  "3": "Delay",
  "4": "Shake",
  "5": "FadeOut",
  "6": "FadeIn",
  "7": "Focus",
  "9": "Forward",
  "10": "Back",
  "11": "Flash",
  "12": "Brightness",
  "13": "MoveToRight",
  "14": "MoveToLeft",
  "15": "Bgm",
  "16": "SoundVolume",
  "17": "Expression",
  "18": "Pause",
  "19": "Resume",
  "20": "Location",
  "21": "Motion",
  "23": "Character",
  "24": "Costume",
  "25": "Stage",
  "26": "Movie",
  "27": "Clip",
  "28": "Subtitles",
  "29": "Wait",
  "30": "Still",
  "31": "Se",
  "32": "Angle",
  "33": "Pan",
  "34": "Tilt",
  "35": "TalkWindow",
  "36": "ChatWindow",
  "37": "ChatTalk",
  "38": "ChatStamp",
  "39": "ChatRead",
  "40": "ChoiceSet",
  "41": "ChoiceShow",
  "42": "GoTo",
  "43": "PostEffect",
  "44": "Frame",
  "45": "Timeline",
  "46": "Look",
  "47": "Pedestal",
  "48": "Track",
  "49": "DoF",
  "50": "Role",
  "51": "CameraShake",
  "52": "Voice",
  "53": "Zoom",
  "54": "Effect",
  "55": "Alpha",
  "56": "ForceAuto",
  "57": "StageEnv",
  "58": "RimLight",
  "59": "CancelDelay",
  "60": "MoveToUp",
  "61": "MoveToDown",
  "62": "MoveToForward",
  "63": "MoveToBack",
  "64": "MoveToDirection",
  "65": "ChatTyping",
  "66": "LookTarget",
  "67": "PanV2",
  "68": "MotionLoop",
  "69": "EyeBlink",
};

const DEFAULT_TEXT_ASSET_TO_PLAYER: Record<string, string> = {
  _advID: "AdvID",
  _advTextID: "AdvTextID",
  _bgmID: "BgmID",
  _cameraDistance: "CameraDistance",
  _canvasLayers: "CanvasLayers",
  _command: "Command",
  _delaySeconds: "DelaySeconds",
  _duration: "Duration",
  _expressionName: "ExpressionName",
  _hiddenParameter1: "HiddenParameter1",
  _ignoreData: "IgnoreData",
  _ignoreLipSync: "IgnoreLipSync",
  _index: "Index",
  _isNoWait: "IsNoWait",
  _key: "Key",
  _motionFadeIn: "MotionFadeIn",
  _motionName: "MotionName",
  _motionWait: "MotionWait",
  _parameter1: "Parameter1",
  _parameter2: "Parameter2",
  _parameter3: "Parameter3",
  _parameter4: "Parameter4",
  _positionType: "PositionType",
  _seID: "SeID",
  _targetAssetIndex: "TargetAssetIndex",
  _targetAssetName: "TargetAssetName",
  _targetChatID: "TargetChatID",
  _targetName: "TargetName",
  _targetStatus: "TargetStatus",
  _targetTextColors: "TargetTextColors",
  _targetTextIDs: "TargetTextIDs",
  _videoID: "VideoID",
  _voiceIDs: "VoiceIDs",
};

export const DEFAULT_ADV_FIELD_MAP: AdvFieldMap = Object.freeze({
  format: ADV_FIELD_MAP_FORMAT,
  commands: Object.freeze({ ...DEFAULT_COMMANDS }) as Record<string, string>,
  textAssetToPlayer: Object.freeze({ ...DEFAULT_TEXT_ASSET_TO_PLAYER }) as Record<string, string>,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseAdvFieldMap(raw: unknown): AdvFieldMap {
  if (!isRecord(raw) || raw.format !== ADV_FIELD_MAP_FORMAT) {
    throw new Error("Invalid adv-field-map format");
  }
  const rawCommands = raw.commands;
  const rawMapping = raw.textAssetToPlayer;
  if (!isRecord(rawCommands) || !isRecord(rawMapping)) {
    throw new Error("adv-field-map requires commands and textAssetToPlayer objects");
  }
  const commands: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawCommands)) {
    if (!/^\d+$/.test(key) || typeof value !== "string" || !value) {
      throw new Error(`Invalid command entry in adv-field-map: ${key}`);
    }
    commands[key] = value;
  }
  const textAssetToPlayer: Record<string, string> = {};
  const targets = new Set<string>();
  for (const [key, value] of Object.entries(rawMapping)) {
    if (!key.startsWith("_") || key.length < 2 || typeof value !== "string" || !/^[A-Z][A-Za-z0-9]*$/.test(value)) {
      throw new Error(`Invalid textAssetToPlayer entry: ${key}`);
    }
    if (targets.has(value)) throw new Error(`Duplicate textAssetToPlayer target: ${value}`);
    targets.add(value);
    textAssetToPlayer[key] = value;
  }
  return { format: ADV_FIELD_MAP_FORMAT, commands, textAssetToPlayer };
}

const remoteFieldMapCache = new Map<string, Promise<AdvFieldMap>>();

export function loadAdvFieldMap(
  url: string,
  requestFetch: typeof fetch = globalThis.fetch,
): Promise<AdvFieldMap> {
  const cached = remoteFieldMapCache.get(url);
  if (cached) return cached;
  const promise = (async () => {
    const response = await requestFetch(url, { credentials: "omit", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`adv-field-map fetch failed: HTTP ${response.status}`);
    return parseAdvFieldMap(await response.json());
  })().catch((error: unknown) => {
    if (remoteFieldMapCache.get(url) === promise) remoteFieldMapCache.delete(url);
    throw error;
  });
  remoteFieldMapCache.set(url, promise);
  return promise;
}

export function clearAdvFieldMapCache(): void {
  remoteFieldMapCache.clear();
}
