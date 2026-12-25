import { existsSync, readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE_BUILTINS = new Set(
  builtinModules.flatMap((m) => (m.startsWith("node:") ? [m, m.slice(5)] : [m, `node:${m}`])),
);
const FORBIDDEN_CORE_DOM_GLOBALS = new Set(["window", "document", "HTMLElement"]);
const ISOLATION_REQUIRED_VI_METHODS = new Set(["mock", "doMock", "resetModules"]);

interface BunTranspilerLike {
  scanImports(code: string): Array<{ path: string; kind: string }>;
}
const BunTranspilerCtor = (
  globalThis as { Bun?: { Transpiler?: new (opts: { loader: "ts" }) => BunTranspilerLike } }
).Bun?.Transpiler;
const bunTranspiler = BunTranspilerCtor ? new BunTranspilerCtor({ loader: "ts" }) : null;

function toPosix(relPath: string): string {
  return relPath.split(path.sep).join("/");
}

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = toPosix(path.relative(ROOT, full));
    if (entry.isDirectory()) {
      if (rel === "src/generated") continue;
      walkTsFiles(full, out);
    } else if (
      entry.isFile() &&
      /\.(?:ts|tsx)$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(rel);
    }
  }
  return out;
}

/** Extract static literal string from a dynamic `import("...")` expression slice. */
function literalSpecifier(slice: string): string | null {
  const trimmed = slice.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  if (trimmed.startsWith("`") && trimmed.endsWith("`") && !trimmed.includes("${")) {
    return trimmed.slice(1, -1);
  }
  return null;
}

/**
 * Scan runtime import specifiers (ignoring `import type` and type-only re-exports).
 * Uses `Bun.Transpiler` when executed on Bun, and Vite's native OXC `parseSync`
 * when Vitest runs on Node (`#!/usr/bin/env node`), with 0-diff parity across the repo.
 */
function scanRuntimeSpecifiers(relFile: string, code: string): string[] {
  if (bunTranspiler) {
    return [...new Set(bunTranspiler.scanImports(code).map((imp) => imp.path))];
  }
  const parsed = parseSync(relFile, code);
  const specs = new Set<string>();
  for (const imp of parsed.module.staticImports) {
    if (imp.entries.length === 0 || imp.entries.some((entry) => !entry.isType)) {
      specs.add(imp.moduleRequest.value);
    }
  }
  for (const exp of parsed.module.staticExports) {
    for (const entry of exp.entries) {
      if (entry.moduleRequest && !entry.isType) {
        specs.add(entry.moduleRequest.value);
      }
    }
  }
  for (const dyn of parsed.module.dynamicImports) {
    const lit = literalSpecifier(code.slice(dyn.moduleRequest.start, dyn.moduleRequest.end));
    if (lit !== null) specs.add(lit);
  }
  return [...specs];
}

function resolveRelativeTs(
  fromRel: string,
  specifier: string,
  knownFiles: ReadonlySet<string>,
): string | null {
  const clean = specifier.split(/[?#]/, 1)[0]!;
  if (!clean.startsWith(".")) return null;
  const absBase = path.resolve(ROOT, path.dirname(fromRel), clean);
  const relBase = toPosix(path.relative(ROOT, absBase));
  const candidates = [
    relBase,
    relBase.replace(/\.(?:[cm]?js|jsx)$/, ".ts"),
    relBase.replace(/\.(?:[cm]?js|jsx)$/, ".tsx"),
    `${relBase}.ts`,
    `${relBase}.tsx`,
    `${relBase}/index.ts`,
    `${relBase}/index.tsx`,
  ];
  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) return candidate;
  }
  return null;
}

interface ScannedCodebase {
  readonly files: readonly string[];
  readonly knownFiles: ReadonlySet<string>;
  readonly sources: ReadonlyMap<string, string>;
  readonly runtimeSpecifiers: ReadonlyMap<string, readonly string[]>;
  readonly runtimeEdges: ReadonlyMap<string, readonly string[]>;
}

