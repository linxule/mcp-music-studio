import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FONT_SHA256 } from "../../src/page/glyphs.js";
import { drawScore, readScore, receipt } from "../../src/score/read.js";
import { transposed } from "../../src/score/source.js";

const tune = (body: string, key = "C") => `X:1\nM:4/4\nL:1/8\nK:${key}\n${body}\n`;
const says = (abc: string) => drawScore(abc, 400).score.problems.map((p) => p.message);

describe("the page", () => {
  it("has a box over every note and rest, named after it, and the same Score as reading alone", () => {
    const token = fc.constantFrom("C", "^F2", "z", "[CEG]2", "{g}A", "(3Bcd", "a/b/", "D>E", "|", "\n", "[V:2]C,4|[V:1]");
    fc.assert(fc.property(fc.array(token, { minLength: 1, maxLength: 24 }), fc.integer({ min: 250, max: 900 }), (parts, width) => {
      const abc = tune(`${parts.join(" ")} |]`);
      const { score, page } = drawScore(abc, width);
      expect(score).toEqual(readScore(abc));
      const boxes = new Set([...page.join("").matchAll(/<rect class="n(\d+)"/g)].map((m) => Number(m[1])));
      for (const note of score.voices.flatMap((v) => v.notes)) if (note.pitches.length) expect(boxes.has(note.id)).toBe(true);
    }), { numRuns: 300 });
  });

  // Two crashes in the engine, found in 20,000 public tunes and while shrinking the one that had it.
  it("keeps the music when the layout fails, and says what went wrong when the reading does", () => {
    const { score } = drawScore(tune("CDEF|E){G}) A2|", "A"), 400);
    expect(score.voices[0]!.notes).toHaveLength(6);
    expect(score.problems).toEqual([expect.objectContaining({ severe: false, message: expect.stringMatching(/without its slurs/) })]);
    expect(drawScore(tune("{|"), 400).score.problems).toContainEqual(expect.objectContaining({ severe: false, message: expect.stringMatching(/could not be finished/) }));
    for (const read of [readScore, (abc: string) => drawScore(abc, 400).score])
      expect(read(tune("CD{})E|")).problems).toContainEqual(expect.objectContaining({ severe: true, message: expect.stringMatching(/could not be read/) }));
  });

  it("says nothing about an ordinary tune", () => expect(says(tune('"C"CDEF GABc|c8|]'))).toEqual([]));

  it("is drawn with outlines made from the font the engine measures with", () => {
    expect(FONT_SHA256).toBe(createHash("sha256").update(readFileSync(new URL("../../vendor/abc2svg/font.js", import.meta.url))).digest("hex"));
  });
});

describe("transposing", () => {
  const STEPS = [0, 2, 4, 5, 7, 9, 11];
  /** What a musician reads: the letter, and an accidental if one is written on the note. */
  const written = (note: { letters: string[]; pitches: number[] }) => note.pitches.map((p, i) => (((p - STEPS["CDEFGAB".indexOf(note.letters[i]!)]!) % 12) + 18) % 12 - 6);

  it("moves every note and grace note by the same amount, chords too, and spells them sensibly", () => {
    fc.assert(fc.property(
      fc.array(fc.constantFrom("C", "^F2", "=B", "_e", "[CEG]2", "{^fg}A", "(3Bcd", "|", "[K:G]", "[K:Fm]"), { minLength: 1, maxLength: 16 }),
      fc.constantFrom("C", "D", "Bb", "Em", "F#", "Ador", "Gmix", "none"), fc.integer({ min: -12, max: 12 }),
      (parts, key, by) => {
        const abc = tune(`${parts.join(" ")} |]`, key);
        const [before, after] = [readScore(abc), readScore(transposed(abc, by))];
        const heard = (score: typeof before, shift: number) => score.voices.map((v) => v.notes.map((n) => [n.pitches.map((p) => p + shift), n.grace.map((p) => p + shift)]));
        expect(heard(after, 0)).toEqual(heard(before, by));
        for (const n of after.voices.flatMap((v) => v.notes)) for (const accidental of written(n)) expect(Math.abs(accidental)).toBeLessThanOrEqual(2);
      },
    ), { numRuns: 500 });
    expect(readScore(transposed(tune('"Am7/G"A8|'), 2)).voices[0]!.notes[0]!.chord).toBe("Bm7/A");
  });

  it("is one line in the tune, which adds up and goes away again", () => {
    fc.assert(fc.property(fc.integer({ min: -12, max: 12 }), fc.integer({ min: -12, max: 12 }), fc.constantFrom(tune("CDEF|"), "K:C\nCDEF|\n", "% a comment\nX:1\nT:t\nK:C\nC|\n"), (a, b, abc) => {
      expect(transposed(transposed(abc, a), b)).toBe(transposed(abc, a + b));
      expect(transposed(transposed(abc, a), -a)).toBe(abc);
      expect(transposed(abc, a).split("\n").length - abc.split("\n").length).toBe(a ? 1 : 0);
      expect(readScore(transposed(abc, a)).voices[0]!.notes[0]!.pitches).toEqual([60 + a]);
    }));
  });
});

// The engine has never disagreed with us (56,009 public tunes), so this has to be made up.
describe("the receipt", () => {
  const score = readScore(tune("CDEF|[Ge]AB z|", "A"));
  const honest = score.voices[0]!.notes.filter((n) => n.pitches.length).map((n, i) => ({ id: n.id, line: n.bar, x: 20 * i }));

  it("is clean when page and sound agree", () => expect(receipt(score, honest)).toBeNull());
  it("finds a note that is played and not drawn", () => {
    fc.assert(fc.property(fc.nat({ max: honest.length - 1 }), (i) => { expect(receipt(score, honest.filter((_, k) => k !== i))).toMatch(/^1 of 7 notes are not on the page, the first on line \d+/); }));
  });
  it("finds a note that is drawn and not played, or drawn twice", () => {
    expect(receipt(score, [...honest, { id: 3, line: 0, x: 500 }])).toMatch(/not played/);
    expect(receipt(score, [...honest, honest[2]!])).toMatch(/not played/);
  });
  it("finds two notes drawn in the wrong order, on the same line only", () => {
    expect(receipt(score, honest.map((d, i) => (i === 1 ? { ...d, x: honest[2]!.x + 5 } : d)))).toMatch(/out of order/);
    expect(receipt(score, honest.map((d) => ({ ...d, x: d.line ? d.x - 80 : d.x })))).toBeNull();
  });
});
