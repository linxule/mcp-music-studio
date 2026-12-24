import { describe, expect, it } from "vitest";
import { parse } from "acorn";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { isBuiltin } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { VERSION } from "../src/version";

// Guards the version single-source-of-truth: src/version.ts is generated from
// package.json by scripts/sync-version.mjs at build. A mismatch here means the
// generated file is stale (e.g. a deploy/publish without a prior `bun run build`).
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

describe("version single source of truth", () => {
  it("src/version.ts VERSION matches package.json version", () => {
    expect(VERSION).toBe(pkg.version);
  });

  it("kimi.plugin.json version matches package.json version", () => {
    const kp = JSON.parse(readFileSync(new URL("../kimi.plugin.json", import.meta.url), "utf8"));
    expect(kp.version).toBe(pkg.version);
  });
});

// Everyone who runs `npx mcp-music-studio` downloads the dependencies: once wrangler (130 MB), later
// 185 packages that were all inside dist/ already. This reads the built files: `bun run build` first.
describe.skipIf(!existsSync(join(root, "dist/index.js")))("the published package", () => {
  const dist = readdirSync(join(root, "dist"), { recursive: true, encoding: "utf8" });
  const read = (file: string) => readFileSync(join(root, "dist", file), "utf8");
  const packages = (names: string[]) => [...new Set(names.filter((n) => !/^[./]/.test(n) && !isBuiltin(n)).map((n) => /^(@[^/]+\/)?[^/]+/.exec(n)![0]))].sort();

  /** What a built file loads by name: import, export from, import() and require(). */
  const loads = (code: string) => {
    const names: string[] = [];
    const visit = (node: any): void => {
      if (!node || typeof node !== "object") return;
      const call = node.type === "CallExpression" && /^_*require$/.test(node.callee.name ?? "") ? node.arguments[0] : null;
      const name = (call ?? node.source)?.value;
      if (typeof name === "string") names.push(name);
      for (const key in node) visit(node[key]);
    };
    visit(parse(code, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true }));
    return names;
  };
  const running = packages(dist.filter((f) => f.endsWith(".js")).flatMap((f) => loads(read(f))));

  it("installs what its files load, and nothing else", () => {
    expect(Object.keys(pkg.dependencies ?? {}).sort()).toEqual(running);
  });

  // Optional, so nobody downloads it to run the server; any version, or npm refuses to install beside zod 3.
  it("names what only its types need, without asking for it", () => {
    const typed = packages(dist.filter((f) => f.endsWith(".d.ts")).flatMap((f) => [...read(f).matchAll(/(?:from|import\() ?"([^"]+)"/g)].map((m) => m[1]!)));
    const { peerDependencies: peers = {}, peerDependenciesMeta: meta = {} } = pkg;
    expect(Object.keys(peers).sort()).toEqual(typed.filter((n) => !running.includes(n)));
    expect(Object.keys(peers).filter((n) => peers[n] !== "*" || !meta[n]?.optional)).toEqual([]);
  });

  it("carries the licence of every package inside its files", () => {
    // Bun writes the path of each module above it. The pages are minified: what only they use is named here.
    const inside = dist.filter((f) => f.endsWith(".js")).flatMap((f) => [...read(f).matchAll(/^\/\/ (?:.*\/)?node_modules(?:\.nosync)?\/((?:@[^/\s]+\/)?[^/\s]+)\//gm)].map((m) => m[1]!));
    const named = new Set([...read("THIRD_PARTY_LICENSES.txt").matchAll(/^## (.+)@\d/gm)].map((m) => m[1]!));
    expect(inside).toContain("quickjs-emscripten-core");
    expect([...new Set([...inside, "@modelcontextprotocol/client", "@modelcontextprotocol/ext-apps", "@strudel/core", "@strudel/transpiler", "source-map", "fraction.js"])].filter((n) => !named.has(n))).toEqual([]);
  });
});

// The MCP Registry rejects server.json descriptions longer than 100 chars
// (422 "expected length <= 100") — it broke the v0.5.0 registry publish.
describe("server.json", () => {
  it("keeps the description within the MCP Registry's 100-char limit", () => {
    const sj = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));
    expect(sj.description.length).toBeLessThanOrEqual(100);
  });
});
