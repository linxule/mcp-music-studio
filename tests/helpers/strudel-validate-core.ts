/**
 * @file The validation without the seal: Strudel and the pattern run in this very process. For the
 * tests and the scripts, whose code is ours. A server must not load this file, and
 * tests/sealed.test.ts looks into the built ones for it; there it is src/sealed/seal.ts that runs
 * the pattern, and everything else is the same.
 */
import { ranFrom, stretchFrom, type Asked, type Ran, type Ask, type Stretch } from "../../src/sealed/crossing.js";
import { asked, ended, tell } from "../../src/sealed/validate.js";
import type { StrudelValidation, ValidateOptions } from "../../src/shared/strudel-validation-types.js";

export type { StrudelValidation, StrudelValidationError, ValidateOptions } from "../../src/shared/strudel-validation-types.js";

let inside: Promise<typeof import("../../src/sealed/runs.js") & typeof import("../../src/sealed/reads.js")> | undefined;
/** `@strudel/core` says hello on the console when it is loaded, and stdout may be somebody's protocol. */
function load() {
  return (inside ??= (async () => {
    const { log, info } = console;
    console.log = console.info = () => undefined;
    try { return { ...(await import("../../src/sealed/runs.js")), ...(await import("../../src/sealed/reads.js")) }; } finally { console.log = log; console.info = info; }
  })());
}

/** Both halves of the reader in one world, and everything as text and back, for that is how it comes from behind the seal. */
export async function playInProcess(it: Asked): Promise<{ ran: Ran; stretch(ask: Ask): Stretch }> {
  const { running, reads } = await load(), { run, ...ways } = running(), { begin, answer, stretch } = reads(ways);
  begin(it);
  await run(it.code);
  return { ran: ranFrom(answer(), it.code.length), stretch: (ask) => stretchFrom(stretch(ask), ask, it.code.length) };
}

export async function validateStrudelInProcess(code: string, options: ValidateOptions = {}): Promise<StrudelValidation> {
  const { timeoutMs = 3000 } = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<StrudelValidation>((resolve) => { timer = setTimeout(() => resolve(ended("time")), timeoutMs); });
  const all = playInProcess(asked(code, options)).then(({ ran, stretch }) => tell(ran, { stretch, now: () => performance.now() }, code, options));
  try { return await Promise.race([all, late]); } finally { clearTimeout(timer); }
}
