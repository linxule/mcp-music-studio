/** Ten small scores and what each is there to show (tests/fixtures/abc/EXPECTATIONS.md). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { format } from "../../src/score/ratio.js";
import { readScore } from "../../src/score/read.js";

const read = (name: string) => readScore(readFileSync(new URL(`../fixtures/abc/${name}.abc`, import.meta.url), "utf8"));
const notes = (name: string) => read(name).voices.flatMap((v) => v.notes);

describe("the corpus", () => {
  it("two voices on one staff, both with notes and equally long", () => {
    const { voices } = read("02-multiple-voices");
    expect(voices).toHaveLength(2);
    expect(voices.every((v) => v.notes.some((n) => n.pitches.length))).toBe(true);
    const length = (v: number) => voices[v]!.bars.map((b) => format(b.length)).join();
    expect(length(0)).toBe(length(1));
  });
  it("triplets, not three plain eighths", () => expect(notes("03-tuplets").filter((n) => n.dur.d % 3n === 0n)).toHaveLength(6));
  it("a repeat and both endings", () => {
    const { bars } = read("04-repeats-endings").voices[0]!;
    expect(bars.map((b) => b.ending).filter(Boolean)).toEqual(["1", "2"]);
    expect(bars.some((b) => b.open.includes("|:")) && bars.some((b) => b.close.includes(":|"))).toBe(true);
  });
  it("lyrics, a syllable to a note", () => {
    const sung = notes("05-lyrics").filter((n) => n.lyrics.length);
    expect(sung).toHaveLength(8);
    expect(sung[0]!.lyrics[0]).toBe("Small");
  });
  it("chord symbols, and the tune's own directives", () => {
    const score = read("06-chords-style");
    expect(score.voices[0]!.notes.map((n) => n.chord).filter(Boolean)).toContain("Am");
    expect(score.directives.map((d) => d.command)).toContain("gchord");
  });
  it("changes of metre", () => expect([...new Set(read("07-meter-change").voices[0]!.bars.map((b) => b.signature))]).toEqual(["4/4", "3/4", "6/8"]));
  it("a tie and not a slur", () => expect(notes("08-ties-slurs-accidentals").filter((n) => n.tied.includes(true)).length).toBeGreaterThan(0));
  it("grace notes and dynamics", () => {
    expect(notes("09-grace-dynamics").some((n) => n.grace.length === 2)).toBe(true);
    expect(notes("09-grace-dynamics").flatMap((n) => n.marks)).toEqual(expect.arrayContaining(["p", "f"]));
  });
});
