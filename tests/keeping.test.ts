// Findings of a stranger who tried to break playing along. Strudel itself is asked what the new code plays.
import { beforeAll, describe, expect, it } from "vitest";
import { readCode } from "../src/lanes";
import { Band } from "../src/lanes/band";
import { beatIn } from "../src/pattern/beat";
import { keep, type KeepHost } from "../src/pattern/keep";
import { addLines, linesOf, type Press } from "../src/pattern/new-line";
import { inTime, written } from "../src/pattern/played";
import { Take } from "../src/pattern/take";
import type { Edit } from "../src/lanes";
import { run } from "./helpers/lanes";

const LONG = 60_000;
beforeAll(async () => { await run('s("bd")'); }, LONG);

const changed = (code: string, edits: readonly Edit[]) => [...edits].sort((a, b) => b.from - a.from).reduce((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), code);
const notesOf = async (code: string, from = 0, to = 4) => (await run(code)).reading.piece.notes(from, to).notes;
/** Somebody sits down at an instrument of this piece and strikes these keys: what the page remembers of it. */
async function struck(code: string, who: "drums" | "keys", strokes: [pitch: number, from: number, to?: number][]): Promise<Press[]> {
  const { reading } = await run(code), band = new Band(), player = band.players(reading.page(0).lanes, 2).find((p) => (p.program === 128) === (who === "drums"))!;
  return strokes.map(([pitch, from, to = from + 0.1]) => ({ like: band.voice(player, pitch, () => true)!, pitch: who === "drums" ? null : pitch, velocity: 1, from, to }));
}

describe("a line that was played sounds as it did under the hand", () => {
  it("on the orbit where it was played, or its room and filter would be another part's", async () => {
    const code = `hats: s("hh*8").gain(0.8)\nkeys: note("c3").s("sine").gain(0.1).orbit(2).djf(0.2)`;
    const [line] = linesOf(await struck(code, "keys", [[60, 4], [67, 4.5]]), 0.5, code);
    expect(line).toContain(".orbit(2)");
    expect((await notesOf(line!)).every((n) => n.controls.orbit === 2 && n.controls.djf === 0.2)).toBe(true);
  }, LONG);

  it("cut short when it is let go, where the piece cuts its notes", async () => {
    const code = `note("c4 e4").s("piano").clip(0.5)`;
    // As long as it was held, not half of that.
    expect(linesOf(await struck(code, "keys", [[60, 4, 4.24], [64, 4.5, 4.74]]), 0.5, code)[0]).toBe(`note("c4 ~ e4 ~").s("piano").clip(1)`);
  }, LONG);

  it("each drum with the sound it has in the piece, whichever was struck first", async () => {
    const code = `kick: s("bd*4").lpf(200)\nhat: s("hh*8").gain(0.25)\nsnare: s("~ sd ~ sd").bank("RolandTR909").room(0.5)`, piece = await notesOf(code, 0, 1);
    for (const first of [36, 42, 38]) {
      const order = [first, ...[36, 42, 38].filter((k) => k !== first)], lines = linesOf(await struck(code, "drums", order.map((key, i) => [key, 4 + i / 4])), 0.5, code);
      expect(lines).toHaveLength(3);
      const heard = (await Promise.all(lines.map((line) => notesOf(line, 0, 1)))).flat().sort((a, b) => a.from - b.from);
      expect(heard.map((n) => n.from)).toEqual([0, 0.25, 0.5]);
      for (const n of heard) {
        const { s: _, ...like } = piece.find((p) => p.sound === n.sound)!.controls;
        expect(n.controls).toMatchObject(like);
        expect(Object.keys(n.controls).sort()).toEqual(["s", ...Object.keys(like)].sort());
      }
    }
  }, LONG);

  it("and as loud as the piece plays it, not as its last note, which may be silent", async () => {
    const code = `note("c4 d4 e4 f4").s("triangle").gain("1 .8 .5 0")`;
    expect(linesOf(await struck(code, "keys", [[60, 4]]), 0.5, code)[0]).toContain(".gain(1)");
  }, LONG);

  it("swinging, if it swung: the line says so, and Strudel plays it there", async () => {
    for (const steps of [8, 16]) for (const swing of [0.2, 1 / 3]) {
      const code = `note("c4").s("triangle")`, at = Array.from({ length: steps }, (_, i) => (i + (i % 2) * swing) / steps);
      const [line] = linesOf(await struck(code, "keys", at.map((from, i) => [[60, 63, 67][i % 3]!, 4 + from, 4 + from + 0.5 / steps])), 0.5, code);
      expect(line).toContain("swingBy");
      const heard = (await notesOf(line!, 4, 5)).map((n) => n.from - 4);
      expect(heard).toHaveLength(steps);
      heard.forEach((from, i) => expect(Math.abs(from - at[i]!), line).toBeLessThan(0.006));
    }
  }, LONG);
});

