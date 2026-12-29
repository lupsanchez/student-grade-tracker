/**
 * Preload for tsx/node: resolve @react-pdf/hyphenate/<lang> via lib/<lang>.js
 * because the package exports only declare the "import" condition.
 */
const Module = require("module");
const path = require("path");
const fs = require("fs");

const original = Module._resolveFilename;
Module._resolveFilename = function patchedResolve(request, parent, isMain, options) {
  const match = /^@react-pdf\/hyphenate\/(.+)$/.exec(request);
  if (match) {
    const lang = match[1];
    const tried = [];
    const candidates = [];
    try {
      const pkg = original.call(this, "@react-pdf/hyphenate/package.json", parent, isMain, options);
      candidates.push(path.join(path.dirname(pkg), "lib", `${lang}.js`));
    } catch {
      /* continue */
    }
    if (parent?.filename) {
      let dir = path.dirname(parent.filename);
      for (let i = 0; i < 8; i++) {
        candidates.push(path.join(dir, "node_modules", "@react-pdf", "hyphenate", "lib", `${lang}.js`));
        const parentDir = path.dirname(dir);
        if (parentDir === dir) break;
        dir = parentDir;
      }
    }
    for (const file of candidates) {
      tried.push(file);
      if (fs.existsSync(file)) return file;
    }
  }
  return original.call(this, request, parent, isMain, options);
};
