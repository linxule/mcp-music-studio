import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { limits } from "../scripts/lib/sealed-limits.mjs";
import { shutdownStrudelValidation, validateStrudelCode } from "../src/sealed/strudel-validate";

afterAll(shutdownStrudelValidation);

describe("the sealed reader", () => {
  const more = new URL("../scripts/lib/sealed-law.mjs", import.meta.url), whole = existsSync(more);
  it(`ends in time, stays within its memory, and keeps nothing for the next pattern${whole ? "; and nothing gets out" : " (scripts/lib/sealed-law.mjs is not here: only the limits are checked)"}`, async () => {
    const { hostile } = whole ? await import(/* @vite-ignore */ more.href) : { hostile: null }, costs: string[] = [];
    await limits(validateStrudelCode, (truth: unknown, says: string) => expect(truth, says).toBeTruthy(), (name: string) => costs.push(name), hostile);
    expect(costs.length).toBeGreaterThan(whole ? 90 : 70);
  }, 300_000);

  it("is the only thing on a server that runs patterns", () => {
    // Strudel and the evaluator are in the script that is loaded into QuickJS, and in no program of ours.
    const dist = new URL("../dist/", import.meta.url), read = (name: string) => readFileSync(new URL(name, dist), "utf8");
    for (const name of ["strudel-validate-child.js", "server.js", "index.js"]) {
      if (!existsSync(new URL(name, dist))) throw new Error(`dist/${name} is missing: bun run build`);
      expect(read(name), name).not.toMatch(/src\/(?:shared|sealed)\/strudel-eval\.ts|strudel-validate-core\.ts|src\/sealed\/inside\.ts|node_modules\/@strudel\/(?:core|mini|transpiler)\/|from "(?:node:)?vm"/);
    }
    expect(read("sealed.txt")).toContain("strudelScope");
    // Nothing in the process that reads makes code from text.
    expect(read("strudel-validate-child.js")).not.toMatch(/\bnew Function\b|[^.\w]eval\(/);
  });
});
