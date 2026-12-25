import { afterAll, describe, expect, it } from "vitest";
import { ENDLESS } from "../src/shared/strudel-validation-types";
import { shutdownStrudelValidation, validateStrudelCode } from "../src/sealed/strudel-validate";

/**
 * The process that reads patterns. What no pattern may do is in tests/sealed.test.ts; here is that the server
 * goes on while one is being read, and what a warm process costs.
 */

/** Comfortable for a warm child; generous for cold CI. */
const LATENCY_BUDGET_MS = 3000;

afterAll(shutdownStrudelValidation);

it("a pattern that never ends does not hold up the server", async () => {
  await validateStrudelCode('s("bd")');
  // A timer set before the call must fire in time: were the pattern run in this process, it would come when that is over.
  let late = Infinity;
  const began = Date.now();
  setTimeout(() => { late = Date.now() - began - 20; }, 20);
  const v = await validateStrudelCode("while(true){}; note('c4')", { timeoutMs: 3000 });
  expect(v.error).toEqual({ message: ENDLESS, ours: true });
  expect(Date.now() - began).toBeGreaterThan(50);
  expect(late).toBeLessThan(250);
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
  });

  it("shuts the child down on request", async () => {
    await validateStrudelCode('s("bd")');
    await shutdownStrudelValidation();
    // A killed child is not an error; the next call forks a new one.
    const v = await validateStrudelCode('s("bd")');
    expect(v.ok).toBe(true);
  });
});
