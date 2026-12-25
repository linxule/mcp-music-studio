/** The chromatic harmonica: each note where it is on one that is tuned solo in C, and one breath at a time. */
import { describe, expect, it } from "vitest";
import { harmonica, harmonicas } from "../src/stage/figures/harmonica";
import { Camera, shotOf } from "../src/stage/camera";
import { inSpace } from "../src/stage/hold";
import { placed } from "../src/stage/ink/space";
import { Scene } from "../src/stage/scene";
import { playersFrom, type Player } from "../src/stage/stage-model";
import { wordsOf, write } from "../src/stage/words";

/** What a chart of the 12 holes says (Hohner, C4 to D7), hole by hole: blown, drawn, blown and drawn with the button in. */
const CHART = "C4 D4 C♯4 D♯4,E4 F4 F4 F♯4,G4 A4 G♯4 A♯4,C5 B4 C♯5 C5,C5 D5 C♯5 D♯5,E5 F5 F5 F♯5,G5 A5 G♯5 A♯5,C6 B5 C♯6 C6,C6 D6 C♯6 D♯6,E6 F6 F6 F♯6,G6 A6 G♯6 A♯6,C7 B6 C♯7 D7";
const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const pitch = (name: string) => 12 * (Number(name.slice(-1)) + 1) + NAMES.indexOf(name.slice(0, -1));
const chart = CHART.split(",").map((hole) => hole.split(" ").map(pitch));
/** What somebody would hear who does what is lit, on one whose lowest hole is `low`. */
const heard = (keys: string[], low: number) => {
  const button = keys.includes("button"), ways = keys.filter((k) => /^[bd]\d/.test(k));
  expect(new Set(ways.map((k) => k[0])).size, `one breath: ${keys}`).toBeLessThan(2);
  return ways.map((k) => { const hole = Number(k.slice(1)), up = low < 60 ? 4 : 0; expect(keys).toContain(`h${hole}`); return chart[hole < up ? hole : hole - up]![(k[0] === "d" ? 1 : 0) + (button ? 2 : 0)]! - (hole < up ? 12 : 0); });
};

