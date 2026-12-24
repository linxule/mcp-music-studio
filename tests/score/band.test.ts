import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STYLES, chordTones, voice, withBand, type StyleName } from "../../src/score/band.js";
import { add, compare, equal, ratio, sub, toNumber } from "../../src/score/ratio.js";
import { readScore } from "../../src/score/read.js";
import { swing } from "../../src/score/swing.js";
import { played } from "../../src/score/unroll.js";

// What abcjs 6.7.3 played, recorded before it was retired.
const reference = JSON.parse(readFileSync(new URL("../fixtures/score/band.json", import.meta.url), "utf8")) as {
  cases: { name: string; abc: string; events: [number, number, number, number, number][] }[];
  chords: Record<string, number[]>;
};
const band = (abc: string, style?: StyleName) => withBand(readScore(abc), style).voices.filter((v) => v.band);
const events = (abc: string, style?: StyleName) => band(abc, style).flatMap((v) => v.notes.flatMap((n) => n.pitches.map((p) => [toNumber(n.at), p, n.volume!, n.program])));
const tune = (metre: string, body: string) => `X:1\nM:${metre}\nL:1/8\nK:C\n${body}\n`;

describe("plain backing, against abcjs", () => {
  it.each(reference.cases.filter((c) => c.name !== "drums over two bars").map((c) => [c.name, c] as const))("%s: the same notes, times, volumes and instruments", (_name, { abc, events: theirs }) => {
    const line = (e: readonly number[]) => [e[0]!.toFixed(4), ...e.slice(1)].join(" ");
    expect(events(abc).map(line).sort()).toEqual(theirs.map(([at, pitch, , volume, program]) => line([at, pitch, volume, program])).sort());
  });

  // It starts a two-bar drum pattern again in every bar, on top of itself.
  it("plays a two-bar drum pattern over two bars", () => {
    const { abc } = reference.cases.find((c) => c.name === "drums over two bars")!;
    expect(events(abc).map((e) => e.slice(0, 3))).toEqual([[0, 36, 90], [0.5, 38, 80], [1, 36, 70], [1.5, 38, 60], [2, 36, 90], [2.5, 38, 80], [3, 36, 70], [3.5, 38, 60]]);
  });
});

describe("chord names", () => {
  // Where we differ on purpose: an eleventh with a major seventh in a minor chord, a diminished chord
  // without its fifth, extensions nobody asked for, and names that read as another root (`C#5`).
  const OURS = new Set(["-13", "m13", "-9+7", "-11", "m11", "dim7(b13)", "°7(b13)", "˚7(b13)", "Δ", "∆", "7#11", "7(#11)", "13#11", "13(#11)", "maj13", "Δ13",
    "#4", "b5", "#5", "b6", "7Msus#4", "maj7sus#4"]);

  it("are read as abcjs read them", () => {
    const different = Object.entries(reference.chords).filter(([name, tones]) => voice(`C${name}`)?.notes.map((n) => n - 48).join() !== tones.join()).map(([name]) => name);
    expect(new Set(different)).toEqual(OURS);
  });

  it.each([["m11", [0, 3, 7, 10, 14, 17]], ["dim7", [0, 3, 6, 9]], ["7b9", [0, 4, 7, 10, 13]], ["6/9", [0, 4, 7, 9, 14]], ["maj9", [0, 4, 7, 11, 14]], ["", [0, 4, 7]], ["7alt", [0, 4, 7, 10]]])(
    "%s", (quality, tones) => { expect(chordTones(quality)).toEqual(tones); });

  it("take a bass note after a slash, and not the nine of a six-nine", () => {
    expect(voice("C/E")).toEqual({ root: 40, fifth: 40, notes: [48, 52, 55] });
    expect(voice("C6/9")!.root).toBe(36);
    expect(voice("rit.")).toBeNull();
  });
});

