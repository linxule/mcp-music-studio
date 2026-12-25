/**
 * ABC as people and models write it, which is not always as the standard has it.
 * What should sound here was worked out by hand, from the notation.
 */
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { prepareToolInput } from "../../src/music-logic.js";
import { arrange, type Wishes } from "../../src/score/arrange.js";
import { voice } from "../../src/score/band.js";
import { checkScore } from "../../src/score/check.js";
import { readScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";
import { signIn } from "../../src/score/unroll.js";
import { toMidi } from "../../src/sound/midi.js";

const tune = (body: string, head = "M:4/4\nL:1/4") => `X:1\n${head}\nK:C\n${body}\n`;
const play = (abc: string, wishes?: Wishes) => arrange(readScore(abc), wishes);
const sounds = (abc: string, wishes?: Wishes) => soundsOf(play(abc, wishes));
const melody = (abc: string, wishes?: Wishes) => sounds(abc, wishes).filter((s) => s.voice === 0).map((s) => s.pitch);
const says = (abc: string) => readScore(abc).problems.map((p) => p.message);
const [C, D, E, F, G, A, B, c] = [60, 62, 64, 65, 67, 69, 71, 72];

describe("a tempo", () => {
  /** Beats a minute, by the first two quarter notes. */
  const pace = (q: string, unit = "1/4") => {
    const two = sounds(`X:1\nM:4/4\nL:${unit}\n${q}\nK:C\n${unit === "1/4" ? "CD" : "C2D2"}|\n`);
    return Math.round(60 / (two[1]!.at - two[0]!.at));
  };

  it.each([
    ["Q:1/4=120", 120], ["Q:120", 120], ["Q: 100", 100], ["Q:C=100", 100], ['Q:"Swing" 90', 90], ['Q:1/4=90 "Swing"', 90], ["Q:3/8=60", 90],
    ["Q:120bpm", 120], ["Q:ca. 120", 120], ["Q:♩=120", 120], ["Q:♩.=60", 90], ["Q:♪ = 180", 90], ["Q:c=90", 90], ["Q:1/4=120-132", 120], ["Q:1/4 = ca. 72", 72], ['Q:"Lively" ♩=120', 120], ["Q:1/8 3/8=40", 80], ["Q:120 % quick", 120],
    ['Q:"Allegro"', 126], ['Q:"Allegro ma non troppo"', 126], ['Q:"Allegro moderato"', 120], ['Q:"slowly, with feeling"', 60], ['Q:"Blue"', 180], ['Q:"Allegro" 1/4=100', 100],
  ])("%s", (q, bpm) => {
    expect(pace(q)).toBe(bpm);
    expect(pace(q, "1/8")).toBe(bpm); // whatever the unit note is
  });
  it("in the tune's own unit: Q:C3=40", () => {
    expect(pace("Q:C3=40")).toBe(120); // three quarters forty times a minute
    expect(pace("Q:C3=40", "1/8")).toBe(60);
  });
  it("can change along the way, and nothing is said of it", () => {
    const abc = tune("CDEF|[Q:60]CDEF|[Q:1/4=120]CDEF|");
    expect(sounds(abc).map((s) => s.at)).toEqual([0, 1, 2, 3, 4, 7, 10, 13, 16, 17.5, 19, 20.5].map((x) => expect.closeTo(x / 3, 6)));
    expect(says(abc)).toEqual([]);
  });
  it("asked for by the tool reaches a tune with no K:", () => {
    for (const abc of ["X:1\nM:4/4\nL:1/4\nCDEF|", "CDEF|", "X:1\nL:1/4\nK:C\nCDEF|"]) {
      const prepared = prepareToolInput({ abcNotation: abc, tempo: 60 }).abcNotation!;
      expect(readScore(prepared).tempo[0]!.secondsPerWhole, abc).toBe(4);
    }
  });
});

describe("Fine and D.C.", () => {
  it.each([
    'CDE"^Fine"F|GABc"^D.C. al Fine"|]', 'CDEF"^Fine"|GABc"^D.C. al Fine"|]', 'CDE"Fine"F|"D.C. al Fine"GABc|]', 'CDEF"Fine"|GABc"D.C. al Fine"|]',
    "CDE!fine!F|GABc!D.C.alfine!|]", 'CDEF"_Fine"|"^D.C. al Fine"GABc|]',
  ])("%s", (body) => {
    const abc = tune(body);
    expect(melody(abc)).toEqual([C, D, E, F, G, A, B, c, C, D, E, F]);
    expect(play(abc).unplayed).toEqual([]);
    expect(play(abc, { style: "folk" }).voices.filter((v) => v.band && v.band !== "drums")).toEqual([]); // no chord in F or in D
  });
});

describe("words where a chord goes", () => {
  it.each(["Chorus", "Bridge", "Fine", "Dolce", "Allegro", "Coda", "Ending", "A tempo", "Gently", "Bass", "C riff", "Dance", "Em!", "Cblues"])("%s is not a chord", (words) => expect(voice(words)).toBeNull());

  it("no chord is a direction: D/C is not D.C.", () => {
    const names = JSON.parse(readFileSync(new URL("../fixtures/score/band.json", import.meta.url), "utf8")).chords as Record<string, unknown>;
    for (const root of ["A", "B", "C", "D", "Eb", "F#"]) for (const quality of Object.keys(names)) for (const bass of ["", "/C", "/C#", "/A"])
      expect(signIn(`${root}${quality}${bass}`), `${root}${quality}${bass}`).toBeNull();
    const abc = tune('"G"GBdB|"D/C"ADFA|"G/B"GBdg|"C"e4|]', "M:4/4\nL:1/4\nQ:1/4=60");
    expect(play(abc).seconds).toBeCloseTo(16, 9);
    expect(sounds(abc).filter((s) => s.id < 0 && s.at >= 4 && s.at < 4.1).map((s) => s.pitch % 12)).toEqual([0]); // the bass is on C
  });

  it("whatever a chord name is made of, its notes are notes", () => {
    const parts = ["maj", "ma", "m", "min", "MIN", "dim", "aug", "sus", "add", "omit", "no", "alt", "M", "△", "ø", "o", "2", "3", "4", "5", "6", "7", "9", "11", "13", "b5", "#9", "+", "-", "(", ")"];
    fc.assert(fc.property(fc.array(fc.constantFrom(...parts), { maxLength: 6 }), (quality) => {
      const notes = voice(`F#${quality.join("")}`)?.notes ?? [54]; // `Cb5` would be a fifth on C flat
      expect(notes.every(Number.isInteger), quality.join("")).toBe(true);
      expect([...new Set(notes)].toSorted((a, b) => a - b)).toEqual(notes);
      expect(notes[0]).toBe(54);
    }), { numRuns: 3000 });
  });

  it("play nothing, leave the last chord ringing, and are mentioned", () => {
    const abc = tune('"G"GABG|"Chorus"GABG|');
    const band = play(abc, { style: "classical" }).voices.filter((v) => v.band === "chords").flatMap((v) => v.notes);
    expect(band.every((n) => n.pitches.every((p) => [G, B, D].some((x) => (p - x) % 12 === 0)))).toBe(true);
    expect(band.some((n) => n.start > 1)).toBe(true);
    expect(play(abc).unplayed).toEqual(['"Chorus"']);
    expect(play(tune('"N.C."GABG|')).unplayed).toEqual([]);
  });

  const [MAJ7, DOM7, MIN7, DIM7, HALF] = [[0, 4, 7, 11], [0, 4, 7, 10], [0, 3, 7, 10], [0, 3, 6, 9], [0, 3, 6, 10]];
  it.each([
    ["maj7", MAJ7], ["ma7", MAJ7], ["Ma7", MAJ7], ["M7", MAJ7], ["Maj7", MAJ7], ["△7", MAJ7], ["△", MAJ7], ["Δ", MAJ7], ["^7", MAJ7], ["7", DOM7], ["dom7", DOM7], ["m7", MIN7], ["mi7", MIN7], ["min7", MIN7], ["-7", MIN7],
    ["dim7", DIM7], ["o7", DIM7], ["º7", DIM7], ["°7", DIM7], ["ø7", HALF], ["h7", HALF], ["m7b5", HALF], ["o", [0, 3, 6]], ["madd9", [0, 3, 7, 14]], ["mma7", [0, 3, 7, 11]], ["m(maj7)", [0, 3, 7, 11]], ["minor", [0, 3, 7]], ["MAJ7", MAJ7], ["MIN7", MIN7], ["Min7", MIN7], ["j7", MAJ7], ["7susadd3", [0, 4, 5, 7, 10]], ["sus(add3)", [0, 4, 5, 7]], ["9no5", [0, 4, 10, 14]], ["7no3", [0, 7, 10]], ["major", [0, 4, 7]],
  ])("C%s", (quality, tones) => expect(voice(`C${quality}`)!.notes.map((n) => n - 48)).toEqual(tones));
});

describe("drums", () => {
  const kit = "%%MIDI channel 10\nC,,D,C,,D,|";
  it.each([["", 0], ["%%transpose 2\n", 0], ["", 5]])("stay the drums they are when the tune is moved (%j, %i)", (line, midi) => {
    const abc = `X:1\n${line}M:4/4\nL:1/4\nK:C\nV:1\nCDEF|\nV:2\n${midi ? `%%MIDI transpose ${midi}\n` : ""}${kit}\n`;
    const drums = sounds(abc, { instrument: 40, override: true }).filter((s) => s.program === 128);
    expect(drums.map((s) => s.pitch)).toEqual([36, 50, 36, 50]);
    expect(melody(abc)[0]).toBe(line ? 62 : 60);
  });
});

describe("drum maps", () => {
  const heard = (lines: string, notes = "g^gC,[gC,]") => sounds(tune(`${lines && `${lines}\n`}%%MIDI channel 10\n${notes}|`)).map((s) => s.pitch);
  it.each([
    ["%%MIDI drummap g 42\n%%MIDI drummap ^g 46\n%%MIDI drummap C, 36", [42, 46, 36, 36, 42]],
    ["%%percmap g 42 x\n%%percmap ^g open-hi-hat x\n%%percmap C, acoustic-bass-drum", [42, 46, 35, 35, 42]],
    ["", [79, 80, 48, 48, 80]], // General MIDI's own keys; the sharp lasts to the end of the bar
  ])("%j", (lines, keys) => expect(heard(lines)).toEqual(keys));
  it("say so when there is no such drum, and leave other instruments alone", () => {
    expect(says(tune("%%percmap g big-gong x\ngggg|"))).toEqual(['%%percmap: there is no drum called "big-gong".']);
    expect(melody(tune("%%MIDI drummap g 42\ng4|"))).toEqual([79]);
  });
});

describe("the rest", () => {
  it("a hairpin closed on the bar line ends on the note before it", () => {
    const loud = (body: string) => play(tune(body)).voices[0]!.loudness;
    expect(loud("!p!!<(!CDEF!<)!|!f!G4|")).toEqual(loud("!p!!<(!CDE!<)!F|!f!G4|"));
    expect(checkScore(readScore(tune("!p!!<(!CDEF!<)!|!f!G4|")))).toEqual([]);
    expect(play(tune("!p!!<(!CDEF!<)!|!f!G4|")).unplayed).toEqual([]);
  });
  it("a hairpin may begin and end on one note: a long note swells, and the last one fades", () => {
    /** At the beginning of each bar and of the end: a bar lasts four thirds of a second at the pace of a tune without one. */
    const bars = (body: string) => { const curve = play(tune(body)).voices[0]!.loudness; return Array.from({ length: body.split("|").length }, (_, bar) => curve.findLast(([at]) => at <= (bar * 4) / 3 + 0.005)![1]); };
    const both = "!p!A4|!<(!A4!<)!|!>(!A4!>)!|A4|";
    expect(checkScore(readScore(tune(both)))).toEqual([]);
    expect(bars(both)).toEqual([-16, -16, -10, -16, -16]);
    // One that is still open ends before the note's own.
    expect(checkScore(readScore(tune("!p!A4|!<(!CDEF|!<)!!>(!G4!>)!|A4|")))).toEqual([]);
    expect(bars("!p!A4|!<(!CDEF|!<)!!>(!G4!>)!|A4|")).toEqual([-16, -16, -10, -16, -16]);
    expect(checkScore(readScore(tune("!<(!CDEF|G4!>)!!>)!|A4|"))).map(({ message }) => message)).toEqual(["bar 2 ends a hairpin that never began."]);
  });

  it("a pipe tune sounds as it is written, in tune with its band", () => {
    for (const key of ["HP", "Hp"]) expect(melody(`X:1\nM:4/4\nL:1/4\nK:${key}\nA{gf}ceg|`).filter((p) => p % 1)).toEqual([]);
    expect(melody("X:1\nM:4/4\nL:1/4\nK:HP\nAcef|")).toEqual([69, 73, 76, 78]);
    expect(melody("X:1\nM:4/4\nL:1/4\nK:C\n^/cd^c=c|")).toEqual([72.5, 74, 73, 72]); // a real quarter-tone is left alone
  });

  it("a tune with no metre is counted in the one its bars are", () => {
    const abc = (m: string, body: string) => `X:1\n${m}L:1/4\nK:C\n${body}\n`;
    for (const [m, body] of [["4/4", '"C"cdef|"G"gfed|"C"c4|'], ["3/4", '"C"cde|"G"gfe|"C"c3|'], ["2/4", 'c|"C"cd|"G"gf|"C"c|']] as const) {
      expect(sounds(abc("", body), { style: "rock", swing: 60 })).toEqual(sounds(abc(`M:${m}\n`, body), { style: "rock", swing: 60 }).map((s) => expect.objectContaining({ at: s.at, pitch: s.pitch, program: s.program })));
      expect(readScore(abc("", body)).problems).toEqual([]);
    }
    expect(checkScore(readScore(abc("", "cdef|gfed|cde|cdef|cdef|"))).map((f) => f.bar)).toEqual([2]);
    for (const free of [abc("", "cdef|gf|cdefg|"), abc("M:none\n", "cdef|gfed|")]) expect(readScore(free).voices[0]!.bars[0]!.meter).toBeNull();
  });

  it("the piece lasts as long as it is written, rests at the end and all", () => {
    for (const [body, seconds] of [["CDEF|Gz3|", 8], ["CDEF|z4|z4|", 12], ["z4|C2 z2|", 8]] as const)
      expect(play(tune(body, "M:4/4\nL:1/4\nQ:1/4=60")).seconds, body).toBeCloseTo(seconds, 9);
  });

  it("a drum that is not in the kit is pointed out", () => {
    expect(checkScore(readScore(tune("%%MIDI channel 10\nC,,D,|C,,,D,|"))).filter((f) => f.kind === "drum").map((f) => f.message)).toEqual(["bar 2 has a drum that is not in the kit (key 24; it goes from 28 to 87), so it is silent."]);
    expect(checkScore(readScore(tune("C,,,C,,,|"))).filter((f) => f.kind === "drum")).toEqual([]); // on a piano it is only low
  });

  it("L:1 is a whole note", () => {
    expect(readScore("X:1\nM:4/4\nL:1\nK:C\nC|\n")).toMatchObject({ problems: [], voices: [{ notes: [{ dur: { n: 1n, d: 1n } }] }] });
  });

  it("two and three lines in one voice share its bars, whatever the voice is called", () => {
    for (const id of ["1", "Tenor", "T1", "solo"]) {
      const score = readScore(`X:1\nM:4/4\nL:1/4\nK:C\nV:${id}\nCDEF|CDEF&E4&G4|c4|CDEF&A4|\n`);
      expect(score.voices.map((v) => [v.over, v.bars.length])).toEqual([[null, 4], [0, 4], [0, 4]]);
      expect(score.voices[1]!.notes.filter((n) => n.pitches.length).map((n) => n.bar)).toEqual([1, 3]);
      expect(checkScore(score)).toEqual([]);
    }
  });

  it("a slide is in the MIDI file: the bend reaches the next note, and goes back for it", () => {
    const bytes = [...toMidi(play(tune("!~(!c2!~)!g2|"))).file];
    const bends = bytes.flatMap((b, i) => (b === 0xe1 ? [((bytes[i + 1]! | (bytes[i + 2]! << 7)) - 0x2000) / 0x1fff * 24] : []));
    expect(Math.max(...bends)).toBeCloseTo(7, 2);
    expect(bends.at(-1)).toBe(0);
    expect(bends.slice(0, -1)).toEqual(bends.slice(0, -1).toSorted((a, b) => a - b));
    expect(bytes.join().includes([0xb1, 101, 0, 0, 0xb1, 100, 0, 0, 0xb1, 6, 24].join())).toBe(true); // the range they are told in
    expect([...toMidi(play(tune("CDEF|"))).file].includes(0xe1)).toBe(false);
  });
});
