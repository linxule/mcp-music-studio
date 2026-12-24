// Bundles the listening into one string, src/generated/hearing-js.ts, which src/hearing/listener.ts starts as a Worker.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

export async function buildHearing() {
  const [{ output }] = await build({
    root: at("."), configFile: false, logLevel: "error",
    build: { write: false, minify: true, target: "es2022", lib: { entry: at("src/hearing/worker.ts"), formats: ["iife"], name: "hearing" } },
  });
  // It may be put into a <script> element: never let the text close it.
  const js = output[0].code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
  const module = `// Built by scripts/build-hearing.mjs. Do not edit.\nexport const HEARING_JS: string = ${JSON.stringify(js)};\n`;
  const target = at("src/generated/hearing-js.ts");
  if (!existsSync(target) || readFileSync(target, "utf8") !== module) writeFileSync(target, module);
  return js.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.error(`[build-hearing] ${await buildHearing()} characters`);