describe("where it goes in, everybody plays on, once", () => {
  const LINE = 's("hh*8")';
  it.each([
    ["parts that name themselves", `s("bd*4").p('drums')\nnote("c4 e4").s("triangle").p('keys')`],
    ["or by number", `s("bd*4").d1\nnote("c4 e4").s("triangle").d2`],
    ["a remark that goes on after the last line", `$: s("bd*4") /* the kick,\n   by ear */`],
    ["and one more behind it", `s("bd*4") /* the kick,\n by ear */ // thanks\n`],
    ["a tune over several lines", "note(`<\n  [c4 e4] [d4]\n  [e4]>`).s('triangle')"],
  ])("%s", async (_, code) => {
    const next = changed(code, addLines(readCode(code), [LINE])!), all = async (c: string) => (await notesOf(c)).map((n) => `${n.from} ${n.sound} ${n.pitch}`).sort();
    const before = await all(code), after = await all(next);
    expect(after.filter((n) => !n.includes(" hh ")), next).toEqual(before);
    expect(after.filter((n) => n.includes(" hh ")), next).toHaveLength(32);
  }, LONG);
});

describe("the beat of the piece", () => {
  const beat = async (code: string) => beatIn(code, await notesOf(code, 0, 8), 0.5);
  it("is a quarter of a cycle only where the music has four", async () => {
    expect(await beat('s("bd*4, hh*8")')).toEqual({ beats: 4, cpm: null });
    expect((await beat('setcpm(24)\ns("bd ~ sd ~ sd")')).beats).toBe(5);
    expect((await beat('setcps(120/60/3)\ns("bd hh hh")')).beats).toBe(3);
    // Seven eighths are not a whole number of quarters: one counts the eighths.
    expect((await beat('setcpm(120/3.5) // 7/8\ns("bd hh hh sd hh sd hh")')).beats).toBe(7);
  }, LONG);
  it("may go at a speed of its own", async () => {
    expect((await beat('stack(s("bd*4"), s("hh*8")).cpm(25)')).cpm).toBe(25);
    expect((await beat('stack(s("bd*4"), s("hh*8")).cpm(100/4).gain(0.5)')).cpm).toBe(25);
    expect((await beat('$: s("bd*4").cpm(25)\n$: s("hh*8").cpm(30)')).cpm).toBeNull();
    expect((await beat('// .cpm(25)\ns("bd*4")')).cpm).toBeNull();
  }, LONG);
  it("carries what was played on it", async () => {
    const on = (beats: number) => written(inTime(Array.from({ length: beats }, (_, i) => ({ word: ["c4", "d4", "e4", "f4", "g4", "a4", "b4"][i]!, from: 8 + i / beats, to: 8 + (i + 0.8) / beats })), 120 / 60 / beats, beats)!, true);
    expect(on(5)).toBe("c4 d4 e4 f4 g4");
    expect(on(3)).toBe("c4 d4 e4");
    expect(on(7)).toBe("c4 d4 e4 f4 g4 a4 b4");
  });
  it("also at a speed of its own: what was struck with the kick is with the kick", async () => {
    const code = `stack(s("bd*4"), note("c3").s("triangle")).cpm(25)`, cps = 0.5, kicks = (await notesOf(code, 8, 11)).filter((n) => n.sound === "bd").map((n) => n.from).slice(0, 8);
    const [line] = linesOf(await struck(code, "keys", kicks.map((from, i) => [60 + i, from, from + 0.1])), cps, code, beatIn(code, await notesOf(code, 0, 8), cps));
    expect(line).toBe('note("<[f4 gb4 g4 c4] [db4 d4 eb4 e4]>").s("triangle").cpm(25)');
    const heard = (await notesOf(line!, 8, 11)).map((n) => n.from);
    for (const kick of kicks) expect(Math.min(...heard.map((from) => Math.abs(from - kick))), `${line}: ${kick}`).toBeLessThan(1e-6);
  }, LONG);
});

