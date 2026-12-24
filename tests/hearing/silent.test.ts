// A part of which nothing is heard, and one that had nothing to play yet: from the sound to what the AI is told.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { describeHeard } from "../../src/ears/heard";
import { hear, listen, type Audio, type Written } from "../../src/hearing/index";
import { BOWED, dice, mixed, play, PLUCKED, RATE, tune } from "./make";

const SECONDS = 6, bars = { at: [0, 1.5, 3, 4.5, 6], numbers: [1, 2, 3, 4] };
const line = (part: string, pitch: number, from = 0, gain = 1): Written[] =>
  Array.from({ length: 12 }, (_, i) => ({ at: from + i / 2, until: from + i / 2 + 0.42, pitch: pitch + [0, 2, 4, 7][i % 4]!, part, gain, once: true, sound: part }));
const nothing = (): Audio => ({ rate: RATE, channels: [new Float32Array(SECONDS * RATE)] });
/** The sound with something done to it at 2.72 s, in the middle of a note. */
const spoilt = (x: Audio, how: (y: Float32Array, i: number) => void): Audio => { const y = x.channels[0]!.slice(); how(y, Math.round(2.72 * RATE)); return { rate: RATE, channels: [y] }; };

/** What can become of a part: what is written for it, what comes out, and whether that is a fault. */
const STATES: Record<string, { fault: boolean; of(name: string, pitch: number): [written: Written[], sounds: Audio] }> = {
  well: { fault: false, of: (n, p) => [line(n, p), play(line(n, p), BOWED, SECONDS)] },
  silent: { fault: true, of: (n, p) => [line(n, p), nothing()] },
  "far too soft": { fault: true, of: (n, p) => [line(n, p), play(line(n, p, 0, 2e-4), BOWED, SECONDS)] },
  "a click": { fault: true, of: (n, p) => [line(n, p), spoilt(play(line(n, p), BOWED, SECONDS), (y, i) => { y[i]! += 0.5; })] },
  "a hole": { fault: true, of: (n, p) => [line(n, p), spoilt(play(line(n, p), BOWED, SECONDS), (y, i) => y.fill(0, i, i + 900))] },
  "no numbers": { fault: true, of: (n, p) => [line(n, p), spoilt(play(line(n, p), BOWED, SECONDS), (y, i) => y.fill(NaN, i, i + 50))] },
  "a lost note": { fault: true, of: (n, p) => [line(n, p), play(line(n, p).filter((_, i) => i !== 5), BOWED, SECONDS)] },
  "comes in later": { fault: false, of: (n, p) => [line(n, p, SECONDS + 0.01), nothing()] },
  "has only just begun": { fault: false, of: (n, p) => [line(n, p, SECONDS - 0.1), nothing()] },
  rests: { fault: false, of: () => [[], nothing()] },
  "turned all the way down": { fault: false, of: (n, p) => [line(n, p, 0, 0), nothing()] },
};
const heard = (states: readonly string[]) => {
  const parts = states.map((state, i) => { const name = `part ${i + 1}`, [written, sounds] = STATES[state]!.of(name, 45 + 14 * i); return { name, state, written, sounds }; });
  return { parts, heard: hear({ mix: listen(mixed(...parts.map((p) => p.sounds))), parts: parts.map((p) => ({ name: p.name, trace: listen(p.sounds, p.written) })), bars, excerpt: true }) };
};

describe("nothing is heard of a part", () => {
  it("is the first thing said", () => {
    const { heard: h } = heard(["well", "silent"]);
    expect(h.parts[1]!.faults.map((f) => f.kind)).toEqual(["silence"]);
    expect(describeHeard(h)!.split("\n")[1]).toBe('- Nothing is heard of "part 2", though its notes are played.');
  });

  it("is a fault only of who had something to play by then", () => {
    for (const state of ["comes in later", "has only just begun", "rests", "turned all the way down"]) {
      const { heard: h } = heard(["well", state]);
      expect([state, h.parts[1]!.faults]).toEqual([state, []]);
      expect(describeHeard(h)).toMatch(/nothing crackles, clicks or breaks off\.$/);
    }
  });

  it("whatever is wrong with a part, it is named; and nothing is praised beside it", () => {
    const met = new Set<string>();
    fc.assert(fc.property(fc.array(fc.constantFrom(...Object.keys(STATES)), { minLength: 1, maxLength: 3 }), (states) => {
      const { parts, heard: h } = heard(["well", ...states]), text = describeHeard(h)!, bad = parts.filter((p) => STATES[p.state]!.fault);
      for (const { name, state } of bad) { met.add(state); expect([state, text.includes(`"${name}"`)]).toEqual([state, true]); }
      expect(/nothing crackles/.test(text)).toBe(!text.includes("\n"));
      if (bad.length) expect(text).not.toContain("nothing crackles");
      const silent = parts.filter((p) => p.state === "silent" || p.state === "far too soft");
      if (silent.length) { const first = text.split("\n")[1]!; expect(first).toMatch(/^- Nothing is heard of /); for (const { name } of silent) expect(first).toContain(`"${name}"`); }
    }), { numRuns: 40, examples: Object.keys(STATES).map((state) => [[state]] as [string[]]) });
    expect([...met].sort()).toEqual(Object.keys(STATES).filter((s) => STATES[s]!.fault).sort());
  });
});

describe("only the beginning was heard", () => {
  const whole = tune(dice(3), { count: 40, chords: 0 }), long = Math.max(...whole.map((n) => n.until));
  const until = (seconds: number, played: readonly Written[], how = BOWED) => hear({ mix: listen(play(played, how, seconds)), parts: [{ name: "part", trace: listen(play(played, how, seconds), whole) }], excerpt: true }).parts[0]!.notes!;

  it("looks for no note that was to come after it, and says nothing of the last ones", () => {
    fc.assert(fc.property(fc.double({ min: 0.15, max: 1, noNaN: true }), fc.constantFrom(BOWED, PLUCKED), (share, how) => {
      const seconds = share * long, begun = whole.filter((n) => n.at < seconds).length, notes = until(seconds, whole, how);
      expect(notes.written).toBe(begun);
      expect(notes.told).toBeLessThanOrEqual(begun);
      expect(notes.told).toBeGreaterThan(begun * 0.6 - 2);
      expect(notes.faults).toEqual([]);
    }), { numRuns: 30 });
  });

  it("misses a note that was lost in it, however much was still to come", () => {
    const lost = whole[4]!;
    for (const share of [0.2, 0.3, 0.5, 1]) expect([share, until(share * long + 0.6, whole.filter((n) => n !== lost)).faults.map((f) => [f.fault, f.id])]).toEqual([share, [["missing", lost.id]]]);
  });
});
