// Twelve things that a reader who only used the tools was told wrongly, or not at all.
import { describe, expect, it } from "vitest";
import { checkScore } from "../src/score/check";
import { readScore } from "../src/score/read";
import { playSheetMusicResult } from "../src/server-logic";
import { loudnessOf } from "../src/ears/sounds";
import { ABC_GUIDES } from "../src/abc-guide";
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core";
import { STRUDEL_GUIDES } from "../src/strudel-guide";

const head = (metre = "4/4", tempo = "Q:1/4=90\n") => `X:1\nT:T\nM:${metre}\nL:1/8\n${tempo}K:C\n`;
const sheet = (abcNotation: string, style?: string) => {
  const result = playSheetMusicResult({ abcNotation, style }, readScore(abcNotation));
  return { refused: Boolean(result.isError), text: (result.content[0] as { text: string }).text };
};
const read = async (code: string) => (await validateStrudelInProcess(code, { cycles: 4, timeoutMs: 20_000 })).reading ?? "";

describe("sheet music", () => {
  it("says at what speed a tune without one is played", () => {
    expect(sheet(`${head("4/4", "")}cdefgabc'|`).text).toContain("No tempo is written, so it plays at 180 quarter notes a minute; tempo: 70 would be a lullaby's.");
    expect(sheet(`${head()}cdefgabc'|`).text).not.toContain("No tempo");
  });
  it("says who plays beside it, and why somebody does not", () => {
    const four = `${head()}"C"cdefgabc'|"G7"g8|`, bare = `${head()}cdefgabc'|g8|`, three = `${head("3/4")}"C"cdefga|"G7"g6|`;
    expect(sheet(four, "rock").text).toContain("The rock band: bass, chords and drums.");
    expect(sheet(bare, "rock").text).toContain("The rock band: drums; bass and chords play from chord symbols, and there are none.");
    expect(sheet(four, "waltz").text).toContain("The waltz band: bass and chords, no drums: waltz has drums for 3/4, not for 4/4.");
    expect(sheet(three, "reggae").text).toContain("no drums: reggae has drums for 4/4, not for 3/4.");
    expect(sheet(bare, "waltz").text).toContain("No band plays");
    expect(sheet(four).text).toContain("Beside it bass and chords, from the chord symbols.");
    expect(sheet(bare).text).not.toMatch(/band|Beside/);
  });
  it("plays a tune with a mark nobody knows, or a word too many, and says so with the line", () => {
    for (const mark of ["dolce", "legato", "rit."]) {
      const { refused, text } = sheet(`${head()}cdefgabc'|\n!${mark}!g8|`);
      expect(refused).toBe(false);
      expect(text).toContain(`Line 8: Unknown decoration "${mark}", so it is left out. A word over the staff is written as text: "^like this" before the note`);
    }
    expect(sheet(`${head()}c4 d4|\nw: one two three\n`)).toMatchObject({ refused: false, text: expect.stringContaining("Line 8: Too many words in lyric line: what is over is left out") });
  });
  it("tells of a song that is heaped under one note", () => {
    const heaped = (words: string) => checkScore(readScore(`${head()}c4 d4|e4 f4|\nw: ${words}\n`)).filter((f) => f.kind === "lyric");
    expect(heaped("月光照我窗前来")[0]?.message).toBe('bar 1 has "月光照我窗前来" under one note. In w: a space goes between syllables: each then stands under its own note.');
    expect(heaped("さくらさくら")).toHaveLength(1);
    for (const fine of ["月 光 照 我", "月光 照 我", "Donaudampfschiffahrt"]) expect(heaped(fine)).toEqual([]);
  });
});

