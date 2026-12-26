// Classic Worker for the deck solver, protocol moenotes.deck-worker/1 (docs/deck-worker.md). The core module next to
// this file downloads the files the init message names and runs the engine only after their sizes and SHA-256 match.
// A classic Worker loads ES modules, including the engine's wasm-bindgen glue, with dynamic import().
const deckWorker = import('./deck-worker-core.mjs').then(core => core.createDeckWorkerCore({ post: message => self.postMessage(message) }));

self.onerror = event => {
  event?.preventDefault?.();
  try {
    self.postMessage({
      type: 'failed',
      code: 'runtime',
      message: (event && event.message) ? String(event.message) : 'Uncaught worker error',
    });
  } catch { /* Worker channel already closed. */ }
};

self.onunhandledrejection = event => {
  event?.preventDefault?.();
  const reason = event?.reason;
  try {
    self.postMessage({
      type: 'failed',
      code: 'runtime',
      message: reason instanceof Error ? reason.message : String(reason ?? 'Unhandled worker rejection'),
    });
  } catch { /* Worker channel already closed. */ }
};

self.onmessage = event => {
  deckWorker.then(worker => worker.handle(event.data), error => {
    self.postMessage({ type: 'failed', code: 'init', message: 'Deck Worker core: ' + (error instanceof Error ? error.message : String(error)) });
  });
};
