// What Save gives. The sound itself is measured in a real browser, by scripts/verify-keep.mjs.
import { describe, expect, it } from "vitest";
import { howMuch, savingWith, told } from "../src/pattern/saving";
import type { Piece } from "../src/strudel/engine";
import { run } from "./helpers/lanes";

const much = async (code: string, cps = 0.5) => howMuch((await run(code)).reading.piece, cps);

describe("how much is saved", () => {
  it("is a short loop, round and round until it is worth having", async () => {
    expect(await much('s("bd*4")')).toEqual({ cycles: 16, loop: 1 });
    expect(await much('note("<c3 e3 g3 b3>")')).toEqual({ cycles: 16, loop: 4 });
    expect(await much('note("<c3 e3 g3>")')).toEqual({ cycles: 18, loop: 3 });
  });
  it("is whole rounds, also where they must stay under the size a host takes", async () => {
    const { cycles, loop } = await much('note("<c3 e3 g3>")', 0.1);
    expect([cycles, loop]).toEqual([9, 3]);
  });
  it("is the beginning of what never comes round", async () => expect(await much('note(irand(24).segment(8)).s("piano")')).toEqual({ cycles: 16, loop: null }));
  it("is said, with the loop alone where that is something else", () => {
    expect(told({ cycles: 16, loop: 4 })).toEqual({ what: "Saved 16 bars", loop: "only the loop, 4 bars" });
    expect(told({ cycles: 16, loop: 1 })).toEqual({ what: "Saved 16 bars", loop: "only the loop, 1 bar" });
    expect(told({ cycles: 16, loop: 16 }).loop).toBe("");
    expect(told({ cycles: 16, loop: null }).loop).toBe("");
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
    const saving = savingWith({ reading: () => reading, cps: () => 0.625, title: () => "", engine: () => ({ render }), save: async (ending, type, bytes) => void files.push({ ending, type, bytes }) });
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
