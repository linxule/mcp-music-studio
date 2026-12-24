// Playing along: what is remembered, and what a kit sounds like where the piece leaves a drum out.
import { describe, expect, it } from "vitest";
import { Band } from "../src/lanes/band";
import type { Lane } from "../src/lanes/lanes";
import type { Press } from "../src/pattern/new-line";
import { Take } from "../src/pattern/take";
import type { Note } from "../src/strudel/engine";

const note = (s: string, bank = "", pitch: number | null = null) => ({ from: 0, to: 0.25, pitch, sound: bank ? `${bank}_${s}` : s, variant: 0, gain: 1, places: [], controls: { s, ...(bank && { bank }), gain: 0.7 }, context: {} }) as unknown as Note;
const press = (from: number, pitch = 60): Press => ({ like: note("gm_piano"), pitch, velocity: 1, from, to: from + 0.1 });

describe("what is remembered", () => {
  it("is a try: a long pause begins another, and so does a piece that begins again", () => {
    const take = new Take();
    expect(take.empty).toBe(true);
    for (const at of [4, 4.5, 5]) take.add("a", press(at));
    const text = () => take.lines(0.5).map((line) => /"([^"]*)"/.exec(line)![1]);
    expect(text()).toEqual(["c4 ~ c4 ~"]);
    take.add("a", press(9, 67));
    expect(text()).toEqual(["g4 ~@3"]);
    take.add("a", press(0.5, 64));
    expect(text()).toEqual(["~@2 e4 ~"]);
    take.clear();
    expect([take.empty, take.lines(0.5)]).toEqual([true, []]);
  });

  it("has a line for everybody who played, and of a long try the last eight bars", () => {
    const take = new Take();
    for (let bar = 0; bar < 12; bar++) take.add("a", press(bar, bar < 4 ? 60 : 62)), take.add("b", { ...press(bar + 0.5), like: note("bd"), pitch: null });
    const lines = take.lines(0.5);
    expect(lines).toHaveLength(2);
    expect(lines[0]).not.toContain("c4");
    expect(lines[1]).toBe('s("~ bd").gain(0.7)');
  });
});

describe("a kit", () => {
  const lane = (sounds: Note[]) => ({ id: "x", name: "drums", silent: false, notes: [], sounds, range: null }) as unknown as Lane;
  const band = new Band(), [drums] = band.players([lane([note("bd", "RolandTR909"), note("cp", "RolandTR909")])], 2);
  const kit = new Set(["RolandTR909_sd", "RolandTR909_hh", "cr"]), at = (pitch: number) => band.voice(drums!, pitch, (s) => kit.has(s));

  it("plays the drums of the piece as the piece does", () => expect([at(36)?.sound, at(39)?.sound]).toEqual(["RolandTR909_bd", "RolandTR909_cp"]));
  it("plays what the piece strikes in that place rather than something new", () => expect(at(38)?.sound).toBe("RolandTR909_cp"));
  it("takes the others from the same kit, or from Strudel's own, or not at all", () => {
    expect(at(42)).toMatchObject({ sound: "RolandTR909_hh", controls: { s: "hh", bank: "RolandTR909", gain: 0.7 } });
    expect(at(49)).toMatchObject({ sound: "cr", controls: { s: "cr" } });
    expect(at(49)?.controls.bank).toBeUndefined();
    expect(at(45)).toBeUndefined();
  });
});