function scanCodebase(): ScannedCodebase {
  const files = [
    ...walkTsFiles(path.join(ROOT, "src")),
    ...walkTsFiles(path.join(ROOT, "worker/src")),
    "server.ts",
    "main.ts",
  ].sort();
  const knownFiles = new Set(files);
  const sources = new Map<string, string>();
  const runtimeSpecifiers = new Map<string, readonly string[]>();
  const runtimeEdges = new Map<string, readonly string[]>();

  for (const rel of files) {
    const code = readFileSync(path.join(ROOT, rel), "utf8");
    sources.set(rel, code);
    const specs = scanRuntimeSpecifiers(rel, code);
    runtimeSpecifiers.set(rel, specs);
    const resolved: string[] = [];
    for (const spec of specs) {
      const target = resolveRelativeTs(rel, spec, knownFiles);
      if (target && !resolved.includes(target)) resolved.push(target);
    }
    runtimeEdges.set(rel, resolved);
  }

  return { files, knownFiles, sources, runtimeSpecifiers, runtimeEdges };
}

/** Reconstruct a concrete directed cycle `a -> b -> ... -> a` inside a non-trivial SCC. */
function findCyclePathInScc(
  scc: readonly string[],
  edges: ReadonlyMap<string, readonly string[]>,
): string[] {
  const start = [...scc].sort()[0]!;
  if (scc.length === 1) return [start, start];
  const inScc = new Set(scc);
  const parent = new Map<string, string>();
  const queue: string[] = [];

  for (const next of edges.get(start) ?? []) {
    if (!inScc.has(next)) continue;
    if (next === start) return [start, start];
    parent.set(next, start);
    queue.push(next);
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of edges.get(cur) ?? []) {
      if (!inScc.has(next)) continue;
      if (next === start) {
        const chain = [start, cur];
        let p = parent.get(cur);
        while (p && p !== start) {
          chain.push(p);
          p = parent.get(p);
        }
        chain.push(start);
        return chain.reverse();
      }
      if (!parent.has(next)) {
        parent.set(next, cur);
        queue.push(next);
      }
    }
  }
  return [...scc, start];
}

/** Tarjan's strongly connected components algorithm, returning formatted cycle paths. */
function findRuntimeCycles(
  files: readonly string[],
  edges: ReadonlyMap<string, readonly string[]>,
): string[] {
  let nextIndex = 0;
  const indexByNode = new Map<string, number>();
  const lowlinkByNode = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[] = [];

  function strongConnect(v: string): void {
    indexByNode.set(v, nextIndex);
    lowlinkByNode.set(v, nextIndex);
    nextIndex++;
    stack.push(v);
    onStack.add(v);

    for (const w of edges.get(v) ?? []) {
      if (!indexByNode.has(w)) {
        strongConnect(w);
        lowlinkByNode.set(v, Math.min(lowlinkByNode.get(v)!, lowlinkByNode.get(w)!));
      } else if (onStack.has(w)) {
        lowlinkByNode.set(v, Math.min(lowlinkByNode.get(v)!, indexByNode.get(w)!));
      }
    }

    if (lowlinkByNode.get(v) === indexByNode.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);

      const hasSelfLoop = scc.length === 1 && (edges.get(v) ?? []).includes(v);
      if (scc.length > 1 || hasSelfLoop) {
        cycles.push(findCyclePathInScc(scc, edges).join(" -> "));
      }
    }
  }

  for (const file of files) {
    if (!indexByNode.has(file)) strongConnect(file);
  }
  return cycles;
}

