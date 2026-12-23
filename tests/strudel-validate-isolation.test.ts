import { describe, expect, it } from "vitest";
import { shutdownStrudelValidation, validateStrudelCode } from "../src/shared/strudel-validate";

/**
 * Validation runs code an LLM wrote. Until v0.5 that only ever happened in the
 * widget's CSP-pinned browser iframe; v0.5 moved it into the MCP server, and an
 * adversarial review found two P1s in the first cut:
 *
 *   F1  `Function(modelCode)()` in the real global scope — the pattern below
 *       ("SERVER-PROCESS-VISIBLE") threw from inside the server process, and
 *       `await import("node:fs")` resolved.
 *   F2  `while(true){}` is a SYNCHRONOUS busy loop, so `Promise.race` never got
 *       a turn: validateStrudelCode never resolved and a stdio server was dead
 *       until restarted.
 *
 * Both are answered by running the evaluation somewhere else — a forked child
 * with `env: {}`, a 512 MB heap cap and no stdout, evaluating inside a node:vm
 * context, which the host SIGKILLs and respawns. This file is the proof, and it
 * is written to fail loudly if any layer is quietly removed.
 *
 * Each probe pattern reports through its OWN thrown message rather than through
 * an assertion on the outside: if `process` were visible again, the pattern
 * would throw "SERVER-PROCESS-VISIBLE" and the test would say so by name.
 */

/** Comfortable for a warm child (measured ~2-5 ms); generous for cold CI. */
const LATENCY_BUDGET_MS = 3000;

describe("F1: the pattern cannot see the server process", () => {
  it("has no process, require, fetch, or globalThis.process", async () => {
    const v = await validateStrudelCode(
      `if (typeof process !== 'undefined' && process.env && typeof fetch === 'function') { throw new Error('SERVER-PROCESS-VISIBLE') }
       if (typeof process !== 'undefined') { throw new Error('PROCESS-VISIBLE') }
       if (typeof require !== 'undefined') { throw new Error('REQUIRE-VISIBLE') }
       if (typeof fetch !== 'undefined') { throw new Error('FETCH-VISIBLE') }
       if (typeof globalThis !== 'undefined' && typeof globalThis.process !== 'undefined') { throw new Error('GLOBALTHIS-PROCESS-VISIBLE') }
       note('c4')`,
    );
    // A leak shows up as the pattern's own name for it.
    expect(v.error?.message).toBeUndefined();
    expect(v.ok).toBe(true);
  });

  it("cannot dynamically import a node builtin", async () => {
    const v = await validateStrudelCode(
      `const fs = await import('node:fs'); if (typeof fs.readFileSync === 'function') { throw new Error('FS-IMPORT-WORKS') }; note('c4')`,
    );
    expect(v.ok).toBe(false);
    expect(v.error?.message).not.toMatch(/FS-IMPORT-WORKS/);
    // Node and Bun both refuse an import() with no importModuleDynamically.
    expect(v.error?.message).toMatch(/dynamic import callback was not specified/i);
  });

  it("finds none of the server's environment, even through the way out of the vm", async () => {
    process.env.MUSIC_STUDIO_TEST_SECRET = "a key";
    const v = await validateStrudelCode(
      `const env = s('bd').constructor.constructor('return process.env')(); if (true) { throw new Error('found ' + env.MUSIC_STUDIO_TEST_SECRET) }; note('c4')`,
    );
    delete process.env.MUSIC_STUDIO_TEST_SECRET;
    expect(v.error?.message).toBe("found undefined");
  });
});

describe("F2: a synchronous busy loop cannot wedge the server", () => {
  it("times out, keeps the event loop running, and the next pattern still works", async () => {
    // The event-loop probe: a timer scheduled before the call must fire on
    // time. If validation ran in this process, `while(true){}` would starve it
    // and the drift would be the length of the whole call.
    let firedAt = 0;
    const scheduledAt = Date.now();
    const timer = setTimeout(() => {
      firedAt = Date.now();
    }, 120);

    const started = Date.now();
    const v = await validateStrudelCode("while(true){}; note('c4')", { timeoutMs: 450 });
    const elapsed = Date.now() - started;
    clearTimeout(timer);

    expect(v.ok).toBe(false);
    expect(v.error?.message).toMatch(/timed out/);
    expect(elapsed).toBeLessThan(450 + 1000);
    // Fired at all, and roughly on time — 120 ms nominal, 250 ms of slack.
    expect(firedAt).toBeGreaterThan(0);
    expect(firedAt - scheduledAt).toBeLessThan(120 + 250);

    // The child was SIGKILLed; the next request must fork a fresh one.
    const after = await validateStrudelCode('s("bd sd")');
    expect(after.ok).toBe(true);
    expect(after.sounds).toEqual(["bd", "sd"]);
  }, 30_000);

  it("survives a loop hidden behind an await, which the vm timeout cannot catch", async () => {
    // The vm's `timeout` only interrupts synchronous execution, so this one is
    // stopped by the host's SIGKILL alone. Named because it is exactly the case
    // a vm-only fix would miss.
    const v = await validateStrudelCode("await Promise.resolve(); while(true){}; note('c4')", {
      timeoutMs: 450,
    });
    expect(v.ok).toBe(false);
    expect(v.error?.message).toMatch(/timed out/);

    const after = await validateStrudelCode('note("c e g")');
    expect(after.ok).toBe(true);
  }, 30_000);
});

describe("an out-of-memory pattern kills the child, not the server", () => {
  it("is contained, and the next pattern still validates", async () => {
    const started = Date.now();
    const v = await validateStrudelCode("Array(1e9).fill(0); note('c4')", { timeoutMs: 1800 });
    const elapsed = Date.now() - started;

    // Which of the three ceilings catches this depends on the child runtime,
    // and the point of the test is that it does not matter:
    //   - a Node child hits --max-old-space-size=512 and aborts   -> "crashed"
    //   - a Bun child survives the allocation and hits the vm's
    //     synchronous ceiling                                     -> "evaluation timed out"
    //   - anything slower than both is SIGKILLed by the host      -> "validation timed out"
    // All three are containment. None of them is `ok`, none of them throws,
    // and all of them come back inside the budget.
    expect(v.ok).toBe(false);
    expect(v.error?.message).toMatch(/crashed|timed out/);
    expect(elapsed).toBeLessThan(1800 + 2000);

    const after = await validateStrudelCode('s("hh*4")');
    expect(after.ok).toBe(true);
    expect(after.sounds).toEqual(["hh"]);
  }, 40_000);
});

describe("validation stays fast once the child is warm", () => {
  it("answers a typical pattern well inside the budget", async () => {
    // Warm the child so this measures a round trip, not a fork.
    await validateStrudelCode('s("bd")');

    const code = `setcps(0.5)
stack(
  s("bd*4").gain(0.9),
  s("~ cp ~ cp").bank("RolandTR909").gain(0.7),
  note("c2 ~ [c2 c2] ~").s("gm_electric_bass_finger"),
).room(0.2)`;
    const started = Date.now();
    const v = await validateStrudelCode(code);
    const elapsed = Date.now() - started;
    // eslint-disable-next-line no-console
    console.error(`warm validation round trip: ${elapsed} ms`);

    expect(v.ok).toBe(true);
    expect(elapsed).toBeLessThan(LATENCY_BUDGET_MS);
  }, 30_000);

  it("shuts the child down on request", async () => {
    await validateStrudelCode('s("bd")');
    await shutdownStrudelValidation();
    // A killed child is not an error; the next call forks a new one.
    const v = await validateStrudelCode('s("bd")');
    expect(v.ok).toBe(true);
  }, 30_000);
});
