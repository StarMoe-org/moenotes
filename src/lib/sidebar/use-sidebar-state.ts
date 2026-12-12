import { useSyncExternalStore, useCallback } from "react";
import {
  getSidebarOpen,
  setSidebarOpen,
  toggleSidebar,
  subscribeSidebarState,
} from "./sidebar-store";

export function useSidebarState(): readonly [
  open: boolean,
  toggle: () => void,
  setOpen: (open: boolean) => void,
] {
  const open = useSyncExternalStore<boolean>(
    subscribeSidebarState,
    getSidebarOpen,
    () => true,
  );

  const handleToggle = useCallback(() => {
    toggleSidebar();
  }, []);

  const handleSetOpen = useCallback((next: boolean) => {
    setSidebarOpen(next);
  }, []);

  return [open, handleToggle, handleSetOpen] as const;
}
