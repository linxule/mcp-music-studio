import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { buildHearing } from "./scripts/build-hearing.mjs";
import { buildReader } from "./scripts/build-reader.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
await buildReader();
await buildHearing();

// The Worker imports the built widgets as text (`wrangler.config.ts` -> rules: Text).
// Vite has its own opinions about .html, so teach the test runner the same rule.
// Falls back to a stub when dist/ hasn't been built, so `bunx vitest run` works
// on a clean checkout; the fingerprint assertions only need SOME stable text.
const HTML_PREFIX = "\0html-as-text:";
const htmlAsText = {
  name: "html-as-text",
  enforce: "pre" as const,
  resolveId(source: string, importer?: string) {
    if (source.startsWith(HTML_PREFIX)) return source;
    if (!/\.(?:html|txt|wasm)$/.test(source)) return null;
    const file =
      importer && source.startsWith(".")
        ? path.resolve(path.dirname(importer), source)
        : source;
    return HTML_PREFIX + file;
  },
  load(id: string) {
    if (!id.startsWith(HTML_PREFIX)) return null;
    const file = id.slice(HTML_PREFIX.length);
    // There it is a module that has been compiled when the Worker was deployed.
    if (file.endsWith(".wasm")) return `import { readFileSync } from "node:fs"; export default new WebAssembly.Module(readFileSync(${JSON.stringify(file)}));`;
    const text = existsSync(file)
      ? readFileSync(file, "utf-8")
      : "<!doctype html><!-- dist not built: vitest html stub -->";
    return `export default ${JSON.stringify(text)};`;
  },
};

const ISOLATED_TESTS = [
  "tests/audio-unlock.test.ts",
  "tests/exhaustive/stage-shape.test.ts",
  "tests/recording.test.ts",
  "tests/search-docs.test.ts",
  "tests/stage-arrival.test.ts",
  "tests/stage-faults.test.ts",
  "tests/stage-reach.test.ts",
  "tests/strudel-app-modules.test.ts",
  "tests/strudel-validate-isolation.test.ts",
  "tests/studio-review.test.ts",
  "tests/view-memory.test.ts",
];

const sharedTest = {
  environment: "node" as const,
  deps: { moduleDirectories: ["/node_modules/", "/node_modules.nosync/"] },
  // Ends what never ends. How fast something is, is asked where it matters, not by every test on a busy machine.
  setupFiles: ["tests/chance.ts"],
  testTimeout: 180_000,
};

export default defineConfig({
  plugins: [htmlAsText],
  test: {
    ...sharedTest,
    projects: [
      {
        extends: true,
        test: {
          name: "isolated",
          include: ISOLATED_TESTS,
          isolate: true,
        },
      },
      {
        extends: true,
        test: {
          name: "fast",
          include: ["tests/**/*.test.ts"],
          exclude: ISOLATED_TESTS,
          isolate: false,
        },
      },
    ],
  },
});