describe("a pattern", () => {
  it("has the chords that sound, moved with their notes", async () => {
    expect(await read('chord("<C Am F G>").voicing().transpose(1)')).toContain("Chords: Db Bbm Gb Ab, one a bar.");
    expect(await read('chord("<C^7 Am7>").voicing().add(note(3))')).toContain("Chords: Ebmaj7 Cm7, one a bar.");
    expect(await read('chord("<C Am F G>").voicing().superimpose(add(note(12)))')).toContain("Chords: C Am F G, one a bar.");
  });
  it("that goes from one key to another is told so, and not as wrong notes in one of them", async () => {
    const two = 'arrange([8, stack(chord("<C Am F G>").voicing(), note("<c2 a1 f1 g1>"))], [8, stack(chord("<Eb Cm Ab Bb>").voicing(), note("<eb2 c2 ab1 bb1>"))])';
    expect(await read(two)).toContain("Keys, by the notes: C major in bars 1-8, Eb major in 9-16.");
    // One borrowed chord is no other key.
    expect(await read('chord("<Dm7 G7 C^7 A7>").voicing()')).toMatch(/^Key: /m);
  });
  it("may have a gong in it, of two tones that beat, and a recorded player that is told to loop", async () => {
    expect(await read('stack(freq("53.7").s("sine"), freq("55.3").s("sine"), note("c4 e4 g4 b4").s("triangle"))')).not.toContain("blur");
    expect(await read('note("[c2,d2]").s("sine")')).toContain("blur");
    expect(await read('note("c4 e4").s("violin").loop(1)')).toContain(".loop() on violin does nothing");
    expect(await read('s("hh*4").loop(1)')).not.toContain(".loop()");
  });
  it("may have a chord whose low end a filter has taken away, and a roll that is cut off", async () => {
    expect(await read('note("[f2,a2,c3,e3]").s("gm_pad_warm").hpf(250)')).not.toContain("blur");
    expect(await read('note("[f2,a2,c3,e3]").s("gm_pad_warm").hpf(60)')).toContain("blur");
    const roll = (usual: string) => `stack(s("bd*4, hh*16"), note("<[${usual} e4 g4 e4]!7 [c4*3 e4 g4 [~ e4 ~]]>").s("piano"))`;
    // It rolls in every bar: here the roll is cut, and nobody has slipped.
    expect(await read(roll("c4*3"))).not.toContain("in thirds");
    expect(await read(roll("c4"))).toContain("in thirds");
  });
  it("in five comes back every bar, and its drums stand on its steps", async () => {
    for (const five of ['note("e2 e2 e2 b1 d2").s("sawtooth")', 's("bd ~ sd ~ sd, hh*5")', 'note("[c3 e3]*5").s("piano")', 'note("c3 d3 e3 f3 g3 a3 b3 c4 d4 e4 f4").s("piano")']) expect(await read(five), five).toContain("It all comes back after 1 bar");
    expect(await read('setcps(160/60/7)\ns("bd ~ ~ ~ bd ~ ~, hh*7")')).toMatch(/7 steps to it, 160 a minute[^]*kick steps 1 and 5 of 7, hat all 7 steps/);
  });
  it("is never told to turn something up more than four times, and what was not measured is not called silent", async () => {
    // This one was measured as silence once, when its file was read wrongly.
    expect(loudnessOf("gm_acoustic_guitar_steel")).toBeGreaterThan(-25);
    expect(loudnessOf("nobody_has_this")).toBeNull();
    expect(await read('stack(note("g3 b3 d4 g4").s("gm_acoustic_guitar_steel"), note("g1").s("gm_electric_bass_finger"), note("d5").s("violin"))')).not.toContain("nobody will hear it");
    for (const quiet of ["conga", "guiro", "bongo", "shaker_small", "marimba"]) {
      const said = await read(`stack(s("bd*4"), s("${quiet}*8"))`);
      expect(said, quiet).toContain("nobody will hear it");
      for (const [, gain] of said.matchAll(/A gain of ([\d.]+)/g)) expect(Number(gain)).toBeLessThanOrEqual(4);
    }
  });
});

