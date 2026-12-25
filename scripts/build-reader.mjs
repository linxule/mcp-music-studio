// Bundles what a page starts as a Worker (src/page/apart.ts) into strings, the ABC reader and its engine first:
// src/generated/reader-js.ts for sheet music, src/generated/score-js.ts for a score in a pattern, and
// src/generated/raster-js.ts for the Stage where there is no graphics chip.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { buildEngine } from "./build-engine.mjs";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

async function script(entry) {
  const [{ output }] = await build({
    root: at("."), configFile: false, logLevel: "error",
    build: { write: false, minify: true, target: "es2022", lib: { entry: at(entry), formats: ["iife"], name: "apart" } },
  });
  // It may be put into a <script> element: never let the text close it.
  return output[0].code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

function write(target, code) {
  const module = `// Built by scripts/build-reader.mjs. Do not edit.\n${code}\n`;
  if (!existsSync(at(target)) || readFileSync(at(target), "utf8") !== module) writeFileSync(at(target), module);
}

export async function buildReader() {
  buildEngine();
  const [reader, score, raster] = [await script("src/page/reader-worker.ts"), await script("src/strudel/score-worker.ts"), await script("src/stage/ink/raster-worker.ts")];
  write("src/generated/reader-js.ts", `export const READER_JS: string = ${JSON.stringify(reader)};`);
  // Not packed: what fetches it packs it, and two machines pack differently. Strudel's file is asked for by its hash,
  // and npm's is built on another machine than our Worker's.
  write("src/generated/score-js.ts", `export const SCORE_JS: string = ${JSON.stringify(score)};`);
  write("src/generated/raster-js.ts", `export const RASTER_JS: string = ${JSON.stringify(raster)};`);
  return { reader: reader.length, score: score.length, raster: raster.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { reader, score, raster } = await buildReader();
  console.error(`[build-reader] sheet music ${reader} characters; a score in a pattern ${score}; a picture without a chip ${raster}`);
}
