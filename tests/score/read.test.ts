import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkScore } from "../../src/score/check.js";
import { ZERO, add, equal, toNumber } from "../../src/score/ratio.js";
import { readScore } from "../../src/score/read.js";
import { applyEdits, type Edit } from "../../src/score/source.js";

const HEAD = "X:1\nM:4/4\nL:1/4\nK:C\n";
const heard = (body: string, voice = 0) =>
  readScore(HEAD + body).voices[voice]!.notes.filter((n) => n.pitches.length).map((n) => [n.pitches.join("+"), toNumber(n.at)]);

describe("reading any tune", () => {
  // Everything a tune body may hold, in any order. Six real tunes crashed the reader on `P:` once.
  const LINES = [
    "CDEF|GABc|", "|:C2 D2|1 E4:|2 F4||", "(3CDE F2|(5:4:5C/D/E/F/G/ A2|", "[CE]2 [ G, B, ]2|", "C4&E4|", "z4|Z2|x4|", "{ga}C2 D2-|D4|",
    "P:A", "Q:1/4=90", "M:3/4", "M:C|", "M:none", "K:Eb", "K:C clef=bass", "L:1/8", "w:la la la la", "V:1", "V:2", "[V:1]CDEF|", "[V:2]C,4|", "[K:D]f4|", "[Q:1/8=200]C4|",
    "%%MIDI program 73", "%%MIDI transpose -12", "[I:MIDI program 5]C4|", "%%score 1 2", '"Am7"A2 "^slowly"B2|', "!p!C2 !<(!D2 !<)!|", "!fermata!C4|]", "% a comment", "T:again", "r:remark", "y C4 y|", "`C`D`E`F|",
  ];
  const tune = fc.array(fc.constantFrom(...LINES), { minLength: 1, maxLength: 12 }).map((lines) => HEAD + lines.join("\n") + "\n");

  it("never throws, and leaves no gap or overlap in a voice", () => {
    fc.assert(fc.property(tune, (abc) => {
      const score = readScore(abc);
      checkScore(score);
      for (const { bars, notes, overlay } of score.voices) {
        for (const note of notes) {
          expect(note.span.start).toBeGreaterThanOrEqual(HEAD.length);
          expect(note.pitches.length).toBe(note.letters.length);
          expect(notes[0]!.bar).toBe(0);
        }
        for (const bar of bars) {
          const inside = notes.filter((n) => n.bar === bar.index);
          expect(equal(inside[0]!.at, bar.at), abc).toBe(true);
          expect(equal(inside.reduce((sum, n) => add(sum, n.dur), ZERO), bar.length), abc).toBe(true);
        }
        if (!overlay) for (let i = 1; i < notes.length; i++) expect(toNumber(notes[i]!.at), abc).toBeGreaterThanOrEqual(toNumber(add(notes[i - 1]!.at, notes[i - 1]!.dur)) - 1e-9);
      }
    }), { numRuns: 1000 });
  });

  it("points every note at the characters that wrote it", () => {
    fc.assert(fc.property(tune, (abc) => {
      for (const { notes } of readScore(abc).voices)
        for (const { span, pitches } of notes) if (pitches.length) expect(abc.slice(span.start, span.end), abc).toMatch(/^\[?\s*[-=_^A-Ga-g]/);
    }), { numRuns: 500 });
  });

  it("reads one chord however it is spaced", () => {
    expect(heard("[CEG]2 [ F, A, ]2|")).toEqual([["60+64+67", 0], ["53+57", 0.5]]);
    expect(readScore(`${HEAD}"[C E]"C2 !p![C  E]2|\n`).voices[0]!.notes.map((n) => [n.id, n.chord ?? null])).toEqual([[27, "[C E]"], [33, null]]);
  });

  it.each([
    ["a space before it", "C2 D2 -|D4|"], ["a slur closed before it", "(CC/D3/)-|D4|"], ["a chord before it", "C2 [D]2 -|[D]4|"],
  ])("ties across %s", (_name, body) => {
    const score = readScore(`${HEAD}${body}\n`);
    expect(score.voices[0]!.notes.at(-2)!.tied).toEqual([true]);
    expect(score.problems).toEqual([]);
  });

  it("shrugs at an ornament letter nobody defined, and not at broken notation", () => {
    expect(readScore(`${HEAD}JC2 RD2|\n`).problems.map((p) => p.severe)).toEqual([false, false]);
    expect(readScore(`${HEAD}[CE C2|\n`).problems.some((p) => p.severe)).toBe(true);
  });

  it("starts an overlay where its bar starts", () => {
    expect(heard("CDEF|GABc&C2D2|", 1)).toEqual([["60", 1], ["62", 1.5]]);
  });

  it("counts a four-bar rest as four bars", () => {
    expect(readScore(`${HEAD}C4|Z4|D4|\n`).voices[0]!.bars.map((b) => toNumber(b.at))).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("a voice left out of a system", () => {
  it("rests there, and comes back in time", () => {
    expect(heard("V:1\nCDEF|\nV:2\nC,4|\nV:1\nGABc|\nV:1\ncBAG|\nV:2\nE,4|\n", 1)).toEqual([["48", 0], ["52", 2]]);
    expect(heard("[V:1]CDEF|\n[V:2]C,4|\n[V:1]GABc|\n", 1)).toEqual([["48", 0]]);
  });

  it("is told apart from voices written one after the other", () => {
    for (const body of ["V:1\nCDEF|\nGABc|\nV:2\nC,4|\nE,4|\n", "[V:1]CDEF|\n[V:1]GABc|\n[V:2]C,4|\n[V:2]E,4|\n"]) {
      expect(heard(body, 1)).toEqual([["48", 0], ["52", 1]]);
      expect(readScore(HEAD + body).rests).toEqual([]);
    }
  });

  it("is not invented when the bars would still not add up", () => {
    const score = readScore(`${HEAD}V:1\nCDEF|GABc|\nV:2\nC,4|\n`);
    expect(score.rests).toEqual([]);
    expect(checkScore(score).map((f) => f.kind)).toEqual(["ending"]);
  });
});

describe("editing the text before it is parsed", () => {
  it("can always find the way back", () => {
    const edit = fc.record({ at: fc.nat(40), remove: fc.nat(3), insert: fc.string({ maxLength: 4 }) });
    fc.assert(fc.property(fc.string({ minLength: 60, maxLength: 60 }), fc.uniqueArray(edit, { maxLength: 6, selector: (e) => Math.floor(e.at / 5) }), (abc, spaced) => {
      const edits: Edit[] = spaced.map((e) => ({ ...e, at: Math.floor(e.at / 5) * 5 }));
      const { text, origin } = applyEdits(abc, edits);
      const kept = [...abc].map((_, i) => i).filter((i) => !edits.some((e) => i >= e.at && i < e.at + e.remove));
      const found = [...text].map((_, i) => i).filter((i) => abc[origin(i)] === text[i]).map(origin);
      expect(kept.every((i) => found.includes(i))).toBe(true);
      for (let i = 1; i < text.length; i++) expect(origin(i)).toBeGreaterThanOrEqual(origin(i - 1));
    }), { numRuns: 500 });
  });
});
