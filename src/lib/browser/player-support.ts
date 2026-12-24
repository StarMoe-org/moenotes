/** Whether the browser has what the players draw and sound with. */
export function supportsWebPlayers(): boolean {
  if (typeof WebGL2RenderingContext === "undefined" || typeof AudioContext === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    // Browsers cap live WebGL contexts per page; release the probe right away.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}
