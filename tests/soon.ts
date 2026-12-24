/**
 * "At once", on any machine. The limit is meant for the Mac this was written on, and grows with how much slower a piece
 * of work that never changes goes here and now. Whatever was disturbed may try again; what hangs is slow every time.
 */
import { expect } from "vitest";

/** What `work` takes on that Mac when nothing else runs. */
const USUAL_MS = 5;

function work(): number {
  const began = performance.now(), words = Array.from({ length: 20_000 }, (_, i) => String((i * 7919) % 20_011)).sort();
  const places = new Map(words.map((word, i) => [word, i]));
  expect(words.reduce((sum, word) => sum + places.get(word)!, 0)).toBeGreaterThan(0);
  return performance.now() - began;
}

/** How many times slower than on that Mac. */
export const slower = (): number => Math.max(1, Math.min(work(), work(), work()) / USUAL_MS);

export function soon<T>(ms: number, run: () => T, what?: string): T {
  for (let tries = 1; ; tries++) {
    const began = performance.now(), result = run(), took = performance.now() - began;
    const most = ms * slower();
    if (tries === 3) expect(took, what).toBeLessThan(most);
    if (took < most || tries === 3) return result;
  }
}
