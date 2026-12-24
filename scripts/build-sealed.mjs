// Makes two scripts of Strudel with the stage, and of our listener, to be loaded into QuickJS (src/sealed/seal.ts),
// and lays the engine beside it: dist/sealed.txt and dist/quickjs.wasm (as text, or the Worker's
// bundler would take it for a program of ours). With bun, whose bundler keeps the order of modules.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { BETWEEN } from "../src/sealed/between.ts";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const { resolve } = createRequire(import.meta.url);

/** Inside, fractions are counted in ordinary numbers as long as those are exact. */
const numbers = { name: "fractions", setup(build) {
  build.onResolve({ filter: /^fraction\.js$/ }, ({ importer }) => (importer.endsWith("src/sealed/fraction.ts") ? undefined : { path: at("src/sealed/fraction.ts") }));
} };

export async function buildSealed() {
  const scripts = [], inputs = new Set();
  for (const entry of ["entry", "entry-reads"]) {
    const built = await Bun.build({ entrypoints: [at(`src/sealed/${entry}.ts`)], target: "browser", format: "iife", minify: true, metafile: true, plugins: [numbers] });
    if (!built.success) throw new AggregateError(built.logs, `src/sealed/${entry}.ts could not be bundled`);
    // A script has no address of its own.
    scripts.push((await built.outputs[0].text()).replaceAll("import.meta.url", '""'));
    for (const output of Object.values(built.metafile.outputs)) for (const file of Object.keys(output.inputs)) inputs.add(file);
  }
  const code = scripts.join(BETWEEN);
  mkdirSync(at("dist/bundled"), { recursive: true });
  writeFileSync(at("dist/sealed.txt"), code);
  writeFileSync(at("dist/bundled/sealed.txt.json"), JSON.stringify([...inputs]));
  copyFileSync(resolve("@jitl/quickjs-wasmfile-release-sync/wasm"), at("dist/quickjs.wasm"));
  return code.length;
}

if (import.meta.main) {
  console.error(`[build-sealed] ${await buildSealed()} characters`);
  // For scripts/check-sealed.mjs, without building all the rest: the process that reads, and whoever starts it.
  if (process.argv.includes("--child")) for (const [entry, outdir] of [["strudel-validate-child", "dist"], ["strudel-validate", "dist/checks"]]) {
    const { success, logs } = await Bun.build({ entrypoints: [at(`src/shared/${entry}.ts`)], outdir: at(outdir), target: "node" });
    if (!success) throw new AggregateError(logs, entry);
  }
}