/** Walk an ESTree AST for value or type identifier references to forbidden DOM globals. */
function collectDomGlobalReferences(astRoot: unknown): string[] {
  const hits = new Set<string>();

  function visit(node: unknown, parent: Record<string, unknown> | null): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, parent);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.type === "Identifier" && typeof rec.name === "string") {
      if (FORBIDDEN_CORE_DOM_GLOBALS.has(rec.name)) {
        const isNonGlobalMemberProp =
          parent?.type === "MemberExpression" &&
          parent.property === node &&
          parent.computed === false &&
          !(
            typeof parent.object === "object" &&
            parent.object !== null &&
            (parent.object as Record<string, unknown>).type === "Identifier" &&
            (parent.object as Record<string, unknown>).name === "globalThis"
          );
        const isNonComputedObjectKey =
          (parent?.type === "Property" ||
            parent?.type === "PropertyDefinition" ||
            parent?.type === "MethodDefinition" ||
            parent?.type === "TSPropertySignature" ||
            parent?.type === "TSMethodSignature") &&
          parent.key === node &&
          parent.computed === false;

        if (!isNonGlobalMemberProp && !isNonComputedObjectKey) {
          hits.add(rec.name);
        }
      }
      return;
    }

    for (const [key, value] of Object.entries(rec)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      visit(value, rec);
    }
  }

  visit(astRoot, null);
  return [...hits].sort();
}

/** Extract string literals from `const ISOLATED_TESTS = [...]` in `vitest.config.ts`. */
function extractIsolatedTests(vitestConfigCode: string): string[] {
  const parsed = parseSync("vitest.config.ts", vitestConfigCode);
  for (const stmt of parsed.program.body as unknown as Array<Record<string, unknown>>) {
    const decl =
      stmt.type === "ExportNamedDeclaration" && stmt.declaration
        ? (stmt.declaration as Record<string, unknown>)
        : stmt;
    if (decl.type !== "VariableDeclaration" || !Array.isArray(decl.declarations)) continue;
    for (const rawDeclarator of decl.declarations as Array<Record<string, unknown>>) {
      const id = rawDeclarator.id as Record<string, unknown> | undefined;
      if (id?.type !== "Identifier" || id.name !== "ISOLATED_TESTS") continue;
      let init = rawDeclarator.init as Record<string, unknown> | undefined;
      while (init?.type === "TSAsExpression" || init?.type === "TSSatisfiesExpression") {
        init = init.expression as Record<string, unknown> | undefined;
      }
      if (init?.type !== "ArrayExpression" || !Array.isArray(init.elements)) {
        throw new Error("ISOLATED_TESTS in vitest.config.ts must be a static array literal");
      }
      return init.elements.map((el, idx) => {
        const elem = el as Record<string, unknown> | null;
        if (elem?.type !== "Literal" || typeof elem.value !== "string") {
          throw new Error(
            `ISOLATED_TESTS[${idx}] in vitest.config.ts must be a string literal`,
          );
        }
        return elem.value;
      });
    }
  }
  throw new Error("Could not locate ISOLATED_TESTS declaration in vitest.config.ts");
}

/** Walk an ESTree AST for `vi.mock(...)`, `vi.doMock(...)`, or `vi.resetModules(...)` calls. */
function collectVitestIsolationCalls(astRoot: unknown): string[] {
  const hits = new Set<string>();

  function visit(node: unknown): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.type === "CallExpression") {
      let callee = rec.callee as Record<string, unknown> | undefined;
      if (callee?.type === "ChainExpression") {
        callee = callee.expression as Record<string, unknown> | undefined;
      }
      if (callee?.type === "MemberExpression") {
        const obj = callee.object as Record<string, unknown> | undefined;
        const prop = callee.property as Record<string, unknown> | undefined;
        const computed = callee.computed === true;
        if (obj?.type === "Identifier" && obj.name === "vi") {
          const methodName =
            !computed && prop?.type === "Identifier" && typeof prop.name === "string"
              ? prop.name
              : computed && prop?.type === "Literal" && typeof prop.value === "string"
                ? prop.value
                : null;
          if (methodName && ISOLATION_REQUIRED_VI_METHODS.has(methodName)) {
            hits.add(`vi.${methodName}(`);
          }
        }
      }
    }

    for (const [key, value] of Object.entries(rec)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      visit(value);
    }
  }

  visit(astRoot);
  return [...hits].sort();
}

