/** The ABC guide teaches by example. Every example must read, add up, and sound as it says. */
import { describe, expect, it } from "vitest";
import { ABC_GUIDES } from "../src/abc-guide";
import { STYLE_NAMES } from "../src/music-logic";
import { arrange } from "../src/score/arrange";
import { withBand, type StyleName } from "../src/score/band";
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

  it("and a pattern whose numbers do not match it plays none, as the guide warns", () => {
    expect(heard("%%MIDI drumon\n%%MIDI drum dzz 36 0 0 90 0 0").filter((s) => s.program === 128)).toEqual([]);
  });

  // The table is what a model chooses a style by.
  const table = [...ABC_GUIDES.styles.matchAll(/^\| (\w+) +\| ([\d/ ]+?) +\| (.+?) +\| .+?\((\d+)\) +\| .+?\((\d+)\)/gm)].map(([, style, metres, drums, bass, chords]) => ({ style: style as StyleName, metres: metres!.split(" "), drums: drums !== "none", bass: Number(bass), chords: Number(chords) }));
  it("has every style in its table", () => expect(table.map((row) => row.style).toSorted()).toEqual([...STYLE_NAMES].toSorted()));

  it.each(table)("$style has the drums, bass and chords the table promises, in those metres and no others", ({ style, metres, drums, bass, chords }) => {
    for (const metre of ["2/4", "3/4", "4/4", "6/8", "9/8", "12/8", "5/4", "7/8"]) {
      const [n, d] = metre.split("/").map(Number);
      const score = withBand(readScore(`X:1\nM:${metre}\nL:1/8\nK:C\n"C"C${(n! * 8) / d!}|"G"G${(n! * 8) / d!}|\n`), style);
      const program = (band: string) => score.voices.find((v) => v.band === band)?.notes[0]?.program;
      expect([program("bass"), program("chords")], metre).toEqual([bass, chords]);
      const [first, second] = [0, 1].map((bar) => score.voices.find((v) => v.band === "drums")?.notes.filter((x) => x.bar === bar).length ?? 0);
      expect(first, metre).toBe(second);
      if (drums && metres.includes(metre)) expect(first, metre).toBeGreaterThan(0);
      else expect(first, metre).toBe(0);
    }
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

  const all = Object.values(ABC_GUIDES).join("\n");
  /** What is heard. A note's id is only its place in the text. */
  const same = (sounds: ReturnType<typeof heard>) => JSON.stringify(sounds.map(({ id: _, ...sound }) => sound));
  const PARAMS = ["", "2", "10", "40", "fcfc", "dd 36 38 90 90", "120 60 30 1"];

  it("names no directive that makes no difference", () => {
    const named = new Set([...all.matchAll(/%%MIDI ([a-z]+)/g)].map((m) => m[1]!));
    named.delete("lines"); // "your own %%MIDI lines"
    expect(named.size).toBeGreaterThanOrEqual(15);
    const drum = "%%MIDI drum dddd 36 38 36 38 90 90 90 90";
    const sounds = (...lines: string[]) => same(heard(lines.join("\n"), '"C"C D E F | "G"G A B c |'));
    const idle = [...named].filter((name) => ![[], ["%%MIDI gchordoff"], ["%%MIDI nobeataccents"], [drum], [drum, "%%MIDI drumon"], [drum, "%%MIDI drumoff"]].some((before) =>
      PARAMS.some((params) => sounds(...before, `%%MIDI ${name} ${params}`) !== sounds(...before))));
    expect(idle).toEqual([]);
  });

  it("the tune's own lines win over the style, above K: and below it", () => {
    const commands = all.match(/Your own %%MIDI lines win over the style, wherever you write them: ([^.]+)\./)![1]!.split(/,\s+/);
    expect(commands.length).toBeGreaterThanOrEqual(8);
    const rock = (above: string, below: string) => same(soundsOf(arrange(readScore(`X:1\nM:4/4\nL:1/4\n${above}K:C\n${below}"C"C D E F | "G"G A B c |\n`), { style: "rock" })));
    for (const command of commands) {
      const answers = PARAMS.map((params) => { const line = `%%MIDI ${command} ${params}\n`; return [rock(line, ""), rock("", line)]; });
      for (const [above, below] of answers) expect(above, command).toBe(below);
      expect(answers.some(([above]) => above !== rock("", "")), command).toBe(true);
    }
  });

  it("does not promise panning", () => expect(all).not.toContain("applies panning automatically"));
});
