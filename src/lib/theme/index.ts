import { createTheme, type ThemeOptions } from "@mui/material/styles";
import type { UiDensity } from "@/types/settings";
import { defaults } from "./palette";

function palette(mode: "light" | "dark"): ThemeOptions["palette"] {
  const colors = defaults[mode];
  return {
    mode,
    primary: { main: colors.primary!, contrastText: colors.onPrimary! },
    secondary: { main: colors.secondary!, contrastText: colors.onSecondary! },
    background: { default: colors.page!, paper: colors.paper! },
    text: { primary: colors.ink!, secondary: colors.muted! },
    divider: colors.divider!,
    error: { main: colors.error! },
    warning: { main: colors.warning! },
    success: { main: colors.success! },
  };
}

function buildTheme(density: UiDensity) {
  const compact = density === "compact";
  return createTheme({
    cssVariables: { colorSchemeSelector: '[data-theme="%s"]', disableCssColorScheme: true },
    colorSchemes: { light: { palette: palette("light") }, dark: { palette: palette("dark") } },
    shape: { borderRadius: 2 },
    typography: {
      fontFamily: "var(--mn-font-body)",
      h6: { fontSize: 20, lineHeight: 1.4, fontWeight: 500 },
      button: { fontSize: 14, fontWeight: 500, textTransform: "none" },
      body2: { fontSize: 14, lineHeight: 1.5 },
    },
    motion: { reducedMotion: "system" },
    transitions: { duration: { shortest: 80, shorter: 100, short: 120, standard: 150, enteringScreen: 225, leavingScreen: 195 } },
    focusVisible: { outlineColor: "var(--primary)", outlineWidth: 2, outlineOffset: 2 },
    components: {
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiButton: {
        defaultProps: { size: compact ? "small" : "medium" },
        styleOverrides: {
          root: { minHeight: compact ? 32 : 36, paddingInline: 16, whiteSpace: "normal" },
          text: { paddingInline: 8 },
          sizeSmall: { minHeight: 32, paddingInline: 8 },
          contained: { boxShadow: "var(--shadow-raised)", "&:hover": { boxShadow: "var(--shadow-raised)" } },
        },
      },
      MuiIconButton: {
        styleOverrides: { root: {
          "&[aria-pressed=true]": { color: "var(--primary)", background: "var(--primary-light)" },
          "&[data-variant=filled]": { background: "var(--primary)", color: "var(--on-primary)" },
          "&[data-variant=outlined]": { borderRadius: 2, border: "1px solid var(--divider)" },
        } },
      },
      MuiFab: { styleOverrides: { root: { boxShadow: "var(--shadow-floating)" } } },
      MuiTabs: { styleOverrides: { root: { borderBottom: "1px solid var(--divider)" } } },
      MuiTab: { styleOverrides: { root: { minWidth: 72, minHeight: 48, paddingInline: 16 } } },
      MuiTextField: { defaultProps: { variant: "standard", size: compact ? "small" : "medium" } },
      MuiSelect: { defaultProps: { variant: "standard" } },
      MuiMenuItem: { defaultProps: { dense: compact }, styleOverrides: { root: { minHeight: compact ? 36 : 48 } } },
      MuiChip: { defaultProps: { size: "small" }, styleOverrides: { root: { borderRadius: 2 } } },
      MuiDialog: { styleOverrides: { paper: { boxShadow: "var(--shadow-dialog)" }, paperFullScreen: { borderRadius: 0 } } },
      MuiDialogTitle: { styleOverrides: { root: { fontWeight: 500, fontSize: 20 } } },
      MuiTable: { defaultProps: { size: compact ? "small" : "medium" } },
      MuiTableCell: { styleOverrides: { root: { paddingBlock: compact ? 6 : 12 }, head: { fontWeight: 500, color: "var(--muted)" } } },
      MuiTooltip: { defaultProps: { enterDelay: 450 } },
    },
  });
}

const themes: Partial<Record<UiDensity, ReturnType<typeof buildTheme>>> = {};

export function getTheme(density: UiDensity) {
  return themes[density] ??= buildTheme(density);
}
