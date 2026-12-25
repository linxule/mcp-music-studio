/** The first page of lanes of a piece, read without a browser: the same reading as the player's. */
import { COMBINERS, Listener, Reading, type Page } from "../../src/lanes/index.js";
import { evalStrudel } from "../../src/sealed/strudel-eval.js";

export async function lanesOf(code: string): Promise<{ page: Page; cps: number }> {
  const listener = new Listener(), trace = listener.begin();
  const { piece, error } = await evalStrudel(code, {
    around: Object.fromEntries(COMBINERS.map((name) => [name, listener.combiner(name)])),
    methods: { p: (p) => listener.register(p), hush: (hush) => listener.hush(hush) },
  });
  listener.end(trace);
  if (!piece) throw error ?? new Error("no piece");
  return { page: new Reading(piece, trace, Infinity).page(0), cps: piece.cps };
}
