// All Stage instrument figures as one content-addressed script: dist/engine/stage-figures-<version>-<hash>.js.
// The Worker serves it, the npm package ships it, and both widgets know its exact sha384 digest (src/generated/stage-figures-file.ts).
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "vite";

function unlinkMatching(dir, pattern) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    if (pattern.test(entry)) unlinkSync(join(dir, entry));
  }
}

const root = resolve(import.meta.dirname, ".."), inside = [];
const [{ output }] = await build({
  root, configFile: false, logLevel: "warn", publicDir: false,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "record", generateBundle: (_, bundle) => { for (const part of Object.values(bundle)) inside.push(...Object.keys(part.modules ?? {})); } }],
  build: {
    write: false, minify: process.env.NODE_ENV !== "development", target: "es2022",
    lib: { entry: join(root, "src/stage/figures-whole.ts"), formats: ["iife"], name: "stageFiguresOfMusicStudio" },
    rollupOptions: { output: { codeSplitting: false } },
  },
});
if (output.length !== 1) throw new Error(`Stage figures should be one file and is ${output.length}: ${output.map(({ fileName }) => fileName).join(", ")}`);

// Two of its sources may answer, one after the other: whoever comes second is let go.
const HERE = /STAGE_FIGURES_KEY = "([^"]+)"/.exec(readFileSync(join(root, "src/stage/here.ts"), "utf8"))[1];
const version = /VERSION = "([\d.]+)"/.exec(readFileSync(join(root, "src/version.ts"), "utf8"))[1];
const text = `/*! Stage figures ${version} for Music Studio. AGPL-3.0-or-later. Source and notices: https://github.com/linxule/mcp-music-studio, THIRD_PARTY_NOTICES.md. */\n"use strict";\nif (!globalThis[Symbol.for("${HERE}")]) {\n${output[0].code}\n}`;
const name = `stage-figures-${version}-${createHash("sha256").update(text).digest("hex").slice(0, 12)}.js`;
for (const folder of ["dist/engine", "worker/static/engine"]) {
  unlinkMatching(join(root, folder), /^stage-figures-.*\.js$/);
  writeFileSync(join(root, folder, name), text);
}
unlinkMatching(join(root, "dist/bundled/engine"), /^stage-figures-.*\.js\.json$/);
writeFileSync(join(root, `dist/bundled/engine/${name}.json`), JSON.stringify(inside));
writeFileSync(join(root, "src/generated/stage-figures-file.ts"), `// Written by scripts/build-stage-figures.mjs.\nexport const STAGE_FIGURES_FILE = "${name}";\nexport const STAGE_FIGURES_INTEGRITY = "sha384-${createHash("sha384").update(text).digest("base64")}";\n`);
console.log(`${name}, ${text.length} characters`);
