// Join the vendored abc2svg source into one module: src/generated/abc2svg.js.
// The order is upstream's own (build.ninja, `abc2svg-$MAJOR.js`).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const vendor = new URL("../vendor/abc2svg/", import.meta.url);
const target = new URL("../src/generated/abc2svg.js", import.meta.url);
const ORDER = [
  "core/license", "core/abc2svg.js", "core/deco.js", "core/draw.js", "font.js", "core/format.js", "core/front.js",
  "core/music.js", "core/parse.js", "core/subs.js", "core/svg.js", "core/tune.js", "core/lyrics.js", "core/gchord.js",
  "core/tail.js", "core/modules.js", "version.txt",
];

export function buildEngine() {
  const sums = new Map(readFileSync(new URL("SHA256SUMS", vendor), "utf8").trim().split("\n").map((line) => line.split(/\s+/).reverse()));
  const parts = ORDER.map((name) => {
    const text = readFileSync(new URL(name, vendor), "utf8");
    if (createHash("sha256").update(text).digest("hex") !== sums.get(name))
      throw new Error(`vendor/abc2svg/${name} is not the official file. Change src/score/engine.ts instead.`);
    // Notes are drawn as shapes (src/page/glyphs.ts), so the font itself is not carried along.
    return name === "font.js" ? `var musicfont = 'url("")'` : text;
  });
  const module = `// Built by scripts/build-engine.mjs from vendor/abc2svg. Do not edit.\n${parts.join("\n")}\nexport { Abc, abc2svg };\n`;
  if (!existsSync(target) || readFileSync(target, "utf8") !== module) writeFileSync(target, module);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildEngine();
