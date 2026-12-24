/** Evaluates a pattern as the server does, and hears it. */
import { hear, type Heard, type Readable } from "../../src/ears/hear";
import { evaluateForReading } from "../../src/ears/listen";
import { lostSteps } from "../../src/ears/steps";
import { describe as say } from "../../src/ears/words";
import { Reading } from "../../src/lanes";
import type { Why } from "../../src/sealed/crossing";
import { beatsSaid } from "../../src/strudel/count";
import { drawnBy } from "../../src/strudel/run";
import { createTrace, runTraced } from "../../src/shared/strudel-eval";

export async function listenTo(code: string, { cps, ms = 1e6, now, stops = () => null }: { cps?: number; ms?: number; now?: () => number; /** Why these bars are not answered, as when the reader had to be stopped. */ stops?: (from: number, to: number) => Why | null } = {}): Promise<{ heard: Heard; text: string; faults: string[] }> {
  const trace = createTrace();
  return runTraced(trace, async () => {
    const { piece, error, heard: way } = await evaluateForReading(code);
    if (error || !piece) throw error ?? new Error("no pattern");
    const reading = new Reading(piece, way), asked: Readable = { parts: (from, to, ask) => { const why = stops(from, to); return why ? { parts: [], until: from, stopped: why } : reading.parts(from, to, now ? { ...ask, ms: Infinity } : ask); } };
    const heard = hear(asked, { cps: cps ?? trace.cps ?? 0.5, ms, now, beats: cps === undefined ? beatsSaid(code) : null });
    const { text, faults } = say(heard, lostSteps(piece.code, drawnBy(piece).miniLocations, heard.parts.flatMap((p) => p.notes), heard.bars));
    return { heard, text, faults: faults.map((f) => f.kind) };
  });
}
