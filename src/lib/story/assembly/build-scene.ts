export function buildSceneDocument(
  sceneBase: Record<string, unknown>,
  stageDocs: Record<string, unknown>,
): Record<string, unknown> {
  const out = structuredClone(sceneBase);
  const baseStages = out.stages && typeof out.stages === "object" && !Array.isArray(out.stages)
    ? (out.stages as Record<string, unknown>)
    : {};
  out.stages = {
    ...baseStages,
    ...structuredClone(stageDocs),
  };
  return out;
}
