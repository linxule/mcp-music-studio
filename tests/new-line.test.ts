// A part played by hand becomes a line of the code: the piece goes on as it was, and the line sounds as it did under the hand.
import { beforeAll, describe, expect, it } from "vitest";
import { readCode } from "../src/lanes";
import { addLines, linesOf, noteWord, type Press } from "../src/pattern/new-line";
import type { Note } from "../src/strudel/engine";
import { pieceOf } from "../src/strudel/piece";
import { run } from "./helpers/lanes";

beforeAll(async () => { await run('s("bd")'); }, 180_000);

const notesOf = async (code: string, to = 4) => pieceOf({ code, cps: null, parts: [], pattern: (await run(code)).pattern }).notes(0, to).notes;
const apply = (code: string, lines: string[]) => {
  const edits = addLines(readCode(code), lines);
  return edits && [...edits].sort((a, b) => b.from - a.from).reduce((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), code);
};
const plain = ({ from, pitch, sound, variant }: Note) => `${from.toFixed(3)} ${pitch} ${sound}:${variant}`;

const PIECES: Record<string, string> = {
  "labels": `setcps(0.5)\ndrums: s("bd*4, [~ cp]*2").bank("RolandTR909")\nkeys: note("<[c4,eb4,g4] [c4,f4,ab4]>").s("gm_epiano1").lpf(1200).room(0.4).gain(0.5)`,
  "a stack at the end": `const drums = s("bd*2, hh*4")\nconst keys = note("c4 e4").s("triangle").delay(0.25)\nstack(\n  drums,\n  keys\n) // that is all`,
  "one expression": `note("c4 [e4 g4]*2").s("sawtooth").lpf(sine.range(300, 900)).velocity("1 0.5")`,
  "remarks after it": `$: s("bd:3 sd:1").gain(0.8)\n$: note("a3").s("gm_flute")\n\n// thank you\n`,
};

describe("a new line", () => {
  for (const [name, code] of Object.entries(PIECES)) {
    it(`goes into ${name}: everybody plays on, and it sounds as it did`, async () => {
      const before = await notesOf(code);
      for (const like of [before.find((n) => n.pitch !== null && n.controls.note !== undefined), before.find((n) => n.controls.note === undefined)]) {
        if (!like) continue;
        const drum = like.controls.note === undefined;
        const presses: Press[] = [0, 0.25, 0.5, 0.875].map((from, i) => ({ like, pitch: drum ? null : 60 + i * 2, velocity: 1, from: 4 + from, to: 4 + from + 0.125 }));
        const next = apply(code, linesOf(presses, 0.5, code))!, after = await notesOf(next), rest = [...before.map(plain)];
        const added = after.filter((n) => { const i = rest.indexOf(plain(n)); if (i >= 0) rest.splice(i, 1); return i < 0; });
        expect(rest, next).toEqual([]);
        expect(after.length - before.length, next).toBe(16);
        for (const n of added) {
          expect([n.sound, n.variant]).toEqual([like.sound, like.variant]);
          const { note: _, velocity: __, ...sound } = like.controls;
          for (const [key, value] of Object.entries(sound)) if (typeof value === "number") expect(n.controls[key], `${key} in ${next}`).toBeCloseTo(value, 0);
        }
      }
    });
  }

  it("reads like the lines around it", () => {
    const like = { sound: "RolandTR909_bd", variant: 0, controls: { s: "bd", bank: "RolandTR909", gain: 0.8 } } as unknown as Note, hat = { ...like, sound: "RolandTR909_hh", controls: { ...like.controls, s: "hh" } } as Note;
    const at = (n: Note, ...steps: number[]): Press[] => steps.map((k) => ({ like: n, pitch: null, velocity: 1, from: k / 8, to: k / 8 + 0.1 }));
    expect(linesOf([...at(like, 0, 4), ...at(hat, 0, 2, 4, 6)], 0.5)).toEqual([`s("bd*2, hh*4").bank("RolandTR909").gain(0.8)`]);
    const keys = { sound: "gm_piano", variant: 0, controls: { s: "gm_piano", note: "c4", cutoff: 800, orbit: 3 } } as unknown as Note;
    expect(linesOf([60, 63, 67].map((pitch) => ({ like: keys, pitch, velocity: 1, from: 0, to: 1 })), 0.5)).toEqual([`note("[c4,eb4,g4]").s("gm_piano").lpf(800).orbit(3)`]);
    expect(linesOf([{ like: keys, pitch: 60, velocity: 0.42, from: 0, to: 1 }], 0.5)).toEqual([`note("c4").s("gm_piano").lpf(800).orbit(3).velocity(0.4)`]);
  });

  it("spells as the code does", () => {
    expect([noteWord(61), noteWord(61, 'note("c#4 f#4")'), noteWord(61, 'note("db4 eb4 f#3")'), noteWord(21), noteWord(11)]).toEqual(["db4", "c#4", "db4", "a0", "b-1"]);
  });

  it("is refused where nothing can be put beside it, and begins an empty page", () => {
    expect(apply("const a = s('bd')", ["s(\"hh\")"])).toBeNull();
    expect(apply("", ['s("hh")'])).toBe('hand: s("hh")');
  });

  it("has a name nobody else has, so that one can talk about it", () => {
    const add = (code: string, ...lines: string[]) => apply(code, lines)!.slice(code.length).trim();
    expect(add('drums: s("bd*4") // by hand', 's("hh")', 's("cp")')).toBe('hand: s("hh")\nhand2: s("cp")');
    expect(add('_hand: s("bd*4")\nhand3: s("rim")', 's("hh")', 's("cp")')).toBe('hand2: s("hh")\nhand4: s("cp")');
  });
});
