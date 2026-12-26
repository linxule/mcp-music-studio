import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { shaders } from "./scripts/lib/glsl.mjs";
import { strudel } from "./scripts/lib/strudel.mjs";

// NOTE: no @cloudflare/vite-plugin here. This config only builds the two
// self-contained ext-apps widget HTML files; the Worker has its own package
// and wrangler config (worker/) and imports the built HTML as text. The plugin
// only ever emitted stray dist/.assetsignore + dist/wrangler.json into the npm
// tarball, and it dragged wrangler (~130MB) into runtime dependencies.

const INPUT = process.env.INPUT;
if (!INPUT) {
  throw new Error("INPUT environment variable is not set");
}

const isDevelopment = process.env.NODE_ENV === "development";

const engine = strudel(import.meta.dirname);

const WIDGET_PAGES = new Set(["mcp-app.html", "strudel-app.html"]);

/** The chat widgets fetch large immutable packs on demand (scripts/build-strudel.mjs, scripts/build-stage-figures.mjs). */
const apart: Plugin = {
  name: "assets-apart",
  enforce: "pre",
  apply: () => WIDGET_PAGES.has(INPUT),
  resolveId(source, importer) {
    const from = importer?.replaceAll("\\", "/");
    if (INPUT === "strudel-app.html" && source === "./player.js" && from?.endsWith("src/strudel/engine.ts")) {
      return resolve(import.meta.dirname, "src/strudel/fetched.ts");
    }
    if (/^\.\/figures-direct(?:\.[jt]s)?$/.test(source) && from?.endsWith("src/stage/instruments.ts")) {
      return resolve(import.meta.dirname, "src/stage/figures-fetched.ts");
    }
    return null;
  },
};

/**
 * The library writes every message to the console, and a browser keeps what is written there for as long as the
 * page is open, a saved sound file as well.
 */
const silent: Plugin = {
  name: "silent",
  transform(code, id) {
    if (!/@modelcontextprotocol\/ext-apps\/dist\/src\/app(-bridge)?\.js$/.test(id)) return null;
    const LOGS = /console\.debug\("(?:Sending|Parsed) message",[\w$.]+\)/g, found = code.match(LOGS)?.length;
    if (found !== 2) this.error(`The library writes messages to the console in ${found ?? 0} places, and not in 2: look at them`);
    return { code: code.replace(LOGS, "void 0"), map: null };
  },
};

/** Writes down what went into the page, for scripts/collect-licenses.mjs. */
const record: Plugin = {
  name: "record",
  generateBundle(_options, bundle) {
    const files = Object.values(bundle).flatMap((part) => (part.type === "chunk" ? Object.keys(part.modules) : []));
    const record = `dist/bundled/${INPUT}.json`;
    mkdirSync(dirname(record), { recursive: true });
    writeFileSync(record, JSON.stringify([...files, ...engine.api.inside]));
  },
};

export default defineConfig({
  plugins: [apart, engine, silent, shaders(), record, viteSingleFile()],
  build: {
    sourcemap: isDevelopment ? "inline" : undefined,
    cssMinify: !isDevelopment,
    minify: !isDevelopment,

    rollupOptions: {
      input: INPUT,
      // None of these does anything by being there, but only we know that: a page that uses none of it leaves it out.
      treeshake: { moduleSideEffects: (id) => !/node_modules\/(acorn|zod|@modelcontextprotocol)\//.test(id) },
    },
    outDir: "dist",
    emptyOutDir: false,
  },
});