import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { arrange } from "../../src/score/arrange.js";
import { checkScore } from "../../src/score/check.js";
import { perform } from "../../src/score/perform.js";
import { drawScore, readScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";

// A score arrives in a link from a stranger, and this reader runs in the server
// as well as the page. The parser can evaluate script written in the score; the
// payload below only sets a flag, and the flag must stay down.
const flag = globalThis as { __scoreRan?: number };
const payload = "globalThis.__scoreRan=(globalThis.__scoreRan||0)+1";
afterEach(() => { delete flag.__scoreRan; });

describe("a hostile score", () => {
  it.each([
    ["written plainly", `%%beginjs\n${payload}\n%%endjs\n`],
    ["as an information line", `I:beginjs\n${payload}\nI:endjs\n`],
    ["after changing the directive prefix", `%%ss-pref %!\n%!beginjs\n${payload}\n%!endjs\n`],
    ["with odd spacing", `%%  beginjs  \n${payload}\n%%  endjs\n`],
    ["never closed", `%%beginjs\n${payload}\n`],
  ])("runs nothing: script %s", (_how, block) => {
    readScore(`X:1\nT:t\n${block}K:C\nCDEF|\n`);
    readScore(`${block}X:1\nT:t\nK:C\nCDEF|\n`);
    readScore(`X:1\nT:t\nK:C\nCD|\n${block}EF|\n`);
    expect(flag.__scoreRan).toBeUndefined();
  });

  it("runs nothing whatever the prefix, block name, case and place", () => {
    fc.assert(fc.property(
      fc.constantFrom("%%", "%!", "I:", "% %", "%%%"), fc.constantFrom("beginjs", "BeginJS", "beginjs ", "beginps", "beginsvg", "beginml"),
      fc.constantFrom("", "%%ss-pref %!\n", "%%ss-pref !%\n", "I:ss-pref %!\n"), fc.boolean(),
      (prefix, name, change, inBody) => {
        const block = `${change}${prefix}${name}\n${payload}\n${prefix}${name.replace(/begin/i, "end")}\n`;
        readScore(inBody ? `X:1\nK:C\nC|\n${block}D|\n` : `X:1\n${block}K:C\nCD|\n`);
        return flag.__scoreRan === undefined;
      },
    ), { numRuns: 400 });
  });

  it("still reads text blocks and the music around a removed one", () => {
    const score = readScore(`X:1\nK:C\n%%begintext\nhello\n%%endtext\nCD|\n%%beginjs\n${payload}\n%%endjs\nEF|\n`);
    expect(score.voices[0]!.notes.map((n) => n.pitches[0])).toEqual([60, 62, 64, 65]);
  });

  it.each(["C/0", "[CE]/0", "z/0", "C2/0"])("answers a length of %s with a problem, not a crash or a hang", (note) => {
    const score = readScore(`X:1\nK:C\n${note} D|\n`);
    expect(score.problems.length).toBeGreaterThan(0);
  });
});

// Found by reading some 100,000 scores made of random pieces of ABC, each under a time limit.
describe("a broken score", () => {
  const read = (abc: string) => { const { score, page } = drawScore(abc, 400); return { notes: score.voices.map((v) => v.notes.length), says: score.problems.map((p) => p.message).join(" "), page }; };

  it("comes back", () => {
    for (const abc of ["A/0.", "A/0", "X:1\nK:C\n[K:G]d|\n%%transpose 2\nd|\n", "X:1\nK:C\nCDEF|\nK:G\n%%transpose 2\nGABc|\n"]) read(abc);
    expect(read("X:1\nK:C\n[K:G]d|\n%%transpose 2\nd|\n").says).toMatch(/belongs in the header/);
  });

  it("cannot make the engine search for a pattern that never ends", () => {
    const [pattern, long] = ["(a+)+$", `${"a".repeat(60)}b`];
    for (const word of ["select", "tune", "voice"])
      for (const before of [`%%${word} ${pattern}\n`, `I:${word} ${pattern}\n`, `  %%${word} ${pattern}\n%%scale 1\n%%end\n`, `%%${word} ((a*)*)*b\n`]) {
        const start = performance.now();
        readScore(`${before}X:1\nT:${long}\nK:C\nV:${long} name="${long}"\nCDEF|\n`);
        readScore(`X:1\nT:${long}\n${before}K:C\nV:1 name="${long}"\nCDEF|\n`);
        expect(performance.now() - start, before).toBeLessThan(500);
      }
  });

  it("is refused, and quickly, if it asks for more music than anyone writes", () => {
    // The last two are small on the page: 99 times through 8,000 notes, and through 500 short sections.
    for (const abc of ["Z99999999|", "Z9999|".repeat(5000), "C|".repeat(12_000), `|:${"CDEF".repeat(2000)}|[1-99 C4:|]`, "|:C|[1-99 C4:|]\n".repeat(500), `|:${"Z99|".repeat(20)}|[1-99 C4:|]`]) {
      const start = performance.now();
      const { voices, problems } = readScore(`X:1\nL:1/8\nM:4/4\nK:C\n${abc}\n`);
      expect(problems.map((p) => p.message).join()).toMatch(/more than 5,000 bars or 50,000 notes with its repeats/);
      expect(voices).toEqual([]); // nothing to start on, for anyone who does not read the problem
      expect(performance.now() - start, abc.slice(0, 30)).toBeLessThan(2000);
    }
    expect(soundsOf(perform(readScore("X:1\nL:1/4\nQ:1/4=60\nK:C\n!trill!C99999999|!//!D99999999|\n"))).length).toBeLessThan(2000);
    expect(readScore(`X:1\nK:C\n${")".repeat(20_000)}\n`).problems.length).toBeLessThanOrEqual(101);
  });

  // Steps that search the whole tune for every bar took 17 seconds for the third of these.
  it.each(["C8|", "~C", "|:CDEF GABc|1 c8:|2 C8||\n", '"C"C4"G7"G4|\n%%MIDI program 3\n', "%%MIDI gchord fz\n%%MIDI drum d 36 90\nC8|\n", "!D.C.!|C8", "C-", "{gab}C", "[Q:1/4=90]C8|", "!p!C", "HC", "!trill!C8|", "HC[Q:1/4=90]", "!f!HC!p!TC", "|:[Q:1/4=90]C[Q:1/4=80]D:|", "|:C|1 D:|2 E|]"])(
    "is read, checked and played in a moment, however long: %s", (piece) => {
      const start = performance.now();
      const score = readScore(`X:1\nM:4/4\nL:1/8\nK:C\n${piece.repeat(piece.length < 8 ? 9000 : 2400)}\n`);
      checkScore(score);
      soundsOf(arrange(score, { style: "rock", swing: 60, countIn: 1 }));
      expect(performance.now() - start).toBeLessThan(3000); // a few hundred milliseconds, usually
    }, 60_000);

  it("keeps its music when a tuplet is never finished, in one voice or two", () => {
    expect(read("X:1\nL:1/8\nK:C\nV:1\n(3CD|\nV:2\nCDEF|\n").notes).toEqual([2, 4]);
    expect(read("X:1\nL:1/8\nK:C\n(5::3AB&B|\n").notes).toEqual([2, 1]);
    expect(read("X:1\nL:1/8\nK:C\nV:1\n(3AGZ4\nV:2\nB|\n").notes[1]).toBe(1);
  });

  it("can be transposed even if its key names no key", () => {
    for (const key of ["", "perc", "clef=bass"]) expect(readScore(`X:1\n%%transpose 3\nK:${key}\nC|\n`).voices[0]!.notes[0]!.pitches[0]! % 12).toBe(3);
  });

  it("is drawn without its slurs if one of them cannot be placed", () => {
    const { page, says } = read("X:1\nL:1/4\nK:C\n(B\n|2|\n");
    expect(says).toMatch(/without its slurs/);
    expect(page.join("").match(/<rect class="n/g)).toHaveLength(1);
  });
});
