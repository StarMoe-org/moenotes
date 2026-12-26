import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  exitElementFullscreen,
  FULLSCREEN_CHANGE_EVENTS,
  getFullscreenElement,
  lockLandscape,
  requestElementFullscreen,
} from "@/lib/browser/fullscreen";

/** `page` fills the page instead, where the browser has no element fullscreen (iPhone Safari). */
export type FullscreenMode = "off" | "native" | "page";

interface StageFullscreen {
  fullscreen: FullscreenMode;
  enter: () => void;
  exit: () => void;
  toggle: () => void;
}

/** Fullscreen of a stage. While `locked`, Escape and the back button do not leave it. */
export function useStageFullscreen(frameRef: RefObject<HTMLElement | null>, locked = false): StageFullscreen {
  const [fullscreen, setFullscreen] = useState<FullscreenMode>("off");
  const fullscreenRef = useRef(fullscreen);
  const lockedRef = useRef(locked);

  useEffect(() => {
    fullscreenRef.current = fullscreen;
  }, [fullscreen]);

  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);

  const enter = useCallback(() => {
    const frame = frameRef.current;
    if (!frame || getFullscreenElement() || fullscreenRef.current !== "off") return;
    requestElementFullscreen(frame).catch(() => setFullscreen("page"));
  }, [frameRef]);

  const exit = useCallback(() => {
    if (getFullscreenElement()) exitElementFullscreen();
    else setFullscreen((mode) => (mode === "page" ? "off" : mode));
  }, []);

  const toggle = useCallback(() => {
    if (getFullscreenElement() || fullscreenRef.current === "page") exit();
    else enter();
  }, [enter, exit]);

  useEffect(() => {
    const onChange = () => {
      const native = frameRef.current !== null && getFullscreenElement() === frameRef.current;
      if (native) lockLandscape();
      setFullscreen((mode) => (native ? "native" : mode === "native" ? "off" : mode));
    };
    for (const type of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(type, onChange);
    return () => {
      for (const type of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(type, onChange);
    };
  }, [frameRef]);

  useEffect(() => {
    if (fullscreen !== "page") return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const viewport = meta?.content ?? "";
    if (meta && !viewport.includes("viewport-fit")) meta.content = `${viewport}, viewport-fit=cover`;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !lockedRef.current) setFullscreen("off");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (meta) meta.content = viewport;
    };
  }, [fullscreen]);

  const guardHistory = fullscreen === "page" || locked;
  useEffect(() => {
    if (!guardHistory) return;
    let pushed = false;
    const push = () => {
      window.history.pushState({ modal: true }, "");
      pushed = true;
    };
    const onPopState = () => {
      if (lockedRef.current) push();
      else setFullscreen((mode) => (mode === "page" ? "off" : mode));
    };
    if (!window.history.state?.modal) push();
    const raf = requestAnimationFrame(() => window.addEventListener("popstate", onPopState));
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("popstate", onPopState);
      if (pushed && window.history.state?.modal) window.history.back();
    };
  }, [guardHistory]);

  return { fullscreen, enter, exit, toggle };
}
