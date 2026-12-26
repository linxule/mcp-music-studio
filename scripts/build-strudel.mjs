// Strudel and its editor as one script, named by what is in it: dist/engine/strudel-<version>-<hash>.js. The Worker
// serves it, the npm package has it, and the page that asks for it knows its hash (src/generated/strudel-file.ts).
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "vite";
import { strudel } from "./lib/strudel.mjs";

function unlinkMatching(dir, pattern) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    if (pattern.test(entry)) unlinkSync(join(dir, entry));
  }
}

const root = resolve(import.meta.dirname, ".."), engine = strudel(root), inside = [];
const [{ output }] = await build({
  root, configFile: false, logLevel: "warn", publicDir: false,
  // Strudel's own scheduler would look for its worker beside the module; ours has none (src/strudel/transport.ts).
  define: { "process.env.NODE_ENV": '"production"', "import.meta.url": "undefined" },
  plugins: [engine, { name: "record", generateBundle: (_, bundle) => { for (const part of Object.values(bundle)) inside.push(...Object.keys(part.modules ?? {})); } }],
  build: {
    write: false, minify: process.env.NODE_ENV !== "development", target: "es2022",
    lib: { entry: join(root, "src/strudel/whole.ts"), formats: ["iife"], name: "strudelOfMusicStudio" },
    rollupOptions: { output: { codeSplitting: false } },
  },
});
if (output.length !== 1) throw new Error(`Strudel should be one file and is ${output.length}: ${output.map(({ fileName }) => fileName).join(", ")}`);

// Two of its sources may answer, one after the other: whoever comes second is let go.
const HERE = /Symbol\.for\("([^"]+)"\)/.exec(readFileSync(join(root, "src/strudel/here.ts"), "utf8"))[1];
const version = /VERSION = "([\d.]+)"/.exec(readFileSync(join(root, "src/strudel/player.ts"), "utf8"))[1];
const text = `/*! Strudel ${version} (https://strudel.cc) as changed and built by Music Studio. AGPL-3.0-or-later. Source and notices: https://github.com/linxule/mcp-music-studio, THIRD_PARTY_NOTICES.md. */\n"use strict";\nif (!globalThis[Symbol.for("${HERE}")]) {\n${output[0].code}\n}`;
const name = `strudel-${version}-${createHash("sha256").update(text).digest("hex").slice(0, 12)}.js`;
for (const folder of ["dist/engine", "worker/static/engine"]) {
  unlinkMatching(join(root, folder), /^strudel-.*\.js$/);
  writeFileSync(join(root, folder, name), text);
}
unlinkMatching(join(root, "dist/bundled/engine"), /^strudel-.*\.js\.json$/);
writeFileSync(join(root, `dist/bundled/engine/${name}.json`), JSON.stringify([...inside, ...engine.api.inside]));
writeFileSync(join(root, "src/generated/strudel-file.ts"), `// Written by scripts/build-strudel.mjs.\nexport const STRUDEL_FILE = "${name}";\nexport const STRUDEL_INTEGRITY = "sha384-${createHash("sha384").update(text).digest("base64")}";\n`);
console.log(`${name}, ${text.length} characters`);
