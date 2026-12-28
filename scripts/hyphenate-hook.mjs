/**
 * Node loader hook: map @react-pdf/hyphenate/<lang> subpaths for tsx/CJS resolution.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function resolveHyphenateLang(lang) {
  try {
    const pkg = require.resolve("@react-pdf/hyphenate/package.json");
    return pathToFileURL(join(dirname(pkg), "lib", `${lang}.js`)).href;
  } catch {
    return null;
  }
}

export async function resolve(specifier, context, nextResolve) {
  const match = /^@react-pdf\/hyphenate\/(.+)$/.exec(specifier);
  if (match) {
    const url = resolveHyphenateLang(match[1]);
    if (url) {
      return { shortCircuit: true, url, format: "module" };
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  return nextLoad(url, context);
}

// Silence unused import in some Node versions
void readFileSync;
