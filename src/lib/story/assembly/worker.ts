import { buildAssembledStoryBundle } from "./build-manifest";
import type { AssembledStoryBundle, AssembleStoryInput } from "./types";

export interface StoryAssemblyWorkerRequest {
  id: string | number;
  input: AssembleStoryInput;
}

export type StoryAssemblyWorkerResponse =
  | { id: string | number; ok: true; result: AssembledStoryBundle }
  | { id: string | number; ok: false; error: string };

/** Pure assembly entry usable in a Web Worker, Bun, Node, or the main thread. */
export function assembleStoryDocuments(input: AssembleStoryInput): Promise<AssembledStoryBundle> {
  return buildAssembledStoryBundle(input);
}

export async function handleStoryAssemblyWorkerMessage(message: unknown): Promise<StoryAssemblyWorkerResponse> {
  const req = message as Partial<StoryAssemblyWorkerRequest> | null;
  const id = req && (typeof req.id === "string" || typeof req.id === "number") ? req.id : 0;
  try {
    if (!req || !req.input || typeof req.input !== "object") throw new Error("Missing assembly input");
    const result = await assembleStoryDocuments(req.input);
    return { id, ok: true, result };
  } catch (error) {
    return { id, ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

// DedicatedWorkerGlobalScope is only defined inside a real Web Worker global scope.
if (typeof DedicatedWorkerGlobalScope !== "undefined" && globalThis instanceof DedicatedWorkerGlobalScope) {
  const workerScope = globalThis as unknown as {
    onmessage: ((event: MessageEvent) => void) | null;
    postMessage: (message: unknown) => void;
  };
  workerScope.onmessage = (event: MessageEvent) => {
    void handleStoryAssemblyWorkerMessage(event.data).then((response) => {
      workerScope.postMessage(response);
    });
  };
}
