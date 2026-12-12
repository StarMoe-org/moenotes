import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import Fab from "@mui/material/Fab";
import { AppTheme } from "../src/components/AppTheme";

test("the regular floating action button is 56px", () => {
  const html = renderToString(<AppTheme><Fab aria-label="Up">+</Fab></AppTheme>);
  expect(html).toContain("width:56px");
  expect(html).toContain("height:56px");
});

test("an extended action button fits its label", () => {
  const html = renderToString(<AppTheme><Fab variant="extended">Filter cards</Fab></AppTheme>);
  expect(html).toContain("width:auto");
  expect(html).toContain("Filter cards");
});
