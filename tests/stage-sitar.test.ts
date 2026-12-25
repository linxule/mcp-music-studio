/** What of the sitar can be counted (src/stage/figures/sitar.ts): its frets and strings, where each note of its range is, and what a chord takes. */
import { describe, expect, it } from "vitest";
import type { Figure } from "../src/stage/figures";
import { sitar as made, sitarFor } from "../src/stage/figures/sitar";

const NUT = 99, BRIDGE = 11, sitar = ([sa, ...movable]: number[]): Figure => made(sa!, ...movable);
const tuned = [[], [62, 66, 69], [61, 65, 68]].map(sitarFor), figures = tuned.map((way) => ({ way, sa: way[0]!, figure: sitar(way) }));
/** How high the frets are, from the nut down: a fret goes across the neck and is bent, at one height. */
const fretsOf = (figure: Figure) => figure.parts.filter((p) => p.mat === "brass" && p.box.max[0] - p.box.min[0] > 8).map((p) => (p.box.min[2] + p.box.max[2]) / 2);
const dotOf = (figure: Figure, key: string) => figure.parts.find((p) => p.key === key)!.decals[0]!.o;
/** Where the melody's string is at a height. */
const melodyAt = (z: number) => 0.75 + ((0.1 - 0.75) * (NUT - z)) / (NUT - BRIDGE);

describe("the sitar", () => {
  it("has twenty frets, each where its note is, seven strings to play, eleven that ring with them, and a peg for each", () => {
    for (const { way, figure } of figures) {
      const frets = fretsOf(figure), semitones = frets.map((z) => 12 * Math.log2((NUT - BRIDGE) / (z - BRIDGE)));
      expect(frets).toHaveLength(20);
      // One for each semitone up to Sa, then none beside Re and Dha, and one for each note over the high Sa.
      expect(semitones.map((k) => Math.round(k))).toEqual([1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 17, 18, 19, ...way.slice(1)].sort((a, b) => a - b));
      for (const k of semitones) expect(k).toBeCloseTo(Math.round(k), 6);
      expect(figure.parts.filter((p) => /^s\d$/.test(p.key ?? ""))).toHaveLength(7);
      expect(figure.parts.find((p) => !p.key && p.strokes.length === 11)).toBeDefined();
      expect(figure.parts.filter((p) => p.mat === "ebony" && p.faces.length > 6)).toHaveLength(18);
    }
  });

  it("lights one string for each note of its range, stopped where it sounds: on its fret, or pulled aside on the one below", () => {
    for (const { sa, figure } of figures) {
      const frets = fretsOf(figure);
      for (let p = 36 + sa; p <= 82 + sa; p++) {
        const keys = figure.light([p]), [, s, k] = /^s(\d)f(\d+)$/.exec(keys[1]!)!.map(Number) as [number, number, number], open = figure.pitchOf(keys[0]!)!;
        expect(keys).toEqual([`s${s}`, `s${s}f${k}`]);
        expect(figure.pitchOf(keys[1]!), `${p}`).toBe(p);
        expect(open + k).toBe(p);
        // The melody is on its own string, as far down as that goes.
        expect(s === 3).toBe(p >= 53 + sa);
        if (!k) continue;
        // The finger lies behind the fret that ends the string: the next one toward the bridge.
        const [x, , z] = dotOf(figure, keys[1]!), under = Math.max(...frets.filter((f) => f < z)), sounds = open + 12 * Math.log2((NUT - BRIDGE) / (under - BRIDGE)), aside = s === 3 ? x - melodyAt(z) : 0;
        if (Math.abs(sounds - p) < 0.01) expect(aside).toBeCloseTo(0, 6);
        else {
          expect(sounds, `${p}`).toBeLessThan(p);
          expect(frets.every((f) => Math.abs(open + 12 * Math.log2((NUT - BRIDGE) / (f - BRIDGE)) - p) > 0.01)).toBe(true);
          expect(aside).toBeGreaterThan(1.1);
          expect(x, "on the fret").toBeLessThan(4.5);
        }
      }
      // What it does not have sounds an octave away.
      expect(figure.light([35 + sa])).toEqual(figure.light([47 + sa]));
      expect(figure.light([84 + sa])).toEqual(figure.light([72 + sa]));
    }
  });

  it("is tuned for the piece: in every major key each note has a fret", () => {
    for (let tonic = 0; tonic < 12; tonic++) {
      const notes = [0, 2, 4, 5, 7, 9, 11].flatMap((d) => [48, 60, 72].map((o) => o + ((tonic + d) % 12))).filter((p) => p >= 55 && p <= 77), figure = sitar(sitarFor(notes));
      for (const p of notes) { const [x, , z] = dotOf(figure, figure.light([p])[1]!); expect(x, `${p} in ${tonic}`).toBeCloseTo(melodyAt(z), 6); }
    }
    // Sa is the note that a piece comes back to, and lies on the seventh fret: a raga in D (Bhairav) with its drone.
    expect(sitarFor([62, 63, 66, 67, 69, 70, 73, 74, 62])).toEqual([2, 8, 15, 21, 23, 24]);
  });

  it("leaves a chord's highest note to the melody, and gives the others to drones or to the strings beside it", () => {
    const { figure } = figures[0]!;
    expect(figure.light([48, 55, 60, 67])).toEqual(["s3", "s3f14", "s5", "s5f0", "s4", "s4f0", "s2", "s2f0"]);
    expect(figure.light([60, 64, 67])).toEqual(["s3", "s3f14", "s2", "s2f16", "s5", "s5f0"]);
    // Nobody reaches so far.
    expect(figure.light([50, 76])).toEqual(["s3", "s3f23"]);
    expect(figure.light([])).toEqual([]);
  });

  it("sounds what is pressed, wherever that is", () => {
    for (const { figure } of figures) {
      const cells = figure.parts.filter((p) => p.mat === "cell");
      expect(new Set(cells.map((p) => p.key)).size).toBe(cells.length);
      for (const { key, decals: [d] } of cells) {
        const [, s, k] = /^s(\d)f(\d+)$/.exec(key!)!.map(Number) as [number, number, number], [x0, y0, x1, y1] = d!.rect!;
        expect(figure.pitchOf(key!)).toBe(figure.pitchOf(`s${s}`)! + k);
        for (const v of [-x0, -y0, x1, y1]) expect(v, key).toBeGreaterThan(0.1);
      }
    }
  });

  it("has its melody's stops large enough to be pressed from the page's own close-up, and none lies over the middle of another", () => {
    for (const { figure } of figures) {
      const cells = figure.parts.filter((p) => p.mat === "cell").map((p) => ({ key: p.key!, at: p.decals[0]!.o, rect: p.decals[0]!.rect! }));
      const own = cells.filter(({ key, at }) => /^s3f/.test(key) && Math.abs(at[0] - melodyAt(at[2])) < 1e-6);
      expect(own, "open, and on each fret").toHaveLength(21);
      for (const { key, rect: [x0, y0, x1, y1] } of own) expect(Math.min(x1 - x0, y1 - y0), key).toBeGreaterThanOrEqual(1.25);
      for (const { key, at, rect: [x0, y0, x1, y1] } of cells) expect(cells.filter(({ key: other, at: [x, , z] }) => other !== key && x > at[0] + x0 && x < at[0] + x1 && z < at[2] - y0 && z > at[2] - y1).map((c) => c.key), key).toEqual([]);
    }
  });
});