describe("the band", () => {
  const styles = Object.keys(STYLES) as StyleName[];
  const METRES = ["4/4", "3/4", "6/8", "2/4", "12/8", "9/8", "2/2", "5/4", "7/8"];
  const bar = (metre: string, chord: string) => { const [n, d] = metre.split("/").map(Number); return `"${chord}"C${(n! * 8) / d!}`; };

  it.each(styles.flatMap((style) => METRES.map((metre) => [style, metre] as const)))("%s in %s plays through to the end of the bar", (style, metre) => {
    const abc = tune(metre, `${bar(metre, "C")}|${bar(metre, "G7")}|`);
    const [n, d] = metre.split("/").map(Number);
    const length = n! / d!;
    const parts = band(abc, style).filter((v) => v.band !== "drums");
    expect(parts.map((v) => v.band)).toEqual(["bass", "chords"]);
    // Something is still sounding, or starts, in the second half of each bar.
    for (const k of [0, 1])
      expect(parts.some((v) => v.notes.some((x) => { const end = toNumber(add(x.at, x.dur)); return end > (k + 0.5) * length + 1e-9 && toNumber(x.at) < (k + 1) * length; })), `bar ${k + 1}`).toBe(true);
  });

  const chart = fc.record({
    style: fc.option(fc.constantFrom(...styles), { nil: undefined }),
    metre: fc.constantFrom("4/4", "3/4", "6/8", "2/4", "12/8"),
    chords: fc.array(fc.tuple(fc.constantFrom("C", "Am7", "F", "G7", "Bdim", "Eb/G", "N.C."), fc.integer({ min: 1, max: 3 })), { minLength: 1, maxLength: 4 }),
    /** The last bar, if it is not a full one. */
    short: fc.integer({ min: 0, max: 3 }),
  });
  const write = ({ metre, chords, short }: { metre: string; chords: [string, number][]; short: number }) => {
    const [n, d] = metre.split("/").map(Number);
    const units = (n! * 8) / d!;
    let left = units;
    const body = chords.flatMap(([name, length], i) => { const take = i === chords.length - 1 ? left : Math.min(length, left); left -= take; return take > 0 ? [`"${name}"C${take}`] : []; }).join("");
    return tune(metre, `${body}|D${units}|${short ? `E${short}|` : ""}`);
  };

  it("sounds every chord that is written, as soon as it is written, and nothing after N.C.", () => {
    fc.assert(fc.property(chart, (c) => {
      const score = readScore(write(c));
      const parts = withBand(score, c.style).voices.filter((v) => v.band && v.band !== "drums");
      const written = score.voices[0]!.notes.filter((n) => n.chord).filter((n, i, all) => n.chord !== all[i - 1]?.chord);
      written.forEach((note, i) => {
        const until = written[i + 1]?.at ?? ratio(100);
        const here = (kind: string) => parts.find((v) => v.band === kind)?.notes.filter((n) => compare(n.at, note.at) >= 0 && compare(n.at, until) < 0) ?? [];
        const chord = voice(note.chord!);
        if (!chord) return expect([...here("bass"), ...here("chords")]).toEqual([]);
        expect(here("chords").some((n) => n.pitches.join() === chord.notes.join())).toBe(true);
        const before = i > 0 ? voice(written[i - 1]!.chord!) : chord;
        if (before?.root !== chord.root) expect(here("bass").some((n) => equal(n.at, note.at) && n.pitches[0] === chord.root)).toBe(true);
      });
    }), { numRuns: 800 });
  });

  it("stays inside its bars, and leaves what is written alone", () => {
    fc.assert(fc.property(chart, (c) => {
      const score = readScore(write(c));
      const whole = withBand(score, c.style);
      expect(whole.voices.slice(0, score.voices.length)).toEqual(score.voices);
      for (const { bars, notes } of whole.voices.slice(score.voices.length))
        for (const n of notes) {
          const b = bars[n.bar]!;
          expect(compare(n.at, b.at) >= 0 && compare(add(n.at, n.dur), add(b.at, b.length)) <= 0).toBe(true);
          expect(n.id).toBe(-1);
        }
    }), { numRuns: 400 });
  });

  it("waits for the first full bar, stops when told, and repeats with the tune", () => {
    expect(events(tune("4/4", '"G7"G2|"C"C8|'), "rock").every((e) => e[0]! >= 0.25)).toBe(true);
    const stopping = events(tune("4/4", '"C"C8|\n%%MIDI gchordoff\n%%MIDI drumoff\nC8|\n%%MIDI gchordon\nC8|'), "rock").map((e) => Math.floor(e[0]!));
    expect(new Set(stopping)).toEqual(new Set([0, 2]));
    const twice = played(withBand(readScore(tune("4/4", '|:"C"C8:|')))).voices.filter((_, i) => i > 0);
    expect(twice.map((v) => new Set(v.notes.map((n) => Math.floor(toNumber(n.at)))).size)).toEqual([2, 2]);
  });

  it("lets the tune's own directives overrule the style", () => {
    const programs = (style?: StyleName) => band(tune("4/4", '%%MIDI chordprog 10\n"C"C8|'), style).map((v) => [v.band, v.notes[0]!.program]);
    expect(programs("rock")).toEqual([["bass", 33], ["chords", 10], ["drums", 128]]);
  });

  it("spreads a written pattern over the whole bar", () => {
    expect(events(tune("4/4", '%%MIDI gchord fzcz\n"C"C8|')).map((e) => e[0])).toEqual([0, 0.5, 0.5, 0.5]);
    expect(events(tune("3/4", '%%MIDI gchord fcc\n"C"C6|')).map((e) => e[0])).toEqual([0, 0.25, 0.25, 0.25, 0.5, 0.5, 0.5]);
  });
});

