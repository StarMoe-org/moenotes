"use client";

import { ThemeProvider } from "@mui/material/styles";
import { useSyncExternalStore, type ReactNode } from "react";
import { defaultSettings } from "@/config/settings";
import { getSettings, subscribeSettings } from "@/lib/settings/store";
import { getTheme } from "@/lib/theme";

const getDensity = () => getSettings().density;
const getServerDensity = () => defaultSettings.density;

export function AppTheme({ children }: { children: ReactNode }) {
  const density = useSyncExternalStore(subscribeSettings, getDensity, getServerDensity);
  return (
    <ThemeProvider theme={getTheme(density)} disableStyleSheetGeneration storageManager={null} colorSchemeNode={null}>
      {children}
    </ThemeProvider>
  );
}
