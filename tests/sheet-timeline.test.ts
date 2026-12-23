/** What lights, and what a loop covers: src/sheet/timeline.ts on real performances. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf } from "../src/score/sounds";
import { headsAt, notesIn, renamed, stretchOf } from "../src/sheet/timeline";

const read = (body: string, head = "") => readScore(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\n${head}K:C\n${body}\n`);
/** The loop around what is written by `text`. */
const loop = (body: string, text: string) => {
  const score = read(body);
  const from = score.abc.indexOf(text, score.abc.indexOf("K:C"));
  return stretchOf(arrange(score).heads, notesIn(score, from, from + text.length));
};

describe("a loop", () => {
  it("runs from the first chosen note to the end of the last", () => expect(loop("CDEF|GABc|", "EF|GA")).toMatchObject({ from: 2, to: 6 }));
  it("stays in the first time through a repeat", () => {
    expect(loop("|:CDEF|GABc:|", "EF|GA")).toMatchObject({ from: 2, to: 6 });
    expect(loop("|:CDEF|1 GABc:|2 cBAG|]", "cBAG")).toMatchObject({ from: 12, to: 16 });
  });
  it("holds the last note for all of its own length, whatever the other voice does", () =>
    expect(loop("[V:1] C D E2|\n[V:2] C, D, E, F,|", "C D E2")).toMatchObject({ from: 0, to: 4 }));
  it("takes in the rests: a bar is a bar, however little of it sounds", () => {
    expect(loop("CDEF|Gz3|", "Gz3")).toMatchObject({ from: 4, to: 8 });
    expect(loop("CDEF|z3G|cBAG|", "z3G")).toMatchObject({ from: 4, to: 8 });
    expect(loop("CDEF|z4|cBAG|", "z4")).toMatchObject({ from: 4, to: 8 });
  });
  it("goes with its notes when something is added or taken away before them", () => {
    fc.assert(fc.property(fc.constantFrom('"Am"', "%%transpose 2\n", "", "C2 "), fc.constantFrom("CDEF", "cBAG", "K:C\n"), (added, before) => {
      const abc = read("CDEF|GABc|cBAG|FEDC|").abc;
      const chosen = notesIn(readScore(abc), abc.indexOf("cBAG"), abc.indexOf("cBAG") + 4);
      const edited = abc.replace(before, added + before);
      const there = notesIn(readScore(edited), edited.indexOf("cBAG"), edited.indexOf("cBAG") + 4);
      expect(renamed(chosen, abc, readScore(edited))).toEqual(there);
      expect(renamed(there, edited, readScore(abc))).toEqual(chosen);
    }));
    /** The ABC of what is chosen after "GABc" was, and the bar was edited. */
    const after = (bar: string) => {
      const [was, is] = [read("CDEF|GABc|cBAG|"), read(`CDEF|${bar}|cBAG|`)];
      const at = was.abc.indexOf("GABc");
      const ids = renamed(notesIn(was, at, at + 4), was.abc, is);
      return is.voices[0]!.notes.filter((n) => ids.has(n.id)).map((n) => is.abc.slice(n.span.start, n.span.end)).join(" ");
    };
    expect([after("^GABc"), after("GABd"), after("G^ABc"), after("GAB"), after('"G"GABc'), after("G2Bc")]).toEqual(["^G A B c", "G A B d", "G ^A B c", "G A B", "G A B c", "G2 B c"]);
  });
  it("is nothing for a choice of bar lines", () => expect(loop("CDEF | GABc|", " | ")).toBeNull());
});

describe("the light", () => {
  it("is on exactly the notes that are sounding, swung and slowed by fermatas too", () => {
    const wishes = fc.record({ swing: fc.constantFrom(50, 60, 66, 75), style: fc.constantFrom("jazz" as const, "waltz" as const), countIn: fc.integer({ min: 0, max: 2 }) });
    fc.assert(fc.property(wishes, fc.array(fc.constantFrom("C/D/E/F/ G2", "[CEG]2 z A", "!fermata!c2 B A", "(3CDE F2 G", "C-C D2", "[Q:1/4=90]CDEF"), { minLength: 1, maxLength: 5 }), (asked, bars) => {
      const performance = arrange(read(`|:${bars.join("|")}:|`), asked);
      for (const sound of soundsOf(performance)) {
        if (sound.id < 0) continue; // the band has no notes on the page
        expect([...headsAt(performance.heads, sound.at + 1e-6)], `at ${sound.at}`).toContain(sound.id);
      }
      expect(headsAt(performance.heads, performance.begins - 1).size).toBe(0);
      expect(headsAt(performance.heads, performance.seconds + 1).size).toBe(0);
    }), { numRuns: 200 });
  });
});
