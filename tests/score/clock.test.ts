import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ZERO, add, format, mul, ratio } from "../../src/score/ratio.js";
import { readScore } from "../../src/score/read.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/score/${name}`, import.meta.url), "utf8");

interface Reference {
  wholeSeconds: number;
  events: { v: number; bar: number; on: [number, number]; dur: [number, number]; pitches?: number[]; rest?: boolean; graceNote?: boolean; decos: string[]; text: string[]; program: number }[];
}
/** The page's spelling of three marks the composer named differently. */
const SPELLED: Record<string, string> = { staccato: "dot", umarcato: "marcato", accent: ">" };

describe("the score clock against an independent implementation", () => {
  // The reference events were computed in Python from the composer's own tree
  // (three-deep tuplets, 492 notes); nothing here shares code with them.
  const reference = JSON.parse(fixture("shattered-line-2.events.json")) as Reference;
  const score = readScore(fixture("shattered-line-2.abc"));
  const ours = score.voices.flatMap((v) => v.notes).filter((n) => n.pitches.length);
  const theirs = reference.events.filter((e) => !e.rest && !e.graceNote);

  it("reads the piece without a complaint", () => {
    expect(score.problems).toEqual([]);
    expect(ours).toHaveLength(492);
  });

  it("puts every note at exactly the same fraction, pitch and marking", () => {
    const flat = (x: { v: number; bar: number; on: string; dur: string; pitches: number[]; marks: string[]; text: string[] }) => x;
    expect(ours.map((n) => flat({
      v: n.voice, bar: n.bar, on: `${n.at.n}/${n.at.d}`, dur: `${n.dur.n}/${n.dur.d}`,
      pitches: [...n.pitches].sort((a, b) => a - b), marks: [...n.marks].sort(), text: n.text,
    }))).toEqual(theirs.map((e) => flat({
      v: e.v, bar: e.bar, on: e.on.join("/"), dur: e.dur.join("/"),
      pitches: [...e.pitches!].sort((a, b) => a - b), marks: e.decos.map((d) => SPELLED[d] ?? d).sort(), text: e.text,
    })));
  });

  it("knows the tempo", () => expect(score.tempo[0]!.secondsPerWhole).toBe(reference.wholeSeconds));

  it("points every note at the characters that wrote it", () => {
    for (const n of ours) expect(score.abc.slice(n.span.start, n.span.end)).toMatch(/^(?:[\^=]?(?:1\/2|3\/2)?[A-Ga-g]|\[)/);
  });
});

describe("the clock in tuplets", () => {
  const LENGTHS = { "": [1, 8], "/": [1, 16], "/4": [1, 32], "/8": [1, 64], "2": [1, 4], "3/2": [3, 16] } as const;
  const note = fc.constantFrom(...(Object.keys(LENGTHS) as (keyof typeof LENGTHS)[]));
  const tuplet = fc.record({
    p: fc.integer({ min: 2, max: 40 }), q: fc.integer({ min: 2, max: 40 }),
    notes: fc.array(note, { minLength: 2, maxLength: 40 }), inside: fc.option(fc.tuple(note, note, note)),
  });

  // The engine rounds each note and makes up for it in the later ones: no single length of its is to be believed.
  it.each([["", 1], ["[L:1/8=1/4]", 2], ["[L:1/8=1/16]", 0.5]] as const)("gives every note its exact fraction, however long the tuplet (%s)", (scaled, by) => {
    fc.assert(fc.property(fc.array(tuplet, { minLength: 1, maxLength: 3 }), (tuplets) => {
      const want: string[] = [];
      let [abc, at] = ["", ZERO];
      const put = (length: keyof typeof LENGTHS, scale: ReturnType<typeof ratio>) => {
        const [n, d] = LENGTHS[length];
        const dur = mul(mul(ratio(n, d), scale), by === 0.5 ? ratio(1, 2) : ratio(by));
        abc += `c${length}`;
        want.push(`${format(at)} for ${format(dur)}`);
        at = add(at, dur);
      };
      for (const { p, q, notes, inside } of tuplets) {
        const scale = ratio(q, p);
        abc += `(${p}:${q}:${notes.length + (inside ? 3 : 0)}`;
        put(notes[0]!, scale);
        if (inside) abc += "(3:2:3";
        for (const length of inside ?? []) put(length, mul(scale, ratio(2, 3)));
        for (const length of notes.slice(1)) put(length, scale);
        put("2", ratio(1));
        abc += " ";
      }
      const { voices: [voice] } = readScore(`X:1\nM:none\nL:1/8\nK:C\n${scaled}${abc}|\n`);
      expect(voice!.notes.map((n) => `${format(n.at)} for ${format(n.dur)}`)).toEqual(want);
    }), { numRuns: 120 });
  });
});
