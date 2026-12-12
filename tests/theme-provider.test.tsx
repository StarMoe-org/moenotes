import { expect, test } from "bun:test";
import { CacheProvider } from "@emotion/react";
import Button from "@mui/material/Button";
import { renderToString } from "react-dom/server";
import { AppTheme } from "../src/components/AppTheme";
import { getEmotionCache } from "../src/lib/theme/emotion-cache";
import { themeStyles } from "../src/lib/theme/theme-vars";

function renderButton() {
  return renderToString(
    <CacheProvider value={getEmotionCache()}>
      <AppTheme><Button variant="contained">Save</Button></AppTheme>
    </CacheProvider>,
  );
}

test("server styles are layered and isolated per request", () => {
  const html = renderButton();
  const rules = [...html.matchAll(/<style data-emotion="css [^"]*"[^>]*>([\s\S]*?)<\/style>/g)];
  expect(rules.length).toBeGreaterThan(0);
  for (const rule of rules) expect(rule[1]!.startsWith("@layer mui{")).toBe(true);
  expect(html).toContain("min-height:36px");
  expect(html).toContain("border-radius:var(--mui-shape-borderRadius)");
  expect(themeStyles()).toContain("--mui-shape-borderRadius:2px");
  expect(renderButton()).toEqual(html);
});

test("only the document head declares the theme variables", () => {
  expect(renderButton()).not.toContain("--mui-palette-primary-main:");
  const css = themeStyles();
  expect(css).toContain('[data-theme="dark"]');
  expect(css).toContain("--mui-palette-primary-main:");
});
