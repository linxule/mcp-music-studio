import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ducker } from "../src/strudel/duck";

/** An AudioParam that says what it would be at any moment, as the Web Audio specification has it. */
function param() {
  type Event = { kind: "set" | "ramp"; value: number; at: number };
  let events: Event[] = [];
  return {
    cancelScheduledValues(at: number) { events = events.filter((e) => e.at < at); return this as never; },
    setValueAtTime(value: number, at: number) { events.push({ kind: "set", value, at }); return this as never; },
    exponentialRampToValueAtTime(value: number, at: number) { events.push({ kind: "ramp", value, at }); return this as never; },
    at(t: number) {
      const sorted = events.map((e, i) => ({ ...e, i })).sort((a, b) => a.at - b.at || a.i - b.i);
      const before = sorted.findLast((e) => e.at <= t), after = sorted.find((e) => e.at > t);
      if (!before) return 1;
      return after?.kind === "ramp" ? before.value * (after.value / before.value) ** ((t - before.at) / (after.at - before.at)) : before.value;
    },
  };
}

describe("ducking", () => {
  it("goes down in the onset and up in the attack", () => {
    const gain = param();
    ducker(gain)(1, 0.1, 0.4, 0.64);
    expect([0.9, 1, 1.1, 1.5, 3].map((t) => +gain.at(t).toFixed(4))).toEqual([1, 1, 0.2, 1, 1]);
    expect(gain.at(1.3)).toBeCloseTo(Math.sqrt(0.2), 6);
  });

  it("never jumps, whenever the next one comes", () => {
    const duck = fc.record({ wait: fc.double({ min: 0.001, max: 1, noNaN: true }), onset: fc.double({ min: 0, max: 0.3, noNaN: true }), attack: fc.double({ min: 0, max: 0.8, noNaN: true }), depth: fc.double({ min: 0, max: 1, noNaN: true }) });
    fc.assert(fc.property(fc.array(duck, { minLength: 1, maxLength: 12 }), (ducks) => {
      const gain = param(), down = ducker(gain);
      let at = 1;
      for (const { wait, onset, attack, depth } of ducks) {
        at += wait;
        const was = [at - 1e-7, at - wait / 3].map((t) => gain.at(t));
        down(at, onset, attack, depth);
        // What was already on its way has not changed, and the next goes on from there.
        expect(gain.at(at - 1e-7)).toBeCloseTo(was[0]!, 3);
        expect(gain.at(at - wait / 3)).toBeCloseTo(was[1]!, 6);
        expect(gain.at(at)).toBeCloseTo(was[0]!, 3);
        for (let t = at; t < at + 1.2; t += 0.01) { expect(gain.at(t)).toBeLessThanOrEqual(1.000001); expect(gain.at(t)).toBeGreaterThan(0.009); }
      }
      expect(gain.at(at + 5)).toBe(1);
    }), { numRuns: 200 });
  });
});
