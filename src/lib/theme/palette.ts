import { Hct, TonalPalette, argbFromHex, hexFromArgb } from "@material/material-color-utilities";
import { contrastRatio, type Colors, type ColorSchemes } from "./roles";

export const DEFAULT_BLUE = "#1976d2";

const light = {
  page: "#fafafa", paper: "#ffffff", subtle: "#f5f5f5", hover: "#eeeeee", track: "#e6e6e6",
  ink: "#212121", muted: "#606060", control: "#858585", divider: "#dddddd",
  inverse: "#323232", inverseInk: "#ffffff", inverseLink: "#90caf9",
};
const dark = {
  page: "#212121", paper: "#303030", subtle: "#383838", hover: "#404040", track: "#484848",
  ink: "#fafafa", muted: "#cbcbcb", control: "#a3a3a3", divider: "#555555",
  inverse: "#eeeeee", inverseInk: "#212121", inverseLink: "#0d47a1",
};
const accents = {
  secondary: "#c2185b", tertiary: "#673ab7", error: "#c62828", warning: "#ab5600", success: "#2e7d32",
  category1: "#c2185b", category2: "#007c91", category3: "#a65b00", category4: "#388e3c", category5: "#673ab7",
};

export function palette(color: string, isDark: boolean): Colors {
  const base = isDark ? dark : light;
  const colors: Colors = { ...base, scrim: "#000000" };
  for (const [key, hex] of Object.entries({ primary: color, ...accents })) {
    const name = key[0]!.toUpperCase() + key.slice(1);
    const source = Hct.fromInt(argbFromHex(hex));
    const tones = TonalPalette.fromHueAndChroma(source.hue, source.chroma);
    let main = hex.toLowerCase();
    let tone = Math.round(source.tone);
    const limit = isDark ? 100 : 0;
    while (tone !== limit && contrastRatio(main, base.track) < 4.5) {
      tone += isDark ? 1 : -1;
      main = hexFromArgb(tones.tone(tone));
    }
    colors[key] = main;
    colors[`on${name}`] = isDark ? "#000000" : "#ffffff";
    colors[`${key}Light`] = hexFromArgb(tones.tone(isDark ? 25 : 94));
    colors[`${key}Text`] = hexFromArgb(tones.tone(isDark ? 88 : 28));
  }
  colors.bar = isDark ? "#263238" : (contrastRatio(color, "#ffffff") >= 4.5 ? color.toLowerCase() : colors.primary!);
  colors.onBar = "#ffffff";
  return colors;
}

export function colorSchemes(color: string): ColorSchemes | null {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return null;
  return { light: palette(color, false), dark: palette(color, true) };
}

export const defaults = colorSchemes(DEFAULT_BLUE)!;
export const colorNames = Object.keys(defaults.light);