describe("swing", () => {
  const starts = (abc: string, percent: number) => swing(readScore(abc), percent).voices[0]!.notes.map((n) => Number((toNumber(n.at) * 8).toFixed(4)));

  it("makes the second eighth late, and leaves triplets and sixteenths alone", () => {
    expect(starts(tune("4/4", "CDEF GABc|"), 75)).toEqual([0, 1.5, 2, 3.5, 4, 5.5, 6, 7.5]);
    expect(starts(tune("4/4", "(3CDE C/D/E/F/ G4|"), 75)).toEqual([0, 0.6667, 1.3333, 2, 2.5, 3, 3.5, 4]);
    expect(starts(tune("4/4", "CDEF|"), 50)).toEqual([0, 1, 2, 3]);
  });

  it("swings sixteenths in x/8, and counts a pickup back from the bar line", () => {
    expect(starts(tune("6/8", "C/D/E2 C3|"), 75)).toEqual([0, 0.75, 1, 3]);
    expect(starts(tune("4/4", "C|DEFG ABcd|"), 75)).toEqual([0.5, 1, 2.5, 3, 4.5, 5, 6.5, 7, 8.5]);
  });

  it("never changes how long a voice lasts, or the order of its notes", () => {
    const rhythm = fc.array(fc.constantFrom("C", "D2", "z", "E/F/", "(3GAB", "c3/d/", "[CE]", "G4"), { minLength: 1, maxLength: 16 });
    fc.assert(fc.property(rhythm, fc.integer({ min: 40, max: 90 }), fc.constantFrom("4/4", "6/8", "3/4"), (notes, percent, metre) => {
      const straight = readScore(tune(metre, `${notes.join(" ")}|`)).voices[0]!.notes;
      const swung = swing(readScore(tune(metre, `${notes.join(" ")}|`)), percent).voices[0]!.notes;
      for (let i = 1; i < swung.length; i++) expect(equal(add(swung[i - 1]!.at, swung[i - 1]!.dur), swung[i]!.at)).toBe(true);
      const end = (list: typeof swung) => add(list.at(-1)!.at, list.at(-1)!.dur);
      expect(equal(end(swung), end(straight))).toBe(true);
      expect(swung.every((n) => sub(n.dur, n.dur).n === 0n && n.dur.n > 0n)).toBe(true);
    }), { numRuns: 500 });
  });
});
