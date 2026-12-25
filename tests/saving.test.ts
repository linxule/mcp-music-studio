// What Save gives. The sound itself is measured in a real browser, by scripts/verify-keep.mjs.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { howMuch, savingWith, told } from "../src/pattern/saving";
import { loopOf, roundOf } from "../src/strudel/count";
import { lengthOf } from "../src/strudel/length";
import type { Piece } from "../src/strudel/engine";
import { run } from "./helpers/lanes";

const much = async (code: string, cps = 0.5) => howMuch((await run(code)).reading, cps);
const [A, B, HATS] = ['note("c3 e3 g3 c4").s("piano")', 'note("f3 a3 c4 f4").s("piano")', 's("hh*8").degradeBy(.3).gain(rand.range(.3, .6))'];

describe("how much is saved", () => {
  it("is a short loop, round and round until it is worth having", async () => {
    expect(await much('s("bd*4")')).toEqual({ cycles: 16, loop: 1, whole: 1 });
    expect(await much('note("<c3 e3 g3 b3>")')).toEqual({ cycles: 16, loop: 4, whole: 4 });
    expect(await much('note("<c3 e3 g3>")')).toEqual({ cycles: 18, loop: 3, whole: 3 });
  });
  it("is whole rounds, also where they must stay under the size a host takes", async () => {
    const { cycles, loop } = await much('note("<c3 e3 g3>")', 0.03);
    expect([cycles, loop]).toEqual([12, 3]);
  });
  // It was sixteen bars for every piece longer than 32, and never more than 118 seconds.
  it("is all of a song, however long its parts are, and also when chance is in it", async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 120 }), fc.integer({ min: 1, max: 80 }), async (a, b) => {
      const all = a + b, rounds = Math.ceil(16 / all), song = `arrange([${a}, ${A}], [${b}, ${B}])`;
      expect(await much(song, 0.5)).toEqual({ cycles: rounds * all, loop: all, whole: all });
      expect(await much(`stack(${song}, ${HATS})`, 0.5)).toEqual({ cycles: rounds * all, loop: null, whole: all });
    }), { numRuns: 25, examples: [[1, 1], [30, 3], [32, 8], [80, 16], [120, 80]] });
  });
  it("is all of what comes in and goes by masks, and of voices that seldom meet", async () => {
    expect(await much(`stack(${A}.mask("<1!40 0!8>"), s("bd*4").mask("<0!8 1!40>"), ${HATS})`)).toEqual({ cycles: 48, loop: null, whole: 48 });
    expect(await much('stack(note("<c d e f g a b>"), s("<bd sd hh cp oh>"), note("<c2 d2 e2 f2>"))')).toEqual({ cycles: 140, loop: 140, whole: 140 });
  });
  // Found by another reader of the code: only the notes were compared, and one voice of chance hid what all the others do.
  it.each([
    ["a filter that opens for forty bars", `${A}.lpf(sine.range(200, 4000).slow(40))`, 40, 40],
    ["twenty recordings of one sound", `s("bd").n("<${Array.from({ length: 20 }, (_, n) => n).join(" ")}>")`, 20, 20],
    ["a tempo that changes over twenty", 'note("c4").s("piano").cps(sequence(0.5, 1).slow(20))', 20, 20],
    ["a turn every forty bars, at any loudness", `${A}.every(40, x => x.rev()).gain(rand)`, 40, null],
    ["two parts through a filter of chance", 'arrange([20, note("c4")], [20, note("e4")]).s("piano").lpf(rand.range(200, 2000))', 40, null],
    ["parts that are all chance", 'arrange([24, s("hh*4?")], [16, s("cp*2?")])', 40, null],
    ["lines of different lengths", '$: note("<c d e f g a b>").s("piano")\n$: s("<bd sd hh>")\n$: s("cp?")', 21, null],
    ["what filter and pan do at their own pace, once", 'note("<c3 e3 g3 b3 d3 f3>*2").s("piano").lpf(sine.range(200, 4000).slow(9)).pan(sine.slow(32))', 33, null],
    ["a song once, though a line in it has something else each time", 'stack(arrange([20, note("<c3 e3 g3>").s("piano")], [28, s("<bd sd hh cp oh>")]), s("hh*8").mask("<0!3 1!2>"))', 48, null],
    ["a song whose last bar is sometimes a rest", `arrange([20, ${A}], [11, ${B}], [1, 's("<bd ~ ~>")'])`.replaceAll("'", ""), 32, null],
    ["a song with silence in it", `arrange([4, ${A}], [12, silence], [4, ${B}], [12, silence])`, 32, 32],
    ["a song that somebody joins when its form has gone by", `stack(arrange([8, ${A}], [8, ${B}]), s("cp").mask("<0!32 1!16>"))`, 48, 48],
    ["a song that a slow part of it is longer than", `stack(cat(${A}, ${B}), s("hh*8").mask("<0!30 1!10>"))`, 40, 40],
    ["a long silence before something that chance plays", 'arrange([30, silence], [10, s("hh*8?")])', 40, null],
    ["parts of chance with long silences between them", 'arrange([30, s("hh*8?")], [30, silence], [4, s("cp*8?")], [30, silence])', 94, null],
    ["a song that is played half as fast", `arrange([20, ${A}], [20, ${B}]).slow(2)`, 80, 80],
    ["a song that is played twice as fast", `arrange([32, ${A}], [32, ${B}]).fast(2)`, 32, 32],
    ["a running order in another", `arrange([4, arrange([1, ${A}], [1, ${B}])], [28, ${HATS}])`, 32, null],
    ["an empty beginning", `arrange([30, silence], [10, ${A}])`, 40, 40],
  ])("is all of %s", async (_, code, whole, loop) => expect(await much(code)).toEqual({ cycles: whole, loop, whole }));
  it("is the whole running order, whatever its parts are, how long they are silent, and where chance leaves a bar empty", async () => {
    const part = fc.record({ bars: fc.integer({ min: 2, max: 24 }), what: fc.constantFrom("silence", A, B, 's("hh*8?")', 's("cp*3?")', 'note("<c3 e3 g3>").s("piano")') });
    await fc.assert(fc.asyncProperty(fc.array(part, { minLength: 2, maxLength: 6 }), async (parts) => {
      const all = parts.reduce((sum, { bars }) => sum + bars, 0), order = parts.map(({ what }) => what);
      fc.pre(all >= 16 && order.some((what) => what !== "silence"));
      expect((await lengthOf((await run(`arrange(${parts.map(({ bars, what }) => `[${bars}, ${what}]`).join(", ")})`)).reading)).cycles).toBe(all);
    }), { numRuns: 60 });
  });
  it("is sixteen bars of a groove that chance keeps from ever being the same", async () => {
    for (const code of ['s(choose("bd", "sd").segment(1))', `stack(s("bd*4"), ${HATS})`, `${A}.lpf(perlin.range(200, 2000))`]) expect(await much(code, 2)).toEqual({ cycles: 16, loop: null, whole: null });
  });
  it("is as long as the notes take, in a file of notes", async () => {
    const { reading } = await run(`${A}.lpf(sine.range(200, 4000).slow(40))`);
    expect([await lengthOf(reading, "notes"), (await lengthOf(reading)).cycles]).toEqual([{ cycles: 1, loops: true, whole: true }, 40]);
  });
  it("is what a host takes of a very long one, and that is said: seven minutes, at whatever tempo it has", async () => {
    const long = await much(`arrange([200, ${A}], [80, ${B}])`);
    expect([long, told(long)]).toEqual([{ cycles: 210, loop: 280, whole: 280 }, { what: "Saved the first 210 of 280 bars", loop: "" }]);
    // Twice as slow from the hundredth bar on.
    expect((await much(`stack(arrange([200, ${A}], [100, ${B}]), pure({ cps: 0.5 }).slow(300), pure({ cps: 0.25 }).slow(300).late(100))`)).cycles).toBe(155);
  });
  it("is the beginning of what goes on for longer than anybody looks, and its running order says for how long", async () => {
    const endless = await much(`stack(arrange([600, ${A}], [100, ${B}]), ${HATS})`);
    expect([endless.cycles, endless.whole, told(endless).what]).toEqual([210, 700, "Saved the first 210 of 700 bars"]);
  });
  it("is the beginning of what never comes round, though Strudel's chance is the same again after 300 cycles", async () => {
    expect(await much('note(irand(24).segment(8)).s("piano")')).toEqual({ cycles: 16, loop: null, whole: null });
    expect(await much(`stack(${A}, ${HATS})`)).toEqual({ cycles: 16, loop: null, whole: null });
  });
  it("is said, with the loop alone where that is something else", () => {
    expect(told({ cycles: 16, loop: 4, whole: 4 })).toEqual({ what: "Saved 16 bars", loop: "only the loop, 4 bars" });
    expect(told({ cycles: 16, loop: 1, whole: 1 })).toEqual({ what: "Saved 16 bars", loop: "only the loop, 1 bar" });
    expect(told({ cycles: 16, loop: 16, whole: 16 })).toEqual({ what: "Saved 16 bars", loop: "" });
    expect(told({ cycles: 48, loop: null, whole: 48 })).toEqual({ what: "Saved 48 bars", loop: "" });
    expect(told({ cycles: 16, loop: null, whole: null })).toEqual({ what: "Saved the first 16 bars", loop: "" });
  });
  it("comes round where the slow way of looking says so", () => {
    const slow = (all: string[]) => { for (let n = 1; 2 * n <= all.length; n++) if (all.every((one, i) => i < n || one === all[i - n])) return n; return null; };
    fc.assert(fc.property(fc.array(fc.constantFrom("a", "b"), { minLength: 1, maxLength: 12 }), fc.integer({ min: 1, max: 5 }), fc.array(fc.constantFrom("a", "b"), { maxLength: 6 }), (round, times, more) => {
      const all = [...Array.from({ length: times }, () => round).flat(), ...more];
      expect(roundOf(all)).toBe(slow(all));
    }), { numRuns: 2000 });
    expect([roundOf([]), roundOf(["a"]), loopOf([], 4)]).toEqual([null, null, 1]);
  });
});

