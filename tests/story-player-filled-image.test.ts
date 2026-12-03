import { expect, test } from "bun:test";
import { UIImage, UISprite } from "../node_modules/ournotes-player/src/engine/ugui.js";

// uGUI Image.Type.Filled (m_Type 3) of an Image with a sprite: the chat battery's bar
// (adv_data_.../Mask/Top/Battery/Fill) is a vertical filled image.
const sprite = new UISprite("fill", {
  rect: { width: 10, height: 10 }, border: { x: 0, y: 0, z: 0, w: 0 }, pixelsPerUnit: 100,
  pivot: { x: 0.5, y: 0.5 }, textureRect: { x: 0, y: 0, width: 10, height: 10 }, textureRectOffset: { x: 0, y: 0 },
}, { width: 10, height: 10, name: "fill" });
const node = { path: "Fill", rect: { x: 0, y: 0, w: 100, h: 100 }, pivot: { x: 0.5, y: 0.5 } };
const image = (o = {}) => ({ m_Color: { r: 1, g: 1, b: 1, a: 1 }, m_Type: 3, m_PreserveAspect: 0,
                            m_FillMethod: 1, m_FillOrigin: 0, m_FillClockwise: 1, m_FillAmount: 1, ...o });
const verts = (m) => m.verts.map((v) => [v.x, v.y, v.u, v.v]);

test("vertical fill ends the quad at fillAmount", () => {
  const m = UIImage.build(node, image({ m_FillAmount: 0.82 }), sprite, 100);
  expect(verts(m)).toEqual([[0, 0, 0, 0], [0, 82, 0, 0.82], [100, 82, 1, 0.82], [100, 0, 1, 0]]);
});

test("horizontal fill with origin 1 fills from the right", () => {
  const m = UIImage.build(node, image({ m_FillMethod: 0, m_FillOrigin: 1, m_FillAmount: 0.25 }), sprite, 100);
  expect(verts(m)).toEqual([[75, 0, 0.75, 0], [75, 100, 0.75, 1], [100, 100, 1, 1], [100, 0, 1, 0]]);
});

test("the runtime fillAmount overrides the serialized one", () => {
  const m = UIImage.build(node, image({ m_FillAmount: 0.1, fillAmount: 0.5 }), sprite, 100);
  expect(Math.max(...m.verts.map((v) => v.y))).toBe(50);
});

test("radial fills cut the quad; an empty fill has no mesh", () => {
  const quarter = UIImage.build(node, image({ m_FillMethod: 4, m_FillOrigin: 0, m_FillAmount: 0.25 }), sprite, 100);
  const xs = quarter.verts.map((v) => v.x), ys = quarter.verts.map((v) => v.y);
  expect(quarter.verts.length).toBe(4);
  expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([0, 50, 0, 50]);
  const none = UIImage.build(node, image({ m_FillAmount: 0 }), sprite, 100);
  expect(none.verts.length).toBe(0);
  expect(none.idx.length).toBe(0);
});

test("a full fill draws the whole quad and ui/ui.json's omitted keys default to Radial360 clockwise", () => {
  const full = UIImage.build(node, image({ m_FillMethod: 4, m_FillAmount: 1 }), sprite, 100);
  expect(verts(full)).toEqual([[0, 0, 0, 0], [0, 100, 0, 1], [100, 100, 1, 1], [100, 0, 1, 0]]);
  const defaults = UIImage.build(node, { m_Color: { r: 1, g: 1, b: 1, a: 1 }, m_Type: 3, m_FillAmount: 0.25 }, sprite, 100);
  expect(defaults.verts.length).toBe(4);
});
