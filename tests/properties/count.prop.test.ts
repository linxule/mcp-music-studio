/** How many beats a cycle has is heard from where the beats are struck, and not from how each of them is divided. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { countOf, quartersOf } from "../../src/strudel/count";

type Timed = { from: number; to: number; sound?: string };
/** `x*n`: evenly over the cycle. */
const even = (n: number): Timed[] => Array.from({ length: n }, (_, i) => ({ from: i / n, to: (i + 1) / n }));
/** What can go on inside a beat, as places in it: triplets of all kinds, and halves and quarters. */
const TRIPLETS = [[0, 1 / 3, 2 / 3], [0, 2 / 3], [1 / 3, 2 / 3], [0, 1 / 3]], PLAIN = [[0], [0, 1 / 2], [1 / 2], [0, 1 / 4, 1 / 2, 3 / 4], [0, 3 / 4]];
const inside = (beats: number) => fc.oneof(
  // The same in every beat, as a hat plays it; or in some of them, as a tune does.
  fc.constantFrom(...TRIPLETS, ...PLAIN).map((places) => Array.from({ length: beats }, () => places)),
  fc.array(fc.constantFrom(...TRIPLETS, ...PLAIN, []), { minLength: beats, maxLength: beats }),
).map((each) => each.flatMap((places, beat) => places.map((at): Timed => ({ from: (beat + at) / beats, to: (beat + at + 1 / 6) / beats }))));

describe("how many beats a cycle has", () => {
  it("does not change with what goes on inside them", () => {
    for (const beats of [4, 3, 5]) fc.assert(fc.property(fc.array(inside(beats), { maxLength: 4 }), fc.integer({ min: 1, max: 3 }), (parts, cycles) => {
      const once = [even(beats), ...parts].flatMap((part, i) => part.map((n) => ({ ...n, sound: `p${i}` }))), notes = Array.from({ length: cycles }, (_, c) => once.map((n) => ({ ...n, from: c + n.from, to: c + n.to }))).flat();
      expect(quartersOf(countOf("setcps(0.5)", notes)), JSON.stringify(once.map((n) => n.from.toFixed(3)))).toBe(beats);
    }), { numRuns: 300 });
  });
  const as = (...parts: Timed[][]) => parts.flatMap((part, i) => part.map((n) => ({ ...n, sound: `p${i}` })));
  it.each([
    ["a shuffle over a kick on four", as(even(4), even(12)), 4],
    ["hats in triplets, and a kick on one and three", as(even(2), even(12)), 4],
    ["five notes over a kick on four", as(even(4), even(5)), 4],
    ["a waltz", even(3), 3],
    ["a waltz with hats in sixteenths", as(even(3), even(12)), 3],
    ["five", even(5), 5],
    ["six eighths, with a kick on both beats", as(even(2), even(6)), 3],
    ["three steps, of two kicks, a snare and four hats", as([0, 1 / 6].map((from) => ({ from, to: from + 1 / 6 })), [{ from: 1 / 2, to: 2 / 3 }], [8, 9, 10, 11].map((k) => ({ from: k / 12, to: (k + 1) / 12 }))), 3],
  ])("%s", (_, notes, beats) => expect(quartersOf(countOf("setcps(0.5)", notes))).toBe(beats));
});
