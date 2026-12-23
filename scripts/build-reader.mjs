// Bundles the ABC reader and its engine into one string, src/generated/reader-js.ts,
// which src/page/reader.ts starts as a Worker.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { buildEngine } from "./build-engine.mjs";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

export async function buildReader() {
  buildEngine();
  const [{ output }] = await build({
    root: at("."), configFile: false, logLevel: "error",
    build: { write: false, minify: true, target: "es2022", lib: { entry: at("src/page/reader-worker.ts"), formats: ["iife"], name: "reader" } },
  });
  // It may be put into a <script> element: never let the text close it.
  const js = output[0].code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
  const module = `// Built by scripts/build-reader.mjs. Do not edit.\nexport const READER_JS: string = ${JSON.stringify(js)};\n`;
  const target = at("src/generated/reader-js.ts");
  if (!existsSync(target) || readFileSync(target, "utf8") !== module) writeFileSync(target, module);
  return js.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.error(`[build-reader] ${await buildReader()} characters`);
