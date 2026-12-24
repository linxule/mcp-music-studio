/** Evaluates a pattern the way the player does, with the listener on it. */
import { COMBINERS, Listener, Reading } from "../../src/lanes";
import { evalStrudel } from "../../src/shared/strudel-eval";
import { keepChords } from "../../src/strudel/chord-names";
import type { EvaluateOptions, Pattern } from "../../src/strudel/engine";

const listener = new Listener();
const heard: Pick<EvaluateOptions, "around" | "methods"> = {
  around: Object.fromEntries(COMBINERS.map((name) => [name, listener.combiner(name)])),
  methods: { p: (p) => listener.register(p), hush: (hush) => listener.hush(hush), voicing: keepChords },
};

export async function run(code: string): Promise<{ pattern: Pattern; reading: Reading; again(): Reading }> {
  const trace = listener.begin();
  const { piece, error } = await evalStrudel(code, heard);
  listener.end(trace);
  if (error || !piece) throw error ?? new Error("no piece");
  const again = () => new Reading(piece, trace, Infinity);
  return { pattern: piece.pattern, reading: again(), again };
}