describe("the guides", () => {
  it("print the score as it can be sent", async () => {
    const [, example] = /(const \{ bars \} = await score\('duo'[^]*?\.bank\("dust"\)\))/.exec(STRUDEL_GUIDES.tips)!;
    expect(example).not.toContain("\\");
    expect(await validateStrudelInProcess(example!, { cycles: 4, timeoutMs: 20_000 })).toMatchObject({ ok: true });
  });
  it("strum the guitar as often as they write it", async () => {
    const [, example] = /(const strum = [^]*?\.clip\(1\.2\))/.exec(STRUDEL_GUIDES.patterns + STRUDEL_GUIDES.advanced)!;
    // x ~ [x x] [~ x]: four strokes of four strings.
    expect((await validateStrudelInProcess(example!, { cycles: 4, timeoutMs: 20_000 })).eventsPerCycle).toBe(16);
  });
  it("have no template whose tune and band disagree", () => {
    const templates = Object.values(ABC_GUIDES).join("\n").split(/\n(?=X:1)/).slice(1).map((t) => t.split(/\n\n|\n##/)[0]!);
    expect(templates.length).toBeGreaterThan(8);
    for (const abc of templates) expect(checkScore(readScore(abc)).map((f) => f.message), abc.slice(0, 60)).toEqual([]);
    const blues = templates.find((t) => t.includes("Easy Blues"))!, flat = readScore(blues).voices[0]!.notes.flatMap((n) => n.pitches.map((p) => p % 12));
    // A minor third and a minor seventh over G7, and a chord to be heard under it.
    for (const blue of [10, 5]) expect(flat).toContain(blue);
    expect(blues).toMatch(/gchord \S*c/);
  });
});

describe("what the second reader was told", () => {
  it("a slow waltz has three beats, as its tempo says", async () => {
    expect(await read('setcps(96/60/3)\nnote("<[c3,e3,g3] [f3,a3,c4]>").s("piano")')).toContain("96 BPM with three beats to it");
    // Where the notes tell, they are believed.
    expect(await read('setcps(96/60/3)\ns("bd*4")')).toContain("four beats");
    expect(await read('setcps(96/60/4)\nnote("<[c3,e3,g3] [f3,a3,c4]>").s("piano")')).toContain("96 BPM with four beats");
  });
  it("a note in every fourth bar is not the same every bar", async () => {
    expect(await read('note("<~ f#2 ~ ~>").s("gm_acoustic_bass")')).toMatch(/only f#2, beat 1; bar 2 of every 4/);
    expect(await read('stack(note("c3 e3 g3 e3").s("piano"), s("<cr ~ ~ ~ ~ ~ ~ ~>"))')).toMatch(/crash.*bar 1 of every 8/);
    expect(await read('note("c2").s("gm_acoustic_bass")')).toContain("same every bar");
    // Two strokes in a piece that has not come round are no rule.
    const once = await read('stack(n("<0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28>*4").scale("C:minor").s("piano"), s("<~!12 cr ~!30 cr ~!52>"))');
    expect(once).toContain("crash");
    expect(once).not.toMatch(/of every/);
  });
  it("what comes twice in a round, and goes on in the next, has not come back", async () => {
    const said = await read('const t = note("<c4 d4 e4 f4 g4 a4 b4 c5>").s("piano"), drums = s("bd hh sd hh")\narrange([4, t], [4, drums], [4, t], [4, drums])');
    expect(said).toContain("c4-c5");
    expect(said).toContain("then again from the start (64 s)");
    // Nor is it a loop of one bar where the seventeenth is another.
    expect(await read('note("<c4!16 g4!16>").s("piano")')).toMatch(/c4-g4/);
    expect(await read('note("<c4!32 g4!32>").s("piano")')).toMatch(/c4-g4/);
    expect(await read('note("c4 e4").s("piano")')).toMatch(/over 16 bars[^]*same every bar[^]*comes back after 1 bar /);
  });
});

it("a pattern that fails at a bar is read up to it, and what it threw is told as its own", async () => {
  expect(await read(`let n = 0\ns("hh*2").withHap((h) => { if (h.part.begin >= 9) throw new Error('nine is too many'); return h })`)).toMatch(/over 9 bars \([^)]*\), and there it fails: "nine is too many":/);
});
