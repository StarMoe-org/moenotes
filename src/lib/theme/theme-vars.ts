import { getTheme } from "./index";
import { defaults } from "./palette";
import { colorDeclarations, type Colors } from "./roles";

function variables(colors: Colors) {
  return colorDeclarations(colors).map(([name, value]) => `${name}:${value}`).join(";");
}

export function themeStyles() {
  const theme = getTheme("comfortable");
  const blocks = [`:root{${variables(defaults.light)}}`, `html[data-theme="dark"]{${variables(defaults.dark)}}`];
  for (const sheet of theme.generateStyleSheets()) {
    for (const [selector, values] of Object.entries(sheet)) {
      const body = Object.entries(values).map(([name, value]) => `${name}:${value}`).join(";");
      blocks.push(`${selector}{${body}}`);
    }
  }
  return `@layer mui{${blocks.join("\n")}}`;
}
