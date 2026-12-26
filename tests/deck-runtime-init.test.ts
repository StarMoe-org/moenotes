import { describe, expect, test } from "bun:test";
import { resolveDeckRuntimeForInit, type DeckRuntimeInitOptions } from "../src/lib/deck/runtime-init";
import type { DeckSolverRuntime } from "../src/lib/deck/runtime-source";

type Resolve = NonNullable<DeckRuntimeInitOptions["resolve"]>;
type Fallback = NonNullable<DeckRuntimeInitOptions["fallback"]>;

const runtime = { server: "tw" } as unknown as DeckSolverRuntime;
const loader = (value: unknown) => (async () => value) as unknown as Resolve;
const liveLoader = (value: unknown) => (async () => value) as unknown as Fallback;

describe("deck runtime initialization", () => {
  test("a download that never finishes fails with timeout and aborts its request", async () => {
    let requestSignal: AbortSignal | undefined;
    const outcome = await resolveDeckRuntimeForInit("tw", {
      signal: new AbortController().signal,
      timeoutMs: 20,
      resolve: ((_server, options) => {
        requestSignal = options?.signal;
        return new Promise(() => {});
      }) as unknown as Resolve,
    });
    expect(outcome).toMatchObject({ status: "failed", code: "timeout" });
    expect(requestSignal?.aborted).toBe(true);
  });

  test("a page that moved on before the runtime arrives reports aborted and loads nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    const outcome = await resolveDeckRuntimeForInit("tw", {
      signal: controller.signal,
      resolve: (async () => { called = true; return { status: "available", runtime }; }) as unknown as Resolve,
    });
    expect(outcome).toEqual({ status: "aborted" });
    expect(called).toBe(false);
  });

  test("an unavailable published runtime falls back to the live engine", async () => {
    const outcome = await resolveDeckRuntimeForInit("tw", {
      signal: new AbortController().signal,
      resolve: loader({ status: "unavailable", server: "tw", reason: "no-deck-data", message: "missing" }),
      fallback: liveLoader(runtime),
    });
    expect(outcome).toEqual({ status: "available", runtime });
  });

  test("a failed read keeps its code when the live fallback has nothing", async () => {
    const outcome = await resolveDeckRuntimeForInit("tw", {
      signal: new AbortController().signal,
      resolve: loader({ status: "failed", server: "tw", code: "integrity", message: "SHA-256 differs" }),
      fallback: liveLoader(null),
    });
    expect(outcome).toEqual({ status: "failed", code: "integrity", message: "SHA-256 differs" });
  });

  test("a loader that throws is reported as a network failure", async () => {
    const outcome = await resolveDeckRuntimeForInit("tw", {
      signal: new AbortController().signal,
      resolve: (async () => { throw new Error("boom"); }) as unknown as Resolve,
      fallback: liveLoader(null),
    });
    expect(outcome).toMatchObject({ status: "failed", code: "network", message: "boom" });
  });
});