describe("a take", () => {
  const like = { sound: "triangle", variant: 0, controls: { s: "triangle" } } as unknown as Press["like"];
  const play = (take: Take, from: number, pitches: number[], run = 1) => pitches.forEach((pitch, i) => take.add("a", { like, pitch, velocity: 1, from: from + i / 4, to: from + i / 4 + 0.2, run }));
  const text = (take: Take) => take.lines(0.5).map((line) => /"([^"]*)"/.exec(line)![1]);

  it("is one try: stopped and begun again, it is another, wherever in the piece", () => {
    for (const second of [1, 2, 3]) {
      const take = new Take();
      play(take, 1, [60, 60, 67, 67]);
      play(take, second, [62, 64, 65, 64], 2);
      expect(text(take)).toEqual(["d4 e4 f4 e4"]);
    }
  });
  it("is another also when nobody has said so, but the time went back", () => {
    const take = new Take();
    play(take, 1, [60, 60, 67, 67]);
    play(take, 1, [62, 64, 65, 64]);
    expect(text(take)).toEqual(["d4 e4 f4 e4"]);
  });
  it("holds what is let go late: a long note under a tune", () => {
    const take = new Take();
    play(take, 4, [60, 62, 64, 65]);
    take.add("a", { like, pitch: 48, velocity: 1, from: 4, to: 5, run: 1 });
    expect(text(take)[0]).toMatch(/c3/);
    expect(text(take)[0]).toMatch(/c4 d4 e4 f4/);
  });

  /** The page, as far as keeping goes: `breaks` says what is wrong with a text. */
  async function page(code: string, breaks: (code: string) => string | null, playing = code) {
    const it = { text: code, playing, runs: 0 }, { reading } = await run(playing);
    const host: KeepHost = {
      code: () => it.text, cps: () => 0.5, reading: () => reading, heard: () => it.text === it.playing,
      change: (edits) => { it.text = changed(it.text, edits); }, put: (code) => { it.text = code; },
      run: async () => { it.runs++; if (breaks(it.text)) return "mistake"; it.playing = it.text; return "arrived"; },
    };
    return { it, host };
  }
  const CODE = 'drums: s("bd*4")\nkeys: note("c3").s("triangle")';

  it("is kept until its line sounds: a mistake somewhere else does not take it away", async () => {
    const broken = CODE.replace('4")', '4"'), take = new Take(), { it, host } = await page(broken, (code) => (code.startsWith(broken) ? "Unexpected token (2:0)" : null), CODE);
    play(take, 4, [60, 62, 64, 65]);
    expect(await keep(take, host)).toBe("mistake");
    expect([it.text, take.empty]).toEqual([broken, false]);
    it.text = CODE; // mended
    expect(await keep(take, host)).toBe("kept");
    expect(it.playing).toBe(`${CODE}\nhand: note("c4 d4 e4 f4").s("triangle")`);
    expect(take.empty).toBe(true);
  }, LONG);
  it("nor does one that leaves no place for a line: the code is run as it is, and names it", async () => {
    const whole = 'const drums = s("bd*4")\nstack(drums, note("c3").s("triangle"))', broken = whole.replace('4")', '4"');
    const take = new Take(), { it, host } = await page(broken, (code) => (code === broken ? "Unexpected token (2:0)" : null), whole);
    play(take, 4, [60, 62]);
    expect(await keep(take, host)).toBe("mistake");
    expect([it.text, it.runs, take.empty]).toEqual([broken, 1, false]);
  }, LONG);
  it("and also where the code has no place for it, which is said", async () => {
    const take = new Take(), { it, host } = await page(CODE, (code) => (code.includes("hand:") ? "no" : null));
    play(take, 4, [60]);
    expect(await keep(take, host)).toBe("no place");
    expect([it.text, take.empty]).toEqual([CODE, false]);
  }, LONG);
  it("goes on while its line is being brought in: only what was written is forgotten", async () => {
    const take = new Take(), { host } = await page(CODE, () => null), { run: begin } = host;
    play(take, 4, [60, 62]);
    host.run = () => { play(take, 5, [72]); return begin(); };
    expect(await keep(take, host)).toBe("kept");
    expect(text(take)).toEqual(["c5 ~@3"]);
  }, LONG);
  it("stays when its line never came to be heard, and the line does not: or a second press would write it twice", async () => {
    const take = new Take(), { it, host } = await page(CODE, () => null), { run: begin } = host;
    play(take, 4, [60, 62]);
    host.run = async () => "withdrawn";
    expect(await keep(take, host)).toBe("withdrawn");
    expect([it.text, take.empty]).toEqual([CODE, false]);
    host.run = begin;
    expect(await keep(take, host)).toBe("kept");
    expect(it.text.match(/hand: note/g)).toHaveLength(1);
  }, LONG);
  it("leaves the text alone that somebody else has written meanwhile", async () => {
    const take = new Take(), { it, host } = await page(CODE, () => null);
    play(take, 4, [60, 62]);
    host.run = async () => { it.text = 's("hh*8")'; return "withdrawn"; };
    expect(await keep(take, host)).toBe("withdrawn");
    expect([it.text, take.empty]).toEqual(['s("hh*8")', false]);
  }, LONG);
  it("asked for with nothing in it does nothing", async () => {
    const { it, host } = await page(CODE, () => null);
    expect(await keep(new Take(), host)).toBe("nothing");
    expect([it.text, it.runs]).toEqual([CODE, 0]);
  }, LONG);
});