describe("a press on Save as", () => {
  const files: { ending: string; type: string; bytes: Uint8Array }[] = [];
  const host = async (code: string) => {
    const { reading } = await run(code);
    return savingWith({ reading: () => reading, cps: () => 0.5, title: () => "Washing Up", engine: () => null, save: async (ending, type, bytes) => void files.push({ ending, type, bytes }) });
  };
  it("MIDI gives a MIDI file, sheet music a tune with its title", async () => {
    const saving = await host('$: s("bd*4")\n$: note("<c3 e3>(3,8)").s("piano")');
    await saving.midi();
    await saving.sheet();
    const [midi, sheet] = files.splice(0);
    expect([midi!.ending, String.fromCharCode(...midi!.bytes.slice(0, 4))]).toEqual([".mid", "MThd"]);
    expect(sheet!.ending).toBe(".abc");
    expect(new TextDecoder().decode(sheet!.bytes)).toMatch(/^X:\s*1\n[^]*T:\s*Washing Up[^]*K:/);
  });
  it("is at the tempo one hears, whatever the code has set: sound, MIDI and sheet music", async () => {
    const { reading } = await run('setcps(0.5)\nnote("c3 e3 g3 b3").s("piano")'), asked: number[] = [];
    const render = async (piece: Piece) => { asked.push(piece.tempo(0, 1)[0]!.cps); throw new Error("no sound here"); };
    const sounds = { ready: Promise.resolve(), has: () => true, names: () => [], register() {}, load: async () => {}, taken: () => [], silent: () => false };
    const saving = savingWith({ reading: () => reading, cps: () => 0.625, title: () => "", engine: () => ({ render, sounds }), save: async (ending, type, bytes) => void files.push({ ending, type, bytes }) });
    await expect(saving.sound()).rejects.toThrow("no sound here");
    await saving.midi();
    await saving.sheet();
    const [midi, sheet] = files.splice(0), at = Buffer.from(midi!.bytes).indexOf(Buffer.from([0xff, 0x51, 3]));
    expect(asked).toEqual([0.625]);
    expect(Buffer.from(midi!.bytes).readUIntBE(at + 3, 3)).toBe(400_000);
    expect(new TextDecoder().decode(sheet!.bytes)).toMatch(/^Q:.*150/m);
  });
  it("sound does nothing without an engine that renders", async () => {
    expect(await (await host('s("bd*4")')).sound()).toBeNull();
    expect(files).toEqual([]);
  });
});