describe("a harmonica", () => {
  it.each([60, 48])("from %i on shows for each note the hole, the breath and the button that give it", (low) => {
    const f = harmonica(low), sure = chart.flatMap(([blown, drawn]) => [blown!, drawn!]);
    for (let p = low; p <= 98; p++) {
      const keys = f.light([p]);
      expect(heard(keys, low), `${p}: ${keys}`).toEqual([p]);
      expect(keys.includes("button"), `${p}: the button only if there is no other way`).toBe(!sure.includes(p < 60 ? p + 12 : p));
      for (const key of keys) expect(f.parts.some((part) => part.key === key), key).toBe(true);
    }
    // Of the two holes for a C the upper one, so that C and D, and C sharp and D sharp, are in one hole in every octave.
    const hole = (p: number) => Number(f.light([p])[0]!.slice(1)), octaves = low === 60 ? [60, 72, 84] : [48, 60, 72, 84];
    expect(octaves.map((c) => [c, c + 1, c + 2, c + 3].map(hole))).toEqual(octaves.map((_, k) => Array(4).fill(4 * k)));
    expect([60, 62, 64, 65, 67, 69, 71, 72].map((p) => f.light([p])[1]!)).toEqual(["b0", "d0", "b1", "d1", "b2", "d2", "d3", "b4"].map((k) => k[0]! + (Number(k.slice(1)) + (low === 60 ? 0 : 4))));
    // What it does not have is shown in the octave next to it.
    expect([f.light([low - 1]), f.light([99])]).toEqual([f.light([low + 11]), f.light([87])]);
  });

  it("is as long as the music needs", () => {
    expect([72, 60, 59, 40].map((low) => harmonicas.from!({ low } as Player)[0])).toEqual([60, 60, 48, 48]);
    expect(harmonica(60).size[0]).toBeCloseTo(15.8, 0); expect(harmonica(48).size[0]).toBeCloseTo(19.5, 0);
    for (const [low, n] of [[60, 12], [48, 16]] as const) expect(new Set(harmonica(low).parts.flatMap((p) => /^h\d+$/.exec(p.key ?? "") ?? [])).size).toBe(n);
  });

  it("blows a chord or draws it, and shows nothing of what one breath does not give", () => {
    const f = harmonica(60), holes = (...pitches: number[]) => f.light(pitches).filter((k) => /^[bd]\d/.test(k)).join(" ");
    expect(holes(60, 64, 67)).toBe("b0 b1 b2");
    expect(holes(62, 65, 69)).toBe("d0 d1 d2");
    expect(holes(61, 65, 68)).toBe("b0 b1 b2"); expect(f.light([61, 65, 68])).toContain("button");
    // The two holes for C: the one that is beside the others, or both.
    expect([holes(72), holes(72, 76, 79), holes(67, 72), holes(67, 72, 76)]).toEqual(["b4", "b4 b5 b6", "b2 b3", "b2 b3 b4 b5"]);
    // C and A are not in one breath: the higher one is seen, and of the other nothing, also if it is asked for by itself.
    expect(holes(60, 69)).toBe("d2"); expect(f.light([60], { among: [60, 69] })).toEqual([]);
    expect(f.light([64], [60, 64, 67])).toEqual(["h1", "b1"]); expect(f.light([])).toEqual([]);
  });

  it("shows in a scene the holes of a chord, each as long as its note, and never two breaths at once", () => {
    const scene = (...notes: [pitch: number, hold: number][]) => new Scene(playersFrom(notes.map(([pitch, hold], id) => ({ id, voice: 0, program: 22, pitch, at: 0, hold, release: 0.2, gain: 1, fades: 1 }))), 2.5);
    const lit = (scene: Scene, t: number) => { scene.show({ dpr: 1, foot: 0, show() {}, pose() {}, light() {}, draw() {}, free() {} }, t); return [...scene.seats[0]!.struck].filter(([, by]) => by.sounds > 0.5).map(([key]) => key).sort().join(" "); };
    const chord = scene([60, 1], [64, 1], [67, 3]);
    expect([lit(chord, 0.5), lit(chord, 2)]).toEqual(["b0 b1 b2 h0 h1 h2", "b2 h2"]);
    expect(lit(scene([60, 1], [69, 1]), 0.5)).toBe("d2 h2");
  });

  it("writes one arrow and one number: of E and then F, in one hole, the old arrow is gone when the new one comes", () => {
    const sound = (pitch: number, at: number) => ({ id: pitch, voice: 0, program: 22, pitch, at, hold: 0.5, release: 0.2, gain: 1, fades: 1 });
    const scene = new Scene(playersFrom([sound(64, 0), sound(65, 0.5), sound(67, 1)]), 2), seat = scene.seats[0]!, camera = new Camera(scene.seats, [seat.player], 17), words = wordsOf(seat.figure);
    camera.aspect = 2;
    const written = (t: number) => {
      const out: string[] = [], colours = { ink: "", quiet: "", paper: "", sound: "", hand: "", font: "" };
      const ctx = new Proxy({ canvas: { width: 1600, height: 800 }, fillText: (text: string) => out.push(text) } as object, { get: (o, k) => Reflect.get(o, k) ?? (() => {}), set: () => true }) as CanvasRenderingContext2D;
      scene.show({ dpr: 1, foot: 0, show() {}, pose() {}, light() {}, draw() {}, free() {} }, t);
      write(ctx, words, seat.now, shotOf(camera.near(0)), 2, colours, { struck: seat.struck, next: new Set(), letters: new Map(), close: true });
      return out.join(" ");
    };
    for (let t = 0; t < 1.6; t += 1 / 240) expect(written(t), `at ${t}`).toBe(t < 0.496 ? "2 ↑" : t < 0.996 ? "2 ↓" : "3 ↑");
    // The last one goes out with its light.
    expect(written(1.9)).toBe("");
  });

  it("sounds wherever one presses it, and lights what was pressed", () => {
    for (const low of [60, 48]) { const f = harmonica(low); for (const key of new Set(f.parts.flatMap((p) => p.key ?? []))) expect(f.light([f.pitchOf(key)!]).some((k) => k === key || (/^[bh]/.test(key) && key !== "button" && k === `${key[0]}${Number(key.slice(1)) + 1}`)), key).toBe(true); }
  });

  it("has its holes toward us, the low ones at our left, and the button, which goes in, at our right", () => {
    const f = harmonica(60), { pose } = harmonicas.hold(f, { sits: false, face: 0 }), at = (key: string) => { const { min, max } = f.parts.find((p) => p.key === key)!.box; return placed(pose, inSpace([0, 1, 2].map((k) => (min[k]! + max[k]!) / 2) as unknown as [number, number, number])); };
    const all = Array.from({ length: 12 }, (_, h) => at(`h${h}`)), comb = f.parts.find((p) => p.mat === "wood")!.box;
    for (let h = 1; h < 12; h++) expect(Math.hypot(...all[h]!.map((v, k) => v - all[h - 1]![k]!))).toBeCloseTo(0.94, 2);
    expect(all[11]![0]).toBeGreaterThan(all[0]![0]); expect(at("button")[0]).toBeGreaterThan(all[11]![0]);
    expect(all[5]![1]).toBeLessThan(placed(pose, inSpace([comb.max[0] / 2, 0, 1.5]))[1]);
    expect(f.moves!.button![0]).toBeLessThan(0);
  });

  it("is in the first row of a band, as high as those who sit, turned to us and without a chair", () => {
    const band = [73, 0, 24, 22, 33, 128, 40, 65, 57].map((program, voice) => ({ id: voice, voice, program, pitch: 60, at: 0, hold: 1, release: 0.2, gain: 1, fades: 1 }));
    const scene = new Scene(playersFrom(band), 2), at = scene.seats.map((s) => s.at), i = scene.seats.findIndex((s) => s.kind === "harmonica");
    expect(scene.rows).toBeGreaterThan(1); expect(at[i]!.sits).toBe(true); expect(scene.seats[i]!.held.things).toEqual([]);
    expect(at[i]!.y).toBeLessThan(Math.min(...at.map((p) => p.y)) + 25); expect(Math.abs(at[i]!.face)).toBeLessThan(15);
  });
});
