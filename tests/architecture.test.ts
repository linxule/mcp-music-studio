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

/** Walk an ESTree/TS-ESTree AST for `TSImportType` (`import("./foo.js").Bar`) module specifiers. */
function collectTsImportTypes(astRoot: unknown): string[] {
  const specs = new Set<string>();

  function visit(node: unknown): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (rec.type === "TSImportType") {
      // OXC uses `source: Literal`; TS-ESTree uses `argument`/`parameter` (`Literal` or `TSLiteralType`).
      const arg = (rec.source ?? rec.argument ?? rec.parameter) as
        | Record<string, unknown>
        | undefined;
      const lit =
        arg?.type === "Literal"
          ? arg
          : arg?.type === "TSLiteralType"
            ? (arg.literal as Record<string, unknown> | undefined)
            : undefined;
      if (lit?.type === "Literal" && typeof lit.value === "string") {
        specs.add(lit.value);
      }
    }
    for (const [key, value] of Object.entries(rec)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      visit(value);
    }
  }

  visit(astRoot);
  return [...specs];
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

/**
 * Scan ALL import/export specifiers (runtime, `import type`, inline `type`, `export type`,
 * dynamic `import("...")`, and TypeScript `import("...")` type expressions).
 */
function scanAllSpecifiers(relFile: string, code: string): string[] {
  const parsed = parseSync(relFile, code);
  const specs = new Set<string>();
  for (const imp of parsed.module.staticImports) {
    specs.add(imp.moduleRequest.value);
  }
  for (const exp of parsed.module.staticExports) {
    for (const entry of exp.entries) {
      if (entry.moduleRequest) {
        specs.add(entry.moduleRequest.value);
      }
    }
  }
  for (const dyn of parsed.module.dynamicImports) {
    const lit = literalSpecifier(code.slice(dyn.moduleRequest.start, dyn.moduleRequest.end));
    if (lit !== null) specs.add(lit);
  }
  for (const tsImp of collectTsImportTypes(parsed.program)) {
    specs.add(tsImp);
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
  readonly allSpecifiers: ReadonlyMap<string, readonly string[]>;
  readonly allEdges: ReadonlyMap<string, readonly string[]>;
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
  const allSpecifiers = new Map<string, readonly string[]>();
  const allEdges = new Map<string, readonly string[]>();

  for (const rel of files) {
    const code = readFileSync(path.join(ROOT, rel), "utf8");
    sources.set(rel, code);

    const rSpecs = scanRuntimeSpecifiers(rel, code);
    runtimeSpecifiers.set(rel, rSpecs);
    const rResolved: string[] = [];
    for (const spec of rSpecs) {
      const target = resolveRelativeTs(rel, spec, knownFiles);
      if (target && !rResolved.includes(target)) rResolved.push(target);
    }
    runtimeEdges.set(rel, rResolved);

    const aSpecs = scanAllSpecifiers(rel, code);
    allSpecifiers.set(rel, aSpecs);
    const aResolved: string[] = [];
    for (const spec of aSpecs) {
      const target = resolveRelativeTs(rel, spec, knownFiles);
      if (target && !aResolved.includes(target)) aResolved.push(target);
    }
    allEdges.set(rel, aResolved);
  }

  return {
    files,
    knownFiles,
    sources,
    runtimeSpecifiers,
    runtimeEdges,
    allSpecifiers,
    allEdges,
  };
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
function findCycles(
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

/** Find shortest transitive import chain from `roots` to any target matching `isTarget`. */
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

interface RuntimeEdgeRewrite {
  readonly from: string;
  readonly matchSpecifier: (specifier: string) => boolean;
  readonly with: string;
}

/**
 * Build a file-level runtime import graph applying Vite `resolveId` rewrites
 * (matching raw importer + specifier rules in `vite.config.ts`'s `apart` plugin)
 * so equivalent-path regressions that Vite would NOT rewrite cannot slip past.
 */
function applyRuntimeEdgeRewrites(
  runtimeSpecifiers: ReadonlyMap<string, readonly string[]>,
  knownFiles: ReadonlySet<string>,
  rewrites: readonly RuntimeEdgeRewrite[],
): Map<string, readonly string[]> {
  const byFrom = new Map<string, RuntimeEdgeRewrite[]>();
  for (const rw of rewrites) {
    const list = byFrom.get(rw.from) ?? [];
    list.push(rw);
    byFrom.set(rw.from, list);
  }

  const rewritten = new Map<string, readonly string[]>();
  for (const [from, specs] of runtimeSpecifiers) {
    const rules = byFrom.get(from);
    const nextTargets: string[] = [];
    for (const spec of specs) {
      const matched = rules?.find((rule) => rule.matchSpecifier(spec));
      const resolved = matched ? matched.with : resolveRelativeTs(from, spec, knownFiles);
      if (resolved && !nextTargets.includes(resolved)) nextTargets.push(resolved);
    }
    rewritten.set(from, nextTargets);
  }
  return rewritten;
}

/**
 * Walk every module transitively reachable from `roots` and return formatted
 * shortest chains `<root> -> ... -> <file> -> "<spec>"` for any forbidden
 * runtime specifier.
 */
function findForbiddenRuntimeSpecifiers(
  roots: readonly string[],
  edges: ReadonlyMap<string, readonly string[]>,
  runtimeSpecifiers: ReadonlyMap<string, readonly string[]>,
  isForbiddenSpecifier: (specifier: string) => boolean,
): string[] {
  const parent = new Map<string, string | null>();
  const queue: string[] = [];
  for (const root of roots) {
    if (!parent.has(root)) {
      parent.set(root, null);
      queue.push(root);
    }
  }

  const violations: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const forbidden = (runtimeSpecifiers.get(cur) ?? []).filter(isForbiddenSpecifier);
    if (forbidden.length > 0) {
      const chain: string[] = [];
      let step: string | null = cur;
      while (step !== null) {
        chain.push(step);
        step = parent.get(step) ?? null;
      }
      chain.reverse();
      for (const spec of forbidden) {
        violations.push(`${chain.join(" -> ")} -> "${spec}"`);
      }
    }
    for (const next of edges.get(cur) ?? []) {
      if (!parent.has(next)) {
        parent.set(next, cur);
        queue.push(next);
      }
    }
  }
  return violations;
}

let cachedCodebase: ScannedCodebase | null = null;
function getCodebase(): ScannedCodebase {
  return (cachedCodebase ??= scanCodebase());
}

describe("architecture & layer DAG invariants", () => {
  it("Invariant 1: zero file-level runtime OR type-only circular dependencies (SCCs) across src/, worker/src/, server.ts, and main.ts", () => {
    const codebase = getCodebase();
    const runtimeCycles = findCycles(codebase.files, codebase.runtimeEdges);
    expect(
      runtimeCycles,
      runtimeCycles.length > 0
        ? `Runtime circular dependencies detected:\n  ${runtimeCycles.join("\n  ")}`
        : undefined,
    ).toEqual([]);

    const allImportCycles = findCycles(codebase.files, codebase.allEdges);
    expect(
      allImportCycles,
      allImportCycles.length > 0
        ? `All-imports (runtime + import type / export type) circular dependencies detected:\n  ${allImportCycles.join("\n  ")}`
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
      const allSpecifiers = [...(codebase.allSpecifiers.get(rel) ?? [])];
      for (const dyn of parsed.module.dynamicImports) {
        const rawSlice = code.slice(dyn.moduleRequest.start, dyn.moduleRequest.end);
        if (literalSpecifier(rawSlice) === null) {
          allSpecifiers.push(`<dynamic:${rawSlice.trim()}>`);
        }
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

  it("Invariant 3: zero upward runtime or type-only edges from src/shared/** outside src/shared/ and src/core/", () => {
    const codebase = getCodebase();
    const sharedFiles = codebase.files.filter((rel) => rel.startsWith("src/shared/"));
    expect(sharedFiles.length).toBeGreaterThan(0);

    const sharedRoot = path.join(ROOT, "src/shared") + path.sep;
    const coreRoot = path.join(ROOT, "src/core") + path.sep;
    const upwardEdges: string[] = [];

    for (const rel of sharedFiles) {
      for (const target of codebase.allEdges.get(rel) ?? []) {
        if (!target.startsWith("src/shared/") && !target.startsWith("src/core/")) {
          upwardEdges.push(`${rel} -> ${target}`);
        }
      }
      for (const spec of codebase.allSpecifiers.get(rel) ?? []) {
        if (!spec.startsWith(".")) continue;
        const clean = spec.split(/[?#]/, 1)[0]!;
        const resolvedAbs = path.resolve(ROOT, path.dirname(rel), clean);
        if (!resolvedAbs.startsWith(sharedRoot) && !resolvedAbs.startsWith(coreRoot)) {
          const resolvedRel =
            resolveRelativeTs(rel, spec, codebase.knownFiles) ??
            toPosix(path.relative(ROOT, resolvedAbs));
          const edge = `${rel} -> ${resolvedRel}`;
          if (!upwardEdges.includes(edge)) upwardEdges.push(edge);
        }
      }
    }

    expect(upwardEdges.length).toBe(0);
    expect(
      upwardEdges,
      upwardEdges.length > 0
        ? `src/shared/** upward imports detected:\n  ${upwardEdges.join("\n  ")}`
        : undefined,
    ).toEqual([]);
  });

  it("Invariant 4: production isolation of relocated test/dev modules (strudel-validate-core, studio-schemas, studio-file)", () => {
    const codebase = getCodebase();
    expect(existsSync(path.join(ROOT, "src/strudel/sounds/twelve.ts"))).toBe(true);

    const forbiddenSrcPaths = [
      "src/shared/strudel-validate-core.ts",
      "src/studio-schemas.ts",
      "src/studio-file.ts",
    ];
    for (const forbidden of forbiddenSrcPaths) {
      expect(existsSync(path.join(ROOT, forbidden)), `${forbidden} must not exist under src/`).toBe(
        false,
      );
    }

    const forbiddenInSrcPattern =
      /(?:^|\/)(?:strudel-validate-core|studio-schemas|studio-file)\.tsx?$/;
    expect(codebase.files.filter((rel) => rel.startsWith("src/") && forbiddenInSrcPattern.test(rel))).toEqual(
      [],
    );

    const forbiddenSpecPattern =
      /(?:^|\/)(?:strudel-validate-core|studio-schemas|studio-file)(?:\.(?:[cm]?[jt]sx?))?$/;
    const devRoot = path.join(ROOT, "dev") + path.sep;
    const testsRoot = path.join(ROOT, "tests") + path.sep;
    const violations: string[] = [];

    for (const rel of codebase.files) {
      for (const spec of codebase.allSpecifiers.get(rel) ?? []) {
        const clean = spec.split(/[?#]/, 1)[0]!;
        if (forbiddenSpecPattern.test(clean)) {
          violations.push(`${rel} -> ${spec}`);
          continue;
        }
        if (clean.startsWith(".")) {
          const resolvedAbs = path.resolve(ROOT, path.dirname(rel), clean);
          if (resolvedAbs.startsWith(devRoot) || resolvedAbs.startsWith(testsRoot)) {
            violations.push(`${rel} -> ${spec}`);
          }
        }
      }
    }

    expect(
      violations,
      violations.length > 0
        ? `Non-production test/dev module imported in production module:\n  ${violations.join("\n  ")}`
        : undefined,
    ).toEqual([]);
  });

  it("Invariant 5: widget bundle boundary (neither sheet nor strudel widget transitively imports src/mcp/tool-defs.ts)", () => {
    const codebase = getCodebase();
    expect(codebase.knownFiles.has("src/mcp/tool-defs.ts")).toBe(true);
    const isToolDefs = (rel: string) =>
      rel === "src/mcp/tool-defs.ts" || rel.endsWith("/tool-defs.ts");

    const sheetRoots = codebase.files.filter(
      (rel) => rel === "src/mcp-app.ts" || rel.startsWith("src/sheet/"),
    );
    // vite.config.ts's `apart` resolveId rewrite pulls src/strudel/fetched.ts into the strudel widget.
    const strudelRoots = codebase.files.filter(
      (rel) =>
        rel === "src/strudel-app.ts" ||
        rel.startsWith("src/strudel-app/") ||
        rel === "src/strudel/fetched.ts",
    );
    expect(sheetRoots).toContain("src/mcp-app.ts");
    expect(strudelRoots).toContain("src/strudel-app.ts");
    expect(strudelRoots).toContain("src/strudel/fetched.ts");

    for (const [label, edges] of [
      ["runtime", codebase.runtimeEdges],
      ["all-imports", codebase.allEdges],
    ] as const) {
      const sheetLeak = findShortestImportChain(sheetRoots, edges, isToolDefs);
      expect(
        sheetLeak,
        sheetLeak
          ? `Sheet widget transitively imports tool-defs (${label}):\n  ${sheetLeak.join(" -> ")}`
          : undefined,
      ).toBeNull();

      const strudelLeak = findShortestImportChain(strudelRoots, edges, isToolDefs);
      expect(
        strudelLeak,
        strudelLeak
          ? `Strudel widget transitively imports tool-defs (${label}):\n  ${strudelLeak.join(" -> ")}`
          : undefined,
      ).toBeNull();
    }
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

  it("Invariant 7: zero upward runtime or type-only edges from Layer 2 engines into src/mcp/ or Layer 4 shells, and from src/mcp/ into Layer 4 shells", () => {
    const codebase = getCodebase();
    const ENGINE_DIRS = new Set([
      "score",
      "sound",
      "page",
      "strudel",
      "stage",
      "hearing",
      "ears",
      "lanes",
      "sealed",
    ]);
    const isLayer2 = (rel: string): boolean => {
      const match = /^src\/([^/]+)\//.exec(rel);
      return Boolean(match && ENGINE_DIRS.has(match[1]!));
    };
    const isLayer3 = (rel: string): boolean => rel.startsWith("src/mcp/");
    const isLayer4Shell = (rel: string): boolean =>
      rel === "server.ts" ||
      rel === "main.ts" ||
      rel.startsWith("worker/src/") ||
      rel === "src/mcp-app.ts" ||
      rel === "src/strudel-app.ts" ||
      rel === "src/share-host.ts" ||
      rel.startsWith("src/sheet/") ||
      rel.startsWith("src/strudel-app/") ||
      rel.startsWith("src/home/");

    const violations: string[] = [];
    for (const rel of codebase.files) {
      if (isLayer2(rel)) {
        for (const target of codebase.allEdges.get(rel) ?? []) {
          if (isLayer3(target) || isLayer4Shell(target)) {
            violations.push(`Layer 2 -> higher: ${rel} -> ${target}`);
          }
        }
      } else if (isLayer3(rel)) {
        for (const target of codebase.allEdges.get(rel) ?? []) {
          if (isLayer4Shell(target)) {
            violations.push(`Layer 3 -> Layer 4: ${rel} -> ${target}`);
          }
        }
      }
    }

    expect(
      violations,
      violations.length > 0 ? `Layer 2/3 upward imports detected:\n  ${violations.join("\n  ")}` : undefined,
    ).toEqual([]);
  });

  it("Invariant 8: Vite `apart` widget runtime graph excludes Stage figure modules and zod / @modelcontextprotocol/* packages", () => {
    const codebase = getCodebase();

    // Ensure the rewrite anchor modules and edges really exist so a renamed module cannot silently skip the rewrite.
    expect(codebase.knownFiles.has("src/mcp-app.ts")).toBe(true);
    expect(codebase.knownFiles.has("src/strudel-app.ts")).toBe(true);
    expect(codebase.knownFiles.has("src/stage/figures-fetched.ts")).toBe(true);
    expect(codebase.knownFiles.has("src/strudel/fetched.ts")).toBe(true);
    expect(codebase.runtimeEdges.get("src/stage/instruments.ts")).toContain("src/stage/figures-direct.ts");
    expect(codebase.runtimeEdges.get("src/strudel/engine.ts")).toContain("src/strudel/player.ts");

    const figuresRewrite: RuntimeEdgeRewrite = {
      from: "src/stage/instruments.ts",
      matchSpecifier: (spec) => /^\.\/figures-direct(?:\.[jt]s)?$/.test(spec),
      with: "src/stage/figures-fetched.ts",
    };
    const strudelRewrite: RuntimeEdgeRewrite = {
      from: "src/strudel/engine.ts",
      matchSpecifier: (spec) => spec === "./player.js",
      with: "src/strudel/fetched.ts",
    };

    const mcpWidgetEdges = applyRuntimeEdgeRewrites(codebase.runtimeSpecifiers, codebase.knownFiles, [
      figuresRewrite,
    ]);
    const strudelWidgetEdges = applyRuntimeEdgeRewrites(
      codebase.runtimeSpecifiers,
      codebase.knownFiles,
      [figuresRewrite, strudelRewrite],
    );

    // Sanity check: both widgets really traverse into their rewritten fetched loaders.
    expect(
      findShortestImportChain(["src/mcp-app.ts"], mcpWidgetEdges, (rel) => rel === "src/stage/figures-fetched.ts"),
    ).not.toBeNull();
    expect(
      findShortestImportChain(["src/strudel-app.ts"], strudelWidgetEdges, (rel) => rel === "src/stage/figures-fetched.ts"),
    ).not.toBeNull();
    expect(
      findShortestImportChain(["src/strudel-app.ts"], strudelWidgetEdges, (rel) => rel === "src/strudel/fetched.ts"),
    ).not.toBeNull();

    const isForbiddenStageFigure = (rel: string): boolean =>
      rel.startsWith("src/stage/figures/") ||
      rel === "src/stage/figures.ts" ||
      rel === "src/stage/figures-direct.ts" ||
      rel === "src/stage/figures-whole.ts";

    const isForbiddenWidgetPackage = (spec: string): boolean =>
      spec === "zod" ||
      spec.startsWith("zod/") ||
      spec.startsWith("@modelcontextprotocol/");

    for (const [label, root, edges] of [
      ["sheet widget (src/mcp-app.ts)", "src/mcp-app.ts", mcpWidgetEdges],
      ["strudel widget (src/strudel-app.ts)", "src/strudel-app.ts", strudelWidgetEdges],
    ] as const) {
      const figureLeak = findShortestImportChain([root], edges, isForbiddenStageFigure);
      expect(
        figureLeak,
        figureLeak
          ? `${label} transitively imports forbidden Stage figures module:\n  ${figureLeak.join(" -> ")}`
          : undefined,
      ).toBeNull();

      const pkgLeaks = findForbiddenRuntimeSpecifiers(
        [root],
        edges,
        codebase.runtimeSpecifiers,
        isForbiddenWidgetPackage,
      );
      expect(
        pkgLeaks,
        pkgLeaks.length > 0
          ? `${label} transitively imports forbidden runtime package(s):\n  ${pkgLeaks.join("\n  ")}`
          : undefined,
      ).toEqual([]);
    }
  });

  it("detectors catch synthetic cycles, type-only imports, DOM globals, transitive widget leaks, and Invariant 8 rewrites/packages", () => {
    const syntheticFiles = ["a.ts", "b.ts", "c.ts", "d.ts", "self.ts"];
    const syntheticEdges = new Map<string, readonly string[]>([
      ["a.ts", ["b.ts", "d.ts"]],
      ["b.ts", ["c.ts", "d.ts"]],
      ["c.ts", ["a.ts"]],
      ["d.ts", []],
      ["self.ts", ["self.ts"]],
    ]);
    expect(findCycles(syntheticFiles, syntheticEdges)).toEqual([
      "a.ts -> b.ts -> c.ts -> a.ts",
      "self.ts -> self.ts",
    ]);

    const sampleImports = [
      `import type { Foo } from "./type-only.js";`,
      `import { type Bar } from "./inline-type-only.js";`,
      `import { type Baz, live } from "./mixed.js";`,
      `import "./side-effect.js";`,
      `export type { Foo as Foo2 } from "./reexport-type.js";`,
      `export * from "./reexport-all.js";`,
      `const lazy = import("./dynamic.js");`,
      `type LazyMod = typeof import("./ts-import-type.js");`,
    ].join("\n");

    expect(scanRuntimeSpecifiers("synthetic.ts", sampleImports).sort()).toEqual([
      "./dynamic.js",
      "./mixed.js",
      "./reexport-all.js",
      "./side-effect.js",
    ]);

    expect(scanAllSpecifiers("synthetic.ts", sampleImports).sort()).toEqual([
      "./dynamic.js",
      "./inline-type-only.js",
      "./mixed.js",
      "./reexport-all.js",
      "./reexport-type.js",
      "./side-effect.js",
      "./ts-import-type.js",
      "./type-only.js",
    ]);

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
          ["src/sheet/helper.ts", ["src/mcp/tool-defs.ts"]],
        ]),
        (rel) => rel === "src/mcp/tool-defs.ts",
      ),
    ).toEqual(["src/mcp-app.ts", "src/sheet/helper.ts", "src/mcp/tool-defs.ts"]);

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

    // Invariant 8 synthetic detector checks:
    // 1. Exact specifier rewrites redirect matching Vite `apart` spellings while exposing rogue/equivalent-path spellings.
    const synthKnown = new Set([
      "src/mcp-app.ts",
      "src/strudel-app.ts",
      "src/stage/instruments.ts",
      "src/stage/figures-direct.ts",
      "src/stage/figures-whole.ts",
      "src/stage/figures-fetched.ts",
      "src/stage/figures.ts",
      "src/stage/figures/piano.ts",
      "src/sheet/helper.ts",
      "src/strudel/engine.ts",
      "src/strudel/player.ts",
      "src/strudel/fetched.ts",
    ]);
    const synthSpecs = new Map<string, readonly string[]>([
      ["src/mcp-app.ts", ["./stage/instruments.js", "./sheet/helper.js"]],
      ["src/stage/instruments.ts", ["./figures-direct"]],
      ["src/stage/figures-direct.ts", ["./figures-whole"]],
      ["src/stage/figures-whole.ts", ["./figures/piano"]],
      ["src/stage/figures-fetched.ts", []],
      ["src/sheet/helper.ts", ["../stage/figures.js"]],
      ["src/stage/figures.ts", ["./figures/piano.js"]],
      ["src/stage/figures/piano.ts", []],
    ]);
    const synthRewritten = applyRuntimeEdgeRewrites(synthSpecs, synthKnown, [
      {
        from: "src/stage/instruments.ts",
        matchSpecifier: (spec) => /^\.\/figures-direct(?:\.[jt]s)?$/.test(spec),
        with: "src/stage/figures-fetched.ts",
      },
    ]);
    expect(synthRewritten.get("src/stage/instruments.ts")).toEqual(["src/stage/figures-fetched.ts"]);
    expect(
      findShortestImportChain(
        ["src/mcp-app.ts"],
        synthRewritten,
        (rel) =>
          rel.startsWith("src/stage/figures/") ||
          rel === "src/stage/figures.ts" ||
          rel === "src/stage/figures-direct.ts" ||
          rel === "src/stage/figures-whole.ts",
      ),
    ).toEqual(["src/mcp-app.ts", "src/sheet/helper.ts", "src/stage/figures.ts"]);

    // Equivalent-path spellings that Vite `apart` does NOT rewrite (`../stage/figures-direct`, `./player`) stay unrewritten and get caught.
    const synthEquivSpecs = new Map<string, readonly string[]>([
      ["src/mcp-app.ts", ["./stage/instruments.js"]],
      ["src/stage/instruments.ts", ["../stage/figures-direct"]],
      ["src/stage/figures-direct.ts", ["./figures-whole"]],
      ["src/strudel-app.ts", ["./strudel/engine.js"]],
      ["src/strudel/engine.ts", ["./player"]],
      ["src/strudel/player.ts", []],
    ]);
    const synthEquivRewritten = applyRuntimeEdgeRewrites(synthEquivSpecs, synthKnown, [
      {
        from: "src/stage/instruments.ts",
        matchSpecifier: (spec) => /^\.\/figures-direct(?:\.[jt]s)?$/.test(spec),
        with: "src/stage/figures-fetched.ts",
      },
      {
        from: "src/strudel/engine.ts",
        matchSpecifier: (spec) => spec === "./player.js",
        with: "src/strudel/fetched.ts",
      },
    ]);
    expect(synthEquivRewritten.get("src/stage/instruments.ts")).toEqual(["src/stage/figures-direct.ts"]);
    expect(synthEquivRewritten.get("src/strudel/engine.ts")).toEqual(["src/strudel/player.ts"]);

    // Also catches a non-rewritten direct import of figures-direct.ts or figures-whole.ts.
    expect(
      findShortestImportChain(
        ["src/strudel-app.ts"],
        new Map([
          ["src/strudel-app.ts", ["src/lanes/rogue.ts"]],
          ["src/lanes/rogue.ts", ["src/stage/figures-direct.ts"]],
          ["src/stage/figures-direct.ts", ["src/stage/figures-whole.ts"]],
        ]),
        (rel) => rel === "src/stage/figures-direct.ts" || rel === "src/stage/figures-whole.ts",
      ),
    ).toEqual(["src/strudel-app.ts", "src/lanes/rogue.ts", "src/stage/figures-direct.ts"]);

    // 2. Transitive external runtime specifier detector catches zod, zod/*, and @modelcontextprotocol/* while ignoring allowed/unreachable packages.
    const synthPkgEdges = new Map<string, readonly string[]>([
      ["src/strudel-app.ts", ["src/shared/js.ts", "src/studio-session.ts"]],
      ["src/shared/js.ts", []],
      ["src/studio-session.ts", ["src/studio-leak.ts"]],
      ["src/studio-leak.ts", []],
      ["src/server-only.ts", []],
    ]);
    const synthPkgSpecs = new Map<string, readonly string[]>([
      ["src/strudel-app.ts", ["./shared/js.js", "./studio-session.js"]],
      ["src/shared/js.ts", ["acorn"]],
      ["src/studio-session.ts", ["zod", "zod/v4"]],
      ["src/studio-leak.ts", ["@modelcontextprotocol/ext-apps", "@modelcontextprotocol/client"]],
      ["src/server-only.ts", ["zod", "@modelcontextprotocol/server"]],
    ]);
    expect(
      findForbiddenRuntimeSpecifiers(
        ["src/strudel-app.ts"],
        synthPkgEdges,
        synthPkgSpecs,
        (spec) => spec === "zod" || spec.startsWith("zod/") || spec.startsWith("@modelcontextprotocol/"),
      ),
    ).toEqual([
      'src/strudel-app.ts -> src/studio-session.ts -> "zod"',
      'src/strudel-app.ts -> src/studio-session.ts -> "zod/v4"',
      'src/strudel-app.ts -> src/studio-session.ts -> src/studio-leak.ts -> "@modelcontextprotocol/ext-apps"',
      'src/strudel-app.ts -> src/studio-session.ts -> src/studio-leak.ts -> "@modelcontextprotocol/client"',
    ]);
  });
});
