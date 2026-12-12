module.exports = function chartWasmLoader(source) {
  // Emscripten computes a directory at runtime. Keep the separate .wasm URL bundled.
  return source.replace('new URL(".",_scriptName)', 'new URL(/* turbopackIgnore: true */ ".",_scriptName)');
};
