import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

function newestMtime(rel: string): number {
  const full = path.join(root, rel);
  if (!existsSync(full)) return 0;
  const st = statSync(full);
  if (!st.isDirectory()) return st.mtimeMs;
  let newest = 0;
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const child = newestMtime(path.join(rel, entry.name));
    if (child > newest) newest = child;
  }
  return newest;
}

function needsRebuild(outputs: readonly string[], inputs: readonly string[]): boolean {
  let oldestOutput = Infinity;
  for (const out of outputs) {
    const full = path.join(root, out);
    if (!existsSync(full)) return true;
    const mtime = statSync(full).mtimeMs;
    if (mtime < oldestOutput) oldestOutput = mtime;
  }
  return inputs.some((input) => newestMtime(input) > oldestOutput);
}

if (
  needsRebuild(
    [
      "src/generated/abc2svg.js",
      "src/generated/reader-js.ts",
      "src/generated/score-js.ts",
      "src/generated/raster-js.ts",
    ],
    [
      "src/core",
      "src/score",
      "src/page",
      "src/stage/ink",
      "src/stage/playing.ts",
      "src/stage/solids.ts",
      "src/strudel/score-worker.ts",
      "src/strudel/score-plan.ts",
      "src/strudel/score-facts.ts",
      "src/sound/gm.ts",
      "src/shared/theirs.ts",
      "src/stage/pace.ts",
      "vendor/abc2svg",
      "scripts/build-reader.mjs",
      "scripts/build-engine.mjs",
    ],
  )
) {
  const { buildReader } = (await import("./scripts/build-reader.mjs" as string)) as {
    buildReader: () => Promise<unknown>;
  };
  await buildReader();
}

if (
  needsRebuild(
    ["src/generated/hearing-js.ts"],
    ["src/hearing", "src/sound/give-back.ts", "scripts/build-hearing.mjs"],
  )
) {
  const { buildHearing } = (await import("./scripts/build-hearing.mjs" as string)) as {
    buildHearing: () => Promise<unknown>;
  };
  await buildHearing();
}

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
  "tests/score/lying-engine.test.ts",
  "tests/search-docs.test.ts",
  "tests/sound/recorded.test.ts",
  "tests/stage-arrival.test.ts",
  "tests/stage-bows.test.ts",
  "tests/stage-faults.test.ts",
  "tests/stage-figures-fetched.test.ts",
  "tests/stage-reach.test.ts",
  "tests/strudel-app-modules.test.ts",
  "tests/strudel-fetched.test.ts",
  "tests/strudel-score-kept.test.ts",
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
