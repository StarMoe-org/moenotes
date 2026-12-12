import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localeFiles = {
  "zh-CN": resolve(root, "src/i18n/messages/zh-CN.ts"),
  "zh-TW": resolve(root, "src/i18n/messages/zh-TW.ts"),
  "ja-JP": resolve(root, "src/i18n/messages/ja-JP.ts"),
  "en-US": resolve(root, "src/i18n/messages/en-US.ts"),
  "ko-KR": resolve(root, "src/i18n/messages/ko-KR.ts"),
  "th-TH": resolve(root, "src/i18n/messages/th-TH.ts"),
  "id-ID": resolve(root, "src/i18n/messages/id-ID.ts"),
  "vi-VN": resolve(root, "src/i18n/messages/vi-VN.ts"),
  "es-ES": resolve(root, "src/i18n/messages/es-ES.ts"),
  "pt-BR": resolve(root, "src/i18n/messages/pt-BR.ts"),
  "fr-FR": resolve(root, "src/i18n/messages/fr-FR.ts"),
  "de-DE": resolve(root, "src/i18n/messages/de-DE.ts"),
  "ru-RU": resolve(root, "src/i18n/messages/ru-RU.ts"),
};

function loadMessageObject(file, exportName) {
  let source = readFileSync(file, "utf8");
  source = source.replace(/^\s*import\s+[^;]+;\s*/gm, "");
  source = source.replace(/as const satisfies MessageTree/g, "");
  source = source.replace(new RegExp(`export const ${exportName} =`), "module.exports =");
  const context = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(source, context, { filename: file });
  return context.module.exports;
}

function flattenKeys(object, prefix = "") {
  const keys = [];
  for (const [key, value] of Object.entries(object)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") keys.push(next);
    else if (value && typeof value === "object") keys.push(...flattenKeys(value, next));
  }
  return keys;
}

const messages = {
  "zh-CN": loadMessageObject(localeFiles["zh-CN"], "zhCN"),
  "zh-TW": loadMessageObject(localeFiles["zh-TW"], "zhTW"),
  "ja-JP": loadMessageObject(localeFiles["ja-JP"], "jaJP"),
  "en-US": loadMessageObject(localeFiles["en-US"], "enUS"),
  "ko-KR": loadMessageObject(localeFiles["ko-KR"], "koKR"),
  "th-TH": loadMessageObject(localeFiles["th-TH"], "thTH"),
  "id-ID": loadMessageObject(localeFiles["id-ID"], "idID"),
  "vi-VN": loadMessageObject(localeFiles["vi-VN"], "viVN"),
  "es-ES": loadMessageObject(localeFiles["es-ES"], "esES"),
  "pt-BR": loadMessageObject(localeFiles["pt-BR"], "ptBR"),
  "fr-FR": loadMessageObject(localeFiles["fr-FR"], "frFR"),
  "de-DE": loadMessageObject(localeFiles["de-DE"], "deDE"),
  "ru-RU": loadMessageObject(localeFiles["ru-RU"], "ruRU"),
};

const CORE_LOCALES = new Set(["zh-CN", "zh-TW", "ja-JP", "en-US", "ko-KR"]);

const flattened = Object.fromEntries(Object.entries(messages).map(([locale, tree]) => [locale, new Set(flattenKeys(tree))]));
const base = flattened["zh-CN"];
const errors = [];
const warnings = [];

for (const [locale, keys] of Object.entries(flattened)) {
  const isCore = CORE_LOCALES.has(locale);
  for (const key of base) {
    if (!keys.has(key)) {
      if (isCore) {
        errors.push(`[Core: ${locale}] missing required key: ${key}`);
      } else {
        warnings.push({ locale, key });
      }
    }
  }
  for (const key of keys) {
    if (!base.has(key)) errors.push(`[${locale}] has extra key not in zh-CN: ${key}`);
  }
}

const routeSource = readFileSync(resolve(root, "src/config/routes.ts"), "utf8");
const routeKeys = [
  ...routeSource.matchAll(/(?:labelKey|titleKey|descriptionKey):\s*"([^"]+)"/g),
].map((match) => match[1]);
for (const key of routeKeys) {
  if (!base.has(key)) errors.push(`route registry references missing i18n key: ${key}`);
}

for (const dir of ["src/app", "src/components", "src/server-pages"]) {
  for (const file of readdirSync(resolve(root, dir), { recursive: true })) {
    if (!file.endsWith(".tsx")) continue;
    const source = readFileSync(resolve(root, dir, file), "utf8");
    for (const [, key] of source.matchAll(/\bt\(\s*locale,\s*["']([\w.-]+)["']/g)) {
      if (!base.has(key)) errors.push(`${dir}/${file}: missing message ${key}`);
    }
  }
}

if (warnings.length > 0) {
  const byLocale = {};
  for (const { locale } of warnings) {
    byLocale[locale] = (byLocale[locale] || 0) + 1;
  }
  console.warn(`\x1b[33m[moenotes] i18n key check warnings (${warnings.length} non-core missing keys falling back to en-US):\x1b[0m`);
  for (const [locale, count] of Object.entries(byLocale)) {
    console.warn(`  - ${locale}: ${count} missing key(s)`);
  }
}

if (errors.length > 0) {
  console.error(`\x1b[31m[moenotes] i18n key check failed (${errors.length} error(s)):\x1b[0m`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`[moenotes] i18n key check passed (${base.size} keys, 5 core locales strictly verified).`);
