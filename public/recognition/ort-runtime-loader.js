/* Hash-locked onnxruntime-web WASM loader for a classic Worker. */
(function (scope) {
  'use strict';
  let runtimePromise, runtimeKey;
  const check = (control, phase) => control?.check(phase);
  const sha = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  // The site's CDN caches an answer's CORS origin with the compression variant it cached: a copy cached for another
  // origin refuses this Worker's read, and a large body may arrive cut short. The origin always sends this site's
  // origin, so a failed read is tried once more at an address the edge does not hold.
  async function fetchPastCache(url, signal) {
    try { return await readAsset(url, signal); }
    catch (error) {
      if (signal?.aborted) throw error;
      const target = new URL(url); target.searchParams.set('_read', String(Date.now()));
      return readAsset(target.href, signal);
    }
  }
  async function readAsset(url, signal) {
    const response = await fetch(url, { signal, credentials: 'omit' });
    if (!response.ok) throw new Error('runtimeHttp:' + response.status);
    return response.arrayBuffer();
  }
  async function verified(record, control) {
    if (!record || !/^[a-f0-9]{64}$/.test(record.sha256) || !Number.isSafeInteger(record.bytes)) throw new Error('invalidRuntimeIdentity');
    check(control, 'runtimeFetch');
    const data = await fetchPastCache(record.url, control?.signal);
    if (data.byteLength !== record.bytes || await sha(data) !== record.sha256) throw new Error('runtimeHashMismatch');
    check(control, 'runtimeVerified');
    return data;
  }
  /** `runtime` maps glue, module and wasm to {url, sha256, bytes}. Returns ONNX Runtime configured for one thread. */
  scope.boxLensLoadOrt = async (runtime, control) => {
    const key = [runtime.glue, runtime.module, runtime.wasm].map(record => record.sha256).join(':');
    if (runtimePromise && key !== runtimeKey) throw new Error('runtimeChanged');
    if (!runtimePromise) {
      runtimeKey = key;
      runtimePromise = (async () => {
        const glue = await verified(runtime.glue, control), module = await verified(runtime.module, control), wasm = await verified(runtime.wasm, control);
        const glueUrl = URL.createObjectURL(new Blob([glue], { type: 'application/javascript' }));
        try { importScripts(glueUrl); } finally { URL.revokeObjectURL(glueUrl); }
        const ort = scope.ort;
        if (!ort?.InferenceSession) throw new Error('runtimeMissing');
        // The verified module Blob stays alive for ORT's dynamic import and later sessions.
        const moduleUrl = URL.createObjectURL(new Blob([module], { type: 'application/javascript' }));
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = { mjs: moduleUrl };
        ort.env.wasm.wasmBinary = new Uint8Array(wasm);
        ort.env.logLevel = 'error';
        return { ort, runtimeId: key };
      })();
      runtimePromise.catch(() => { runtimePromise = undefined; runtimeKey = undefined; });
    }
    const result = await runtimePromise;
    check(control, 'runtimeReady');
    return result;
  };
})(globalThis);
