import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { perform } from "../../src/score/perform.js";
import { readScore } from "../../src/score/read.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/score/${name}`, import.meta.url), "utf8");

interface Plan {
  voices: {
    notes: { t: number; d: number; pitches: number[]; pos: string; vib: string | null; pluck: boolean; gliss: number | null; arrive: boolean; bow: { gate: number; attack: number; release: number; overshoot_db: number; harmonic: boolean; tremolo: boolean } }[];
    dynamics: { seconds: number[]; db: number[] };
  }[];
}
const at = (points: [number, number][], t: number) => {
  const i = points.findIndex(([x]) => x > t);
  if (i === 0) return points[0]![1];
  if (i < 0) return points.at(-1)![1];
  const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
  return y0 + ((y1 - y0) * (t - x0)) / (x1 - x0);
};

describe("the performer against an independent implementation", () => {
  const plan = JSON.parse(fixture("shattered-line-2.plan.json")) as Plan;
  const ours = perform(readScore(fixture("shattered-line-2.abc")));

  it.each([0, 1, 2, 3])("voice %i: every note is bowed the same way", (v) => {
    // Grace notes are events of their own in the reference and part of their note here.
    const isGrace = (n: { d: number }) => n.d < 0.05;
    const reference = plan.voices[v]!.notes;
    const theirs = reference.filter((n) => !isGrace(n));
    const mine = ours.voices[v]!.notes;
    expect(mine).toHaveLength(theirs.length);
    mine.forEach((n, i) => {
      const r = theirs[i]!;
      const where = `note ${i} at ${n.start.toFixed(2)} s`;
      const close = (a: number, b: number) => expect(Math.abs(a - b), where).toBeLessThan(1e-3);
      close(n.start, r.t);
      close(n.written, r.d);
      close(n.hold, r.bow.gate);
      expect([n.pitches.toSorted((a, b) => a - b), n.place, n.vibrato, n.plucked, n.release, n.accent, n.harmonic, n.tremolo], where)
        .toEqual([r.pitches.toSorted((a, b) => a - b), r.pos, r.vib, r.pluck, r.bow.release, r.bow.overshoot_db, r.bow.harmonic, r.bow.tremolo]);
      // The reference forgets a slide that passes over a grace note. The score writes it; we play it.
      const at = reference.indexOf(r);
      const overGrace = (k: number) => Boolean(reference[k] && isGrace(reference[k]));
      if (!overGrace(at + 1)) expect(n.slideTo, where).toBe(r.gliss);
      if (!overGrace(at - 1)) expect([n.slidInto, n.attack], where).toEqual([r.arrive, r.bow.attack]);
    });
  });

  it.each([0, 1, 2, 3])("voice %i: the loudness is the same at every note", (v) => {
    const theirs = plan.voices[v]!.dynamics;
    const reference = theirs.seconds.map((t, i): [number, number] => [t, theirs.db[i]!]);
    // Before the first dynamic the reference plays at -14 dB. We play mf, like anyone given a page with no dynamics.
    const first = reference.find(([, db]) => db !== -14)![0];
    for (const n of ours.voices[v]!.notes.filter((note) => note.start >= first))
      expect(at(ours.voices[v]!.loudness, n.start + 0.01), `at ${n.start}`).toBeCloseTo(at(reference, n.start + 0.01), 1);
  });

  it("plays every marking in the piece", () => expect(ours.unplayed).toEqual([]));
});
