import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import CharacterFace from "../src/components/shared/CharacterFace";

test("non-playable characters skip the missing face export and show their initial", () => {
  const html = renderToStaticMarkup(<CharacterFace characterId={1001} name="Kanata" noFaceIcon className="h-12 w-12" />);
  expect(html).not.toContain("<img");
  expect(html).toContain(">K<");
});

test("playable characters request their face icon", () => {
  const html = renderToStaticMarkup(<CharacterFace characterId={1} name="Tomori" className="h-12 w-12" />);
  expect(html).toContain("Character/Image/1/character_face_icon");
  expect(html).toContain('alt=""');
});
