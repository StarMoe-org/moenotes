export type Colors = Record<string, string>;

export interface ColorSchemes {
  light: Colors;
  dark: Colors;
}

export function cssName(name: string): string {
  return `--${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`;
}

export function hexChannel(hex: string): string | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const value = parseInt(match[1]!, 16);
  return `${(value >> 16) & 255} ${(value >> 8) & 255} ${value & 255}`;
}

export function colorDeclarations(colors: Colors): Array<[string, string]> {
  const declarations: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(colors)) {
    const name = cssName(key);
    declarations.push([name, value], [`${name}-rgb`, hexChannel(value)!]);
  }
  return declarations;
}

export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const channel = hexChannel(hex);
    if (!channel) return 0;
    const [r, g, bl] = channel.split(" ").map((c) => {
      const s = Number(c) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
