/**
 * @file The only module that touches Strudel, as src/score/engine.ts is the only one that touches abc2svg.
 *
 * Code goes in and a `Piece` comes out: something to be read (its notes, each with the characters it
 * was written with), played, and rendered. Evaluating plays nothing, and changes nothing that plays;
 * whoever asked looks at what came back and decides. What the code throws comes back too.
 *
 * `Piece` is the same thing in the player and on the server (src/sealed/strudel-eval.ts makes it
 * there). Everything else here needs a browser.
 *
 * Times are in cycles, as in Strudel, unless a name says seconds.
 */

import type { Engine, EngineOptions } from "./types.js";
export type * from "./types.js";

/** Where the engine is a file of its own (fetched.ts), sends for it before anybody needs it. */
export const prepareEngine = (): void => void import("./player.js").then((player) => player.prepare());
/** One engine to a page: Strudel puts its names where every script sees them. */
export async function loadEngine(options: EngineOptions = {}): Promise<Engine> {
  return (await import("./player.js")).createEngine(options);
}
