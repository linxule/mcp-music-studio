import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { buildEngine } from "./scripts/build-engine.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
buildEngine();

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
    if (!source.endsWith(".html")) return null;
    const file =
      importer && source.startsWith(".")
        ? path.resolve(path.dirname(importer), source)
        : source;
    return HTML_PREFIX + file;
  },
  load(id: string) {
    if (!id.startsWith(HTML_PREFIX)) return null;
    const file = id.slice(HTML_PREFIX.length);
    const text = existsSync(file)
      ? readFileSync(file, "utf-8")
      : "<!doctype html><!-- dist not built: vitest html stub -->";
    return `export default ${JSON.stringify(text)};`;
  },
};

const ISOLATED_TESTS = [
  "tests/audio-unlock.test.ts",
  "tests/note-audition.test.ts",
  "tests/recording.test.ts",
  "tests/soundfont-cache.test.ts",
  "tests/strudel-app-modules.test.ts",
  "tests/strudel-validate-isolation.test.ts",
  "tests/studio-review.test.ts",
  "tests/synth-transport.test.ts",
  "tests/view-memory.test.ts",
];

const sharedTest = {
  environment: "node" as const,
  deps: { moduleDirectories: ["/node_modules/", "/node_modules.nosync/"] },
  server: {
    deps: {
      inline: [/@strudel\//, /@kabelsalat\//],
    },
  },
};

export default defineConfig({
  plugins: [htmlAsText],
  resolve: {
    alias: [
      {
        find: /^@kabelsalat\/web$/,
        replacement: path.resolve(
          root,
          "node_modules/@kabelsalat/web/dist/index.mjs",
        ),
      },
    ],
  },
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
