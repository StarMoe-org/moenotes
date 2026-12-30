"use client";

import { useEffect, useRef } from "react";
import { gameApiConfig } from "@/config/game-api";
import type { AppLocale } from "@/config/locales";

const TURNSTILE_ACTION = "music_ranking_refresh";
const SCRIPT_SELECTOR = "script[data-moenotes-turnstile]";

/** Cloudflare Turnstile language codes; every site locale has one, otherwise the widget falls back to auto. */
const TURNSTILE_LANGUAGE: Record<AppLocale, string> = {
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  "ja-JP": "ja",
  "en-US": "en",
  "ko-KR": "ko",
  "th-TH": "th",
  "id-ID": "id",
  "vi-VN": "vi",
  "es-ES": "es",
  "pt-BR": "pt-BR",
  "fr-FR": "fr",
  "de-DE": "de",
  "ru-RU": "ru",
};

interface TurnstileRenderOptions {
  sitekey: string;
  theme?: "light" | "dark" | "auto";
  language?: string;
  action?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  "timeout-callback"?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string | undefined;
  remove: (widgetId: string) => void;
  reset: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's explicit-render script once and shares the pending request across widget mounts. */
function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === "undefined") return Promise.reject(new Error("Turnstile is only available in the browser"));
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;
  const promise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(SCRIPT_SELECTOR);
    const script = existing ?? document.createElement("script");
    const cleanup = () => {
      script.removeEventListener("load", handleLoad);
      script.removeEventListener("error", handleError);
    };
    const handleLoad = () => {
      cleanup();
      if (window.turnstile) {
        resolve(window.turnstile);
        return;
      }
      turnstileScriptPromise = null;
      reject(new Error("Turnstile script loaded without an API"));
    };
    const handleError = () => {
      cleanup();
      turnstileScriptPromise = null;
      script.remove();
      reject(new Error("Turnstile script failed to load"));
    };
    script.addEventListener("load", handleLoad);
    script.addEventListener("error", handleError);
    if (!existing) {
      script.src = gameApiConfig.turnstileScriptUrl;
      script.async = true;
      script.defer = true;
      script.dataset.moenotesTurnstile = "true";
      document.head.appendChild(script);
    }
  });
  turnstileScriptPromise = promise;
  return promise;
}

/** The site's active color scheme, resolved from the document first and the system preference second. */
function resolveTheme(): "light" | "dark" {
  const applied = document.documentElement.dataset.theme;
  if (applied === "dark") return "dark";
  if (applied === "light") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export interface TurnstileWidgetProps {
  locale: AppLocale;
  siteKey: string;
  /** Changing this value tears down the current challenge and renders a fresh one. */
  resetKey?: number | string;
  onVerify: (token: string) => void;
  onExpire?: () => void;
  onError?: () => void;
  className?: string;
}

export default function TurnstileWidget({ locale, siteKey, resetKey = 0, onVerify, onExpire, onError, className = "" }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const onErrorRef = useRef(onError);
  onVerifyRef.current = onVerify;
  onExpireRef.current = onExpire;
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;

    loadTurnstileScript()
      .then((turnstile) => {
        if (cancelled) return;
        container.replaceChildren();
        const widgetId = turnstile.render(container, {
          sitekey: siteKey,
          theme: resolveTheme(),
          language: TURNSTILE_LANGUAGE[locale] ?? "auto",
          action: TURNSTILE_ACTION,
          callback: (token) => {
            if (!cancelled) onVerifyRef.current(token);
          },
          "expired-callback": () => {
            if (!cancelled) onExpireRef.current?.();
          },
          "error-callback": () => {
            if (!cancelled) onErrorRef.current?.();
          },
        });
        if (typeof widgetId === "string") {
          widgetIdRef.current = widgetId;
        } else {
          onErrorRef.current?.();
        }
      })
      .catch(() => {
        if (!cancelled) onErrorRef.current?.();
      });

    return () => {
      cancelled = true;
      const widgetId = widgetIdRef.current;
      widgetIdRef.current = null;
      if (widgetId !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // Turnstile already removed the widget.
        }
      }
      container.replaceChildren();
    };
  }, [locale, siteKey, resetKey]);

  return <div ref={containerRef} className={className} />;
}
