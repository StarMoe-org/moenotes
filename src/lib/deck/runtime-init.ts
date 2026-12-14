import type { GameServer } from "@/config/servers";
import {
  resolveDeckRuntime,
  resolveLiveDeckRuntimeFallback,
  type DeckRuntimeFailureCode,
  type DeckRuntimeUnavailableReason,
  type DeckSolverRuntime,
} from "./runtime-source";

/** A runtime that has not arrived by then fails instead of leaving the page loading forever. */
export const DECK_RUNTIME_INIT_TIMEOUT_MS = 120_000;

export type DeckRuntimeInitResolution =
  | { status: "available"; runtime: DeckSolverRuntime }
  | { status: "unavailable"; reason: DeckRuntimeUnavailableReason }
  | { status: "failed"; code: DeckRuntimeFailureCode | "timeout"; message: string }
  /** The page moved on (server change or unmount) before the runtime arrived. */
  | { status: "aborted" };

export interface DeckRuntimeInitOptions {
  signal: AbortSignal;
  timeoutMs?: number;
  /** Test seams; the published-data loaders by default. */
  resolve?: typeof resolveDeckRuntime;
  fallback?: typeof resolveLiveDeckRuntimeFallback;
}

/**
 * Resolve the solver runtime with a deadline over the whole download, including the live fallback. A timeout aborts
 * the downloads and reports `timeout`, so a stalled request cannot leave the deck page loading.
 */
export async function resolveDeckRuntimeForInit(
  server: GameServer,
  options: DeckRuntimeInitOptions,
): Promise<DeckRuntimeInitResolution> {
  const { signal, timeoutMs = DECK_RUNTIME_INIT_TIMEOUT_MS, resolve = resolveDeckRuntime, fallback = resolveLiveDeckRuntimeFallback } = options;
  if (signal.aborted) return { status: "aborted" };
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  signal.addEventListener("abort", forwardAbort, { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Racing the deadline, not only aborting the request: a loader that ignores its signal must not hang the page.
  const deadline = new Promise<null>((resolveDeadline) => {
    timer = setTimeout(() => { timedOut = true; controller.abort(); resolveDeadline(null); }, timeoutMs);
  });
  const interrupted = (): DeckRuntimeInitResolution | null => signal.aborted
    ? { status: "aborted" }
    : timedOut
      ? { status: "failed", code: "timeout", message: `The deck runtime did not arrive within ${Math.round(timeoutMs / 1000)}s` }
      : null;
  try {
    const resolved = await Promise.race([
      resolve(server, { signal: controller.signal }).catch((error: unknown) => {
        if (controller.signal.aborted) return null;
        return { status: "failed" as const, code: "network" as DeckRuntimeFailureCode, message: error instanceof Error ? error.message : String(error) };
      }),
      deadline,
    ]);
    const afterResolve = interrupted();
    if (afterResolve) return afterResolve;
    if (resolved === null) return { status: "failed", code: "network", message: "The deck runtime could not be read" };
    if (resolved.status !== "available") {
      const runtime = await Promise.race([fallback(server, { signal: controller.signal }).catch(() => null), deadline]);
      const afterFallback = interrupted();
      if (afterFallback) return afterFallback;
      if (runtime) return { status: "available", runtime };
    }
    if (resolved.status === "available") return { status: "available", runtime: resolved.runtime };
    if (resolved.status === "unavailable") return { status: "unavailable", reason: resolved.reason };
    return { status: "failed", code: resolved.code, message: resolved.message };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
  }
}
