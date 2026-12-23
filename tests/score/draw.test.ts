import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FONT_SHA256 } from "../../src/page/glyphs.js";
import { drawScore, readScore } from "../../src/score/read.js";

const tune = (body: string, key = "C") => `X:1\nM:4/4\nL:1/8\nK:${key}\n${body}\n`;
const says = (abc: string) => drawScore(abc, { width: 400 }).score.problems.map((p) => p.message);

describe("the page", () => {
  it("has a box over every note and rest, named after it, and the same Score as reading alone", () => {
    const token = fc.constantFrom("C", "^F2", "z", "[CEG]2", "{g}A", "(3Bcd", "a/b/", "D>E", "|", "\n", "[V:2]C,4|[V:1]");
    fc.assert(fc.property(fc.array(token, { minLength: 1, maxLength: 24 }), fc.integer({ min: 250, max: 900 }), (parts, width) => {
      const abc = tune(`${parts.join(" ")} |]`);
      const { score, page } = drawScore(abc, { width });
      expect(score).toEqual(readScore(abc));
      const boxes = new Set([...page.join("").matchAll(/<rect class="n(\d+)"/g)].map((m) => Number(m[1])));
      for (const note of score.voices.flatMap((v) => v.notes)) if (note.pitches.length) expect(boxes.has(note.id)).toBe(true);
    }), { numRuns: 300 });
  });

  // Two crashes in the engine, found in 20,000 public tunes and while shrinking the one that had it.
  it("keeps the music when the layout fails, and says what went wrong when the reading does", () => {
    const { score } = drawScore(tune("CDEF|E){G}) A2|", "A"), { width: 400 });
    expect(score.voices[0]!.notes).toHaveLength(6);
    expect(score.problems).toEqual([expect.objectContaining({ severe: false, message: expect.stringMatching(/page could not be finished/) }), expect.anything()]);
    for (const read of [readScore, (abc: string) => drawScore(abc, { width: 400 }).score])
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
        const [before, after] = [readScore(abc), readScore(abc, { transpose: by })];
        const heard = (score: typeof before, shift: number) => score.voices.map((v) => v.notes.map((n) => [n.pitches.map((p) => p + shift), n.grace.map((p) => p + shift), n.id]));
        expect(heard(after, 0)).toEqual(heard(before, by));
        for (const n of after.voices.flatMap((v) => v.notes)) for (const accidental of written(n)) expect(Math.abs(accidental)).toBeLessThanOrEqual(2);
      },
    ), { numRuns: 500 });
    expect(readScore(tune('"Am7/G"A8|'), { transpose: 2 }).voices[0]!.notes[0]!.chord).toBe("Bm7/A");
  });
});
