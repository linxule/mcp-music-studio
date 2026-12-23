/** The ABC guide teaches by example. Every example must read, add up, and sound as it says. */
import { describe, expect, it } from "vitest";
import { ABC_GUIDES } from "../src/abc-guide";
import { arrange } from "../src/score/arrange";
import { checkScore } from "../src/score/check";
import { readScore } from "../src/score/read";
import { soundsOf } from "../src/score/sounds";

/** From an X: line to the next blank line or heading. */
const tunes = Object.entries(ABC_GUIDES).flatMap(([topic, text]) =>
  [...text.matchAll(/^X:.*\n(?:(?!#).+\n?)*/gm)].map((m, i) => [`${topic} ${i + 1}`, m[0]] as const));
const heard = (directives: string, body = "C D E F |") =>
  soundsOf(arrange(readScore(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n${directives && `${directives}\n`}${body}\n`)));

describe("the ABC guide's examples", () => {
  it("are found", () => {
    expect(tunes.length).toBeGreaterThanOrEqual(8);
    expect(tunes.some(([name]) => name.startsWith("genres"))).toBe(true);
  });

  it.each(tunes)("%s reads without a fault, and every bar adds up", (_name, abc) => {
    const score = readScore(abc);
    expect(score.problems).toEqual([]);
    expect(checkScore(score).map((f) => f.message)).toEqual([]);
  });

  const drums = [...new Set(Object.values(ABC_GUIDES).flatMap((text) => text.match(/^%%MIDI drum [dz][dz\d/]* [\d ]+$/gm) ?? []))];
  it("has its drum recipes", () => expect(drums.length).toBeGreaterThanOrEqual(8));

  it.each(drums)("%s plays the drums it names, as loud as it says", (directive) => {
    const [pattern, ...numbers] = directive.replace("%%MIDI drum ", "").split(/\s+/);
    const count = pattern!.split("d").length - 1;
    const hits = heard(`%%MIDI drumon\n${directive}`).filter((s) => s.program === 128);
    expect(hits.map((s) => s.pitch)).toEqual(numbers.slice(0, count).map(Number));
    expect(hits.map((s) => Math.round(s.gain * 96))).toEqual(numbers.slice(count).map(Number));
  });

  it("%%MIDI beat gives the accents it says", () => {
    const example = ABC_GUIDES["midi-directives"].match(/^%%MIDI beat \d+ \d+ \d+ \d+$/m)![0];
    const [first, strong, weak] = example.replace("%%MIDI beat ", "").split(/\s+/).map(Number);
    expect(heard(example, "C/ D/ E/ F/ G/ A/ B/ c/ |").map((s) => Math.round(s.gain * 96))).toEqual([first, weak, strong, weak, strong, weak, strong, weak]);
  });

  it("the octave table is right", () => {
    const row = ABC_GUIDES["abc-syntax"].match(/^C D E F G A B\s+%.*$/m)![0];
    expect(row).toContain("C4, MIDI 60");
    expect(heard("", `${row.split("%")[0]} c |`).map((s) => s.pitch)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
  });

  it("does not teach what does not exist", () => {
    const all = Object.values(ABC_GUIDES).join("\n");
    expect(all).not.toMatch(/^\s*%%MIDI\s+drumintro\b/im); // it is the drumIntro parameter
    expect(all).not.toContain("applies panning automatically");
  });
});