describe("a long note", () => {
  it("keeps its length: the loop is long enough for it", () => {
    const t = inTime([{ word: "c4", from: 4.75, to: 6.75 }], 0.5)!;
    expect(t.notes.map((n) => n.for / t.steps)).toEqual([2]);
    expect(written(t, true)).toBe("[~@3 c4@8 ~@5]/4");
  });
});

describe("a loose hand", () => {
  // Simulated: each note off by so much, 200 tries; how many come out exactly as they were meant.
  const caught = (at: readonly number[], perBeat: number, stray: number, bpm = 120) => {
    let seed = 11, right = 0;
    const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296, off = () => Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random()) * stray;
    const words = ["c4", "d4", "e4", "f4", "g4", "a4", "b4"], cps = bpm / 240, steps = perBeat * 4;
    for (let k = 0; k < 200; k++) {
      const t = inTime(at.map((a, i) => { const from = 8 + a / steps + off() * cps; return { word: words[i % 7]!, from, to: from + 0.1 * cps }; }), cps)!;
      const heard = t.notes.map((n) => `${(((n.at + (n.at % 2) * t.swing) / t.steps)).toFixed(3)} ${n.word}`).sort().join(), meant = [...new Set(at.map((a, i) => `${((a / steps) % t.bars).toFixed(3)} ${words[i % 7]}`))].sort().join();
      if (heard === meant) right++;
    }
    return right / 2;
  };
  it("is an amateur's: plain rhythms are plain in the code", () => {
    const quarters = [0, 1, 2, 3, 4, 5, 6, 7], eighths = [...quarters];
    expect(caught(quarters, 1, 0.03)).toBeGreaterThan(85);
    expect(caught(quarters, 1, 0.04)).toBeGreaterThan(55);
    expect(caught(eighths, 2, 0.03)).toBeGreaterThan(80);
    expect(caught([0, 2, 3, 4, 6, 8, 10, 11, 12], 2, 0.03)).toBeGreaterThan(80);
  }, LONG);
  it("does not cost a good hand its triplets and sixteenths", () => {
    expect(caught([0, 1, 2, 3, 4, 5, 6, 7, 8], 3, 0.02)).toBeGreaterThan(88);
    expect(caught([0, 1, 2, 3, 4, 6, 8, 9, 10], 4, 0.02)).toBeGreaterThan(90);
  }, LONG);
});
