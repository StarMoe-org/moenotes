"use client";

import { useEffect, useState } from "react";
import { GameApiError, type GameApiResponse } from "@/lib/game-api/client";
import { usePollTick } from "@/lib/game-api/use-poll";

export type ArenaLoadErrorKind = "pending" | "upstream" | "failed" | "notCollected";

export type ArenaLoad<T> =
  | { state: "loading" }
  | { state: "ready"; data: GameApiResponse<T> }
  | { state: "error"; kind: ArenaLoadErrorKind };

export function arenaErrorKind(error: unknown): ArenaLoadErrorKind {
  if (error instanceof GameApiError) {
    if (error.kind === "not_found" || error.kind === "arena_not_collected") return "notCollected";
    if (error.kind === "pending" || /^arena_.*_pending$/.test(error.kind)) return "pending";
    if (error.kind === "upstream" || error.kind === "arena_distribution_unavailable") return "upstream";
  }
  return "failed";
}

/**
 * Loads one arena resource and reloads it on the poll tick. A queued `pending` request is retried up to twice after
 * rankd's `Retry-After`; a failed refresh keeps the last ready copy on screen, like the event tracker boards.
 */
export function useArenaLoad<T>(
  request: ((signal: AbortSignal) => Promise<GameApiResponse<T>>) | null,
  pollMs: number | null,
): { load: ArenaLoad<T>; retry: () => void } {
  const tick = usePollTick(pollMs);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<ArenaLoad<T>>({ state: "loading" });

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    let retryTimer: number | undefined;
    request(controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setLoad({ state: "ready", data: response });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const kind = arenaErrorKind(error);
        if (kind === "pending" && attempt < 2) {
          const seconds = error instanceof GameApiError && error.retryAfter ? error.retryAfter : 5;
          retryTimer = window.setTimeout(() => setAttempt((value) => value + 1), Math.min(Math.max(seconds, 2), 15) * 1000);
          return;
        }
        setLoad((current) => (current.state === "ready" ? current : { state: "error", kind }));
      });
    return () => {
      controller.abort();
      window.clearTimeout(retryTimer);
    };
  }, [request, attempt, tick]);

  return { load, retry: () => setAttempt((value) => value + 1) };
}
