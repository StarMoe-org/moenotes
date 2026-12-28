import { expect, test } from "bun:test";
import { AssetStore } from "ournotes-player";
import { UIPack } from "ournotes-player/ui";
import { withWebsiteUiFont } from "../src/lib/game-ui/website-font";
import { loadFonts } from "../node_modules/ournotes-player/src/ui/renderer.js";

function makePack(): UIPack {
  const prefab = JSON.stringify({
    name: "R",
    nodes: [{ path: "R", name: "R", pathId: "1", transformPathId: "2", active: true, components: [
      { type: "MonoBehaviour", script: "||TextMeshProUGUI", pathId: "3", fields: { m_text: "LEADER", m_fontAsset: { name: "VibeMOPro-Medium SDF" } } },
      { type: "MonoBehaviour", script: "||RawImage", pathId: "4", fields: { m_Texture: { textureRef: "raw" } } },
    ] }],
  });
  const store = new AssetStore({ objects: { "ui:1": { class: "GameObject", files: { json: prefab } } } });
  return new UIPack(store, { format: "nnnotes.ui-pack/1", key: "t", roots: ["ui:1"], prefabs: ["ui:1"], controllers: [], bindings: {}, shaders: {}, entries: [] });
}

test("website text font override clones the UIPack and leaves source pack font unchanged", () => {
  const pack = makePack();
  const derived = withWebsiteUiFont(pack, '"Inter", system-ui, sans-serif');
  expect(derived).not.toBe(pack);
  expect(derived.browserFontFamily).toBe('"Inter", system-ui, sans-serif');
  expect(pack.browserFontFamily).toBeUndefined();
  expect(derived.nodes[0]!.path).toBe("R");
});

test("the shipped player uses browserFontFamily without resolving native font or SDF objects", async () => {
  const pack = withWebsiteUiFont(makePack(), '"Inter", system-ui, sans-serif');
  const result = await loadFonts(pack);
  expect(result.fontFamily).toBe('"Inter", system-ui, sans-serif');
  expect(result.gameFonts.size).toBe(0);
});
