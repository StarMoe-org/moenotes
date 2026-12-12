import type { ProfileAssetKind, ProfileFontPreset, ProfileShapeKind } from "@/types/profile-maker";

export const PROFILE_CANVAS_WIDTH = 1224;
export const PROFILE_CANVAS_HEIGHT = 688;
export const PROFILE_PREVIEW_CORNER_RADIUS = 20;
export const PROFILE_DEFAULT_BACKGROUND_COLOR = "#ffffff";

export const PROFILE_MAX_ITEMS = 200;
export const PROFILE_MAX_HISTORY = 50;
export const PROFILE_BASE_UNIT_HEIGHT = 300;

export const PROFILE_VIEWPORT_MIN_ZOOM = 0.1;
export const PROFILE_VIEWPORT_MAX_ZOOM = 10;
export const PROFILE_VIEWPORT_ZOOM_STEP = 0.5;

export const PROFILE_ELEMENT_MIN_SCALE = 0.1;
export const PROFILE_ELEMENT_MAX_SCALE = 10;

export const PROFILE_ROTATION_SNAP_DEGREES = 45;
export const PROFILE_ROTATION_SNAP_THRESHOLD = 6;
export const PROFILE_MIN_VISIBLE_RATIO = 0.2;

export const PROFILE_DEFAULT_TEXT_FONT_SIZE = 36;
export const PROFILE_DEFAULT_TEXT_LINE_SPACING = 0;
export const PROFILE_DEFAULT_TEXT_ALIGNMENT_CODE = 258;

export const PROFILE_STORAGE_KEY = "moenotes:profile-maker:draft:v1";

export const PROFILE_SHAPE_CODE_TO_KIND: Readonly<Record<number, ProfileShapeKind>> = {
  57344: "circle",
  57345: "square",
  57346: "star",
  57347: "heart",
  57348: "speechBubble",
};

export const PROFILE_KIND_TO_SHAPE_CODE: Readonly<Record<ProfileShapeKind, number>> = {
  circle: 57344,
  square: 57345,
  star: 57346,
  heart: 57347,
  speechBubble: 57348,
};

export const PROFILE_FONT_STACKS: Readonly<Record<ProfileFontPreset, string>> = {
  0: '"Roboto Flex Variable", "Roboto Flex", "PingFang SC", "Hiragino Sans", "Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei", system-ui, sans-serif',
  1: '"Noto Serif SC", "Noto Serif JP", "Songti SC", "Yu Mincho", Georgia, "Times New Roman", serif',
  2: '"JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, ui-monospace, monospace',
};

export const PROFILE_DEFAULT_ASPECT_RATIOS: Readonly<Record<ProfileAssetKind, number>> = {
  background: 16 / 9,
  "member-card-full": 16 / 9,
  "member-card-character": 0.75,
  "member-card-background": 16 / 9,
  "support-card": 1.7776,
  "character-sprite": 0.75,
  stamp: 1.25,
  degree: 3.5,
  "band-logo": 2.2,
  "frame-icon": 1,
  "custom-local": 1,
};

export function getDefaultAspectRatioForMasterType(masterType: number): number {
  switch (masterType) {
    case 1:
      return 1.33;
    case 2:
      return 1.83;
    case 3:
      return 0.75;
    case 4:
      return 1.7776;
    case 12:
    case 13:
    case 14:
    case 15:
    case 16:
    case 17:
      return 1.25;
    default:
      return 1.0;
  }
}

export function getDefaultAspectRatioForAssetKind(assetKind: ProfileAssetKind): number {
  return PROFILE_DEFAULT_ASPECT_RATIOS[assetKind];
}