/** Find shortest transitive runtime import chain from `roots` to any target matching `isTarget`. */
function findShortestImportChain(
  roots: readonly string[],
  edges: ReadonlyMap<string, readonly string[]>,
  isTarget: (relFile: string) => boolean,
): string[] | null {
  const parent = new Map<string, string | null>();
  const queue: string[] = [];
  for (const root of roots) {
    if (!parent.has(root)) {
      parent.set(root, null);
      queue.push(root);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (isTarget(cur)) {
      const chain: string[] = [];
      let step: string | null = cur;
      while (step !== null) {
        chain.push(step);
        step = parent.get(step) ?? null;
      }
      return chain.reverse();
    }
    for (const next of edges.get(cur) ?? []) {
      if (!parent.has(next)) {
        parent.set(next, cur);
        queue.push(next);
      }
    }
  }
  return null;
}

let cachedCodebase: ScannedCodebase | null = null;
function getCodebase(): ScannedCodebase {
  return (cachedCodebase ??= scanCodebase());
}

describe("architecture & layer DAG invariants", () => {
  it("Invariant 1: zero file-level runtime circular dependencies (SCCs) across src/, worker/src/, server.ts, and main.ts", () => {
    const codebase = getCodebase();
    const cycles = findRuntimeCycles(codebase.files, codebase.runtimeEdges);
    expect(
      cycles,
      cycles.length > 0
        ? `Runtime circular dependencies detected:\n  ${cycles.join("\n  ")}`
        : undefined,
    ).toEqual([]);
  });

  it("Invariant 2: src/core/ purity (0 external/upward imports, 0 node:* imports, 0 window/document/HTMLElement references)", () => {
    const codebase = getCodebase();
    const coreFiles = codebase.files.filter((rel) => rel.startsWith("src/core/"));
    expect(coreFiles.length).toBeGreaterThan(0);

    const coreRoot = path.join(ROOT, "src/core") + path.sep;
    const violations: string[] = [];

    for (const rel of coreFiles) {
      const code = codebase.sources.get(rel)!;
      const parsed = parseSync(rel, code);

      // Collect ALL module specifiers (runtime AND `import type` / `export type` AND dynamic `import()`).
      const allSpecifiers: string[] = [];
      for (const imp of parsed.module.staticImports) {
        allSpecifiers.push(imp.moduleRequest.value);
      }
      for (const exp of parsed.module.staticExports) {
        for (const entry of exp.entries) {
          if (entry.moduleRequest) allSpecifiers.push(entry.moduleRequest.value);
        }
      }
      for (const dyn of parsed.module.dynamicImports) {
        const rawSlice = code.slice(dyn.moduleRequest.start, dyn.moduleRequest.end);
        const lit = literalSpecifier(rawSlice);
        allSpecifiers.push(lit ?? `<dynamic:${rawSlice.trim()}>`);
      }

      for (const spec of allSpecifiers) {
        if (spec.startsWith("node:") || NODE_BUILTINS.has(spec)) {
          violations.push(`${rel}: forbidden Node builtin import "${spec}"`);
          continue;
        }
        if (!spec.startsWith(".")) {
          violations.push(`${rel}: forbidden external import "${spec}" outside src/core/`);
          continue;
        }
        const clean = spec.split(/[?#]/, 1)[0]!;
        const resolvedAbs = path.resolve(ROOT, path.dirname(rel), clean);
        if (!resolvedAbs.startsWith(coreRoot)) {
          violations.push(`${rel}: upward/out-of-core import "${spec}"`);
        }
      }

      const domRefs = collectDomGlobalReferences(parsed.program);
      for (const domGlobal of domRefs) {
        violations.push(`${rel}: forbidden DOM global reference "${domGlobal}"`);
      }
    }

    expect(
      violations,
      violations.length > 0 ? `src/core/ purity violations:\n  ${violations.join("\n  ")}` : undefined,
    ).toEqual([]);
  });

  it("Invariant 3: upward-edge ratchet on src/shared/ (runtimeUpwardEdges <= 28)", () => {
    const codebase = getCodebase();
    const upwardEdges: string[] = [];
    for (const rel of codebase.files) {
      if (!/^src\/shared\/[^/]+\.tsx?$/.test(rel)) continue;
      for (const target of codebase.runtimeEdges.get(rel) ?? []) {
        if (!target.startsWith("src/shared/") && !target.startsWith("src/core/")) {
          upwardEdges.push(`${rel} -> ${target}`);
        }
      }
    }

    expect(
      upwardEdges.length,
      `src/shared/ runtime upward edges grew past ratchet (28) to ${upwardEdges.length}:\n  ${upwardEdges.join("\n  ")}`,
    ).toBeLessThanOrEqual(28);
  });

  it("Invariant 4: production isolation of test/dev helpers (strudel-validate-core and studio-schemas)", () => {
    const codebase = getCodebase();
    const forbiddenSpecPattern =
      /(?:^|\/)(?:strudel-validate-core|studio-schemas)(?:\.(?:[cm]?[jt]sx?))?$/;
    const violations: string[] = [];

    for (const rel of codebase.files) {
      if (rel === "src/shared/strudel-validate-core.ts") continue;

      for (const spec of codebase.runtimeSpecifiers.get(rel) ?? []) {
        const clean = spec.split(/[?#]/, 1)[0]!;
        const resolved = resolveRelativeTs(rel, spec, codebase.knownFiles);
        if (
          forbiddenSpecPattern.test(clean) ||
          resolved === "src/shared/strudel-validate-core.ts" ||
          resolved === "src/studio-schemas.ts"
        ) {
          violations.push(`${rel} -> ${spec}`);
        }
      }
    }

    expect(
      violations,
      violations.length > 0
        ? `Test/dev helper imported in production module:\n  ${violations.join("\n  ")}`
        : undefined,
    ).toEqual([]);
  });

  it("Invariant 5: widget bundle boundary (neither sheet nor strudel widget transitively imports src/shared/tool-defs.ts)", () => {
    const codebase = getCodebase();
    const isToolDefs = (rel: string) =>
      rel === "src/shared/tool-defs.ts" || rel.endsWith("/tool-defs.ts");

    const sheetRoots = codebase.files.filter(
      (rel) => rel === "src/mcp-app.ts" || rel.startsWith("src/sheet/"),
    );
    const strudelRoots = codebase.files.filter(
      (rel) => rel === "src/strudel-app.ts" || rel.startsWith("src/strudel-app/"),
    );
    expect(sheetRoots).toContain("src/mcp-app.ts");
    expect(strudelRoots).toContain("src/strudel-app.ts");

    const sheetLeak = findShortestImportChain(sheetRoots, codebase.runtimeEdges, isToolDefs);
    expect(
      sheetLeak,
      sheetLeak ? `Sheet widget transitively imports tool-defs:\n  ${sheetLeak.join(" -> ")}` : undefined,
    ).toBeNull();

    const strudelLeak = findShortestImportChain(strudelRoots, codebase.runtimeEdges, isToolDefs);
    expect(
      strudelLeak,
      strudelLeak
        ? `Strudel widget transitively imports tool-defs:\n  ${strudelLeak.join(" -> ")}`
        : undefined,
    ).toBeNull();
  });

  it("Invariant 6: Vitest module-isolation integrity (every tests/**/*.test.ts calling vi.mock(, vi.doMock(, or vi.resetModules( is in ISOLATED_TESTS)", () => {
    const vitestConfigCode = readFileSync(path.join(ROOT, "vitest.config.ts"), "utf8");
    const isolatedList = extractIsolatedTests(vitestConfigCode);
    expect(isolatedList.length).toBeGreaterThan(0);

    const isolatedSet = new Set<string>();
    const configIssues: string[] = [];
    for (const entry of isolatedList) {
      if (isolatedSet.has(entry)) {
        configIssues.push(`duplicate entry in ISOLATED_TESTS: ${entry}`);
      }
      isolatedSet.add(entry);
      if (!existsSync(path.join(ROOT, entry))) {
        configIssues.push(`ISOLATED_TESTS entry does not exist on disk: ${entry}`);
      }
    }
    expect(
      configIssues,
      configIssues.length > 0
        ? `vitest.config.ts ISOLATED_TESTS issues:\n  ${configIssues.join("\n  ")}`
        : undefined,
    ).toEqual([]);

    const testFiles = walkTsFiles(path.join(ROOT, "tests"))
      .filter((rel) => rel.endsWith(".test.ts"))
      .sort();
    expect(testFiles.length).toBeGreaterThan(0);

    const missingIsolation: string[] = [];
    for (const rel of testFiles) {
      const code = readFileSync(path.join(ROOT, rel), "utf8");
      if (!/(?:mock|doMock|resetModules)/.test(code)) continue;
      const parsed = parseSync(rel, code);
      const calls = collectVitestIsolationCalls(parsed.program);
      if (calls.length > 0 && !isolatedSet.has(rel)) {
        missingIsolation.push(`${rel} calls ${calls.join(", ")} but is missing from ISOLATED_TESTS`);
      }
    }

    expect(
      missingIsolation,
      missingIsolation.length > 0
        ? `Unisolated Vitest module-mocking test suites:\n  ${missingIsolation.join("\n  ")}`
        : undefined,
    ).toEqual([]);
  });

  it("detectors catch synthetic cycles, type-only imports, DOM globals, and transitive widget leaks", () => {
    const syntheticFiles = ["a.ts", "b.ts", "c.ts", "d.ts", "self.ts"];
    const syntheticEdges = new Map<string, readonly string[]>([
      ["a.ts", ["b.ts", "d.ts"]],
      ["b.ts", ["c.ts", "d.ts"]],
      ["c.ts", ["a.ts"]],
      ["d.ts", []],
      ["self.ts", ["self.ts"]],
    ]);
    expect(findRuntimeCycles(syntheticFiles, syntheticEdges)).toEqual([
      "a.ts -> b.ts -> c.ts -> a.ts",
      "self.ts -> self.ts",
    ]);

    expect(
      scanRuntimeSpecifiers(
        "synthetic.ts",
        [
          `import type { Foo } from "./type-only.js";`,
          `import { type Bar } from "./inline-type-only.js";`,
          `import { type Baz, live } from "./mixed.js";`,
          `import "./side-effect.js";`,
          `export type { Foo as Foo2 } from "./reexport-type.js";`,
          `export * from "./reexport-all.js";`,
          `const lazy = import("./dynamic.js");`,
        ].join("\n"),
      ).sort(),
    ).toEqual(["./dynamic.js", "./mixed.js", "./reexport-all.js", "./side-effect.js"]);

    const domAst = parseSync(
      "dom-check.ts",
      [
        `// window document HTMLElement in comments are ignored`,
        `const label = "window document HTMLElement";`,
        `const cfg = { window: 1 };`,
        `export type El = HTMLElement;`,
        `export const w = globalThis.window;`,
        `export const d = typeof document;`,
      ].join("\n"),
    );
    expect(collectDomGlobalReferences(domAst.program)).toEqual([
      "HTMLElement",
      "document",
      "window",
    ]);

    expect(
      findShortestImportChain(
        ["src/mcp-app.ts"],
        new Map([
          ["src/mcp-app.ts", ["src/sheet/helper.ts"]],
          ["src/sheet/helper.ts", ["src/shared/tool-defs.ts"]],
        ]),
        (rel) => rel === "src/shared/tool-defs.ts",
      ),
    ).toEqual(["src/mcp-app.ts", "src/sheet/helper.ts", "src/shared/tool-defs.ts"]);

    const mockAst = parseSync(
      "mock-check.test.ts",
      [
        `// vi.mock("comment") and "vi.resetModules()" strings are ignored`,
        `const text = "vi.doMock('x')";`,
        `vi.mock("./mod.js", () => ({}));`,
        `vi.doMock("./other.js");`,
        `vi?.resetModules();`,
      ].join("\n"),
    );
    expect(collectVitestIsolationCalls(mockAst.program)).toEqual([
      "vi.doMock(",
      "vi.mock(",
      "vi.resetModules(",
    ]);
    expect(
      extractIsolatedTests(`const ISOLATED_TESTS = ["tests/a.test.ts", "tests/b.test.ts"] as const;`),
    ).toEqual(["tests/a.test.ts", "tests/b.test.ts"]);
  });
});
