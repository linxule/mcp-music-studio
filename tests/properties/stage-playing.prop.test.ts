/** Bows and sticks, from the notes alone. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bowed, drumKit, mallets } from "../../src/stage/figures";
import { Bowing } from "../../src/stage/playing";
import { Sticks } from "../../src/stage/sticks";
import type { StageNote } from "../../src/stage/stage-model";

const noteOf = (start: number, end: number, pitch: number, loud: number, id: number, plucked = false): StageNote => ({ start, end, pitch, volume: 1, loud, fades: loud, id, ...(plucked ? { plucked: true as const } : {}) });
/** One line of notes, with rests, some of them plucked. */
const line = fc.array(fc.record({ rest: fc.constantFrom(0, 0, 0, 0.1, 0.5, 2), length: fc.constantFrom(0.06, 0.12, 0.25, 0.5, 1, 2.7, 8), pitch: fc.integer({ min: 36, max: 70 }), loud: fc.double({ min: 0.2, max: 2, noNaN: true }), plucked: fc.boolean() }), { minLength: 1, maxLength: 24 })
  .map((all) => { let at = 0; return all.map(({ rest, length, pitch, loud, plucked }, i) => { at += rest; const n = noteOf(at, at + length, pitch, loud, i, plucked && i % 5 === 0); at += length; return n; }); });
const cello = bowed("cello");
const stringOf = (pitch: number) => Number(/s(\d+)/.exec(cello.light([pitch])[0]!)![1]);

/** Has bow enough, and never jumps. */
function calmly(b: Bowing, end: number): void {
  // Asked once, of the worst there is: `expect` ten thousand times a line takes longer than all the bowing.
  let last = b.at(-1), wide = 0, [low, high] = [1, 0], [quick, when] = [0, 0];
  for (let t = -1; t < end + 2; t += 0.004) {
    const at = b.at(t);
    wide = Math.max(wide, Math.abs(at.draw)); low = Math.min(low, at.near); high = Math.max(high, at.near);
    // Half a bow is 30 centimetres: at the most two metres a second on the string, and four in the air.
    // From a string that has just been plucked it is quicker.
    const way = Math.abs(at.draw - last.draw) / (at.lift > 0.01 || last.lift > 0.01 ? 0.25 : 0.05);
    if (!(way <= quick)) [quick, when] = [way, t];
    last = at;
  }
  expect(wide).toBeLessThanOrEqual(0.94);
  expect(low).toBeGreaterThanOrEqual(0); expect(high).toBeLessThanOrEqual(1);
  expect(quick, `at ${when}`).toBeLessThan(1);
}

describe("a bow", () => {
  it("is on the string of every bowed note while it sounds, has bow enough, and never jumps", () => {
    fc.assert(fc.property(line, (notes) => {
      const b = new Bowing(notes, (chord) => chord.map((n) => stringOf(n.pitch)));
      for (const n of notes) {
        if (n.plucked) { expect(b.at((n.start + n.end) / 2).lift).toBeGreaterThan(3); continue; }
        const middle = b.at(n.start + (n.end - n.start) * 0.4);
        expect(middle.lift).toBeLessThan(0.01);
        expect(middle.string).toBeCloseTo(stringOf(n.pitch), 5);
      }
      calmly(b, notes.at(-1)!.end);
    }), { numRuns: 150 });
  });

  it("stays on the string as long as anything is held, whatever moves above it", () => {
    fc.assert(fc.property(line, fc.array(fc.record({ at: fc.integer({ min: 0, max: 60 }), length: fc.constantFrom(0.5, 2, 9) }), { minLength: 1, maxLength: 4 }), (moving, held) => {
      const notes = [...moving.map((n) => ({ ...n, plucked: undefined })), ...held.map(({ at, length }, i) => noteOf(at / 4, at / 4 + length, 40, 1, 100 + i))].sort((a, b) => a.start - b.start);
      const b = new Bowing(notes, () => [1]);
      for (const n of notes) for (const k of [0.1, 0.4, 0.7, 0.99]) expect(b.at(n.start + (n.end - n.start) * k).lift).toBeLessThan(0.01);
      calmly(b, Math.max(...notes.map((n) => n.end)));
    }), { numRuns: 100 });
  });

  it("turns on the string only where a note begins", () => {
    fc.assert(fc.property(line, (notes) => {
      const b = new Bowing(notes, (chord) => chord.map((n) => stringOf(n.pitch)));
      let way = 0, last = b.at(0);
      for (let t = 0.001; t < notes.at(-1)!.end; t += 0.001) {
        const at = b.at(t), d = Math.sign(at.draw - last.draw);
        if (d && way && d !== way && at.lift < 0.01 && last.lift < 0.01) expect(Math.min(...notes.map((n) => Math.abs(n.start - t))), `at ${t}`).toBeLessThan(0.0045);
        if (d) way = d;
        last = at;
      }
    }), { numRuns: 60 });
  });

  it("is where it is whenever it is asked", () => {
    fc.assert(fc.property(line, fc.array(fc.double({ min: -1, max: 40, noNaN: true }), { maxLength: 20 }), (notes, times) => {
      const [a, b] = [new Bowing(notes, () => [1]), new Bowing(notes, () => [1])], there = times.map((t) => a.at(t));
      expect([...times].reverse().map((t) => b.at(t)).reverse()).toEqual(there);
    }), { numRuns: 50 });
  });
});

describe("sticks", () => {
  const hits = (pitches: readonly number[], most: number) => fc.array(fc.record({ gap: fc.constantFrom(0.07, 0.125, 0.25, 0.5, 3), chord: fc.uniqueArray(fc.constantFrom(...pitches), { minLength: 1, maxLength: most }) }), { minLength: 1, maxLength: 20 })
    .map((all) => { let at = 0; return all.flatMap(({ gap, chord }, i) => { at += gap; return chord.map((pitch, k) => noteOf(at, at + 0.1, pitch, 1, i * 10 + k)); }); });
  const kit = drumKit(), bars = mallets(60, 84);

  it("one is on every drum and cymbal, and on every bar, when it sounds, and in the air between", () => {
    for (const [figure, notes] of [[kit, hits([38, 42, 48, 45, 41, 49, 51, 36], 2)], [bars, hits([60, 62, 64, 65, 67, 69, 71, 72, 61, 66], 4)]] as const) fc.assert(fc.property(notes, (notes) => {
      const sticks = new Sticks(figure, notes);
      for (const n of notes) {
        const key = figure.light([n.pitch])[0]!;
        if (key === "d:kick") continue;
        const box = figure.parts.find((p) => p.key === key)!.box, tips = sticks.at(n.start).map((s) => s.tip);
        const on = tips.some((p) => p[0] > box.min[0] - 0.1 && p[0] < box.max[0] + 0.1 && p[1] > box.min[1] - 0.1 && p[1] < box.max[1] + 0.1 && p[2] > box.min[2] - 0.5 && p[2] < box.max[2] + 2.2);
        expect(on, `${key} at ${n.start}`).toBe(true);
      }
      for (let t = 0; t < notes.at(-1)!.start; t += 0.02) for (const { tip, along } of sticks.at(t)) {
        expect([...tip, ...along].every(Number.isFinite)).toBe(true);
        expect(Math.hypot(...along)).toBeCloseTo(1, 5);
      }
    }), { numRuns: 80 });
  });
});
