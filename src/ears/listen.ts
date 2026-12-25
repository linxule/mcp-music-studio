/** @file Runs code on the server with the lanes' listener around it, so that each note can say which part of the code it came through. */
import { COMBINERS } from "../lanes/code.js";
import { Listener, type Trace } from "../lanes/parts.js";
import { evalStrudel, type EvalResult } from "../sealed/strudel-eval.js";
import { keepChords } from "../strudel/chord-names.js";
import type { EvaluateOptions } from "../strudel/engine.js";

const listener = new Listener();
const listening: Pick<EvaluateOptions, "around" | "methods"> = {
  around: Object.fromEntries(COMBINERS.map((name) => [name, listener.combiner(name)])),
  methods: { p: (p) => listener.register(p), hush: (hush) => listener.hush(hush), voicing: keepChords },
};

/** One at a time: `runTraced` sees to that. */
export async function evaluateForReading(code: string): Promise<EvalResult & { heard: Trace }> {
  const heard = listener.begin();
  try {
    return { ...(await evalStrudel(code, listening)), heard };
  } finally {
    listener.end(heard);
  }
}
