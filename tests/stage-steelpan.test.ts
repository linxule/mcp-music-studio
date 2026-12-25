/** The steel pan: which note is where, what lights, and that the sticks strike the notes and not the steel round them. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { steelpan, steelpans } from "../src/stage/figures/steelpan";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import { Sticks } from "../src/stage/sticks";
import { playersFrom, type StageNote } from "../src/stage/stage-model";
import { inSpace } from "../src/stage/hold";
import { axesOf, framed, moved, placed, type Shot } from "../src/stage/ink/space";
import { cross, dot, scale, sub, type Vec3 } from "../src/stage/solids";
import { wordsOf, write } from "../src/stage/words";

const pan = steelpan(), [MID, , OPEN] = pan.rim!, TOWARD = cross(OPEN, [1, 0, 0]);
/** It is tipped. As it would be level, from the middle of its rim: to the player's right, toward them, and up. */
const level = (p: readonly number[]): Vec3 => { const v = sub(p as Vec3, MID); return [v[0], dot(v, TOWARD), dot(v, OPEN)]; };
/** Where a note is, seen from above: how far from the middle, and how many degrees round from whoever plays to their right. */
const placeOf = (p: number, on = pan) => { const [x, y] = level(on.parts.find((q) => q.key === `k${p}`)!.decals[0]!.o); return { x, y, r: Math.hypot(x, y), deg: (Math.atan2(x, y) * 180) / Math.PI }; };
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("a steel pan", () => {
  it("has C nearest to whoever plays, G at their right, and round each ring a fifth from note to note", () => {
    // As the two drawings have it, from the player to the right and round.
    const ROUND = ["C", "G", "D", "A", "E", "B", "F♯", "C♯", "G♯", "E♭", "B♭", "F"], PITCH = [60, 67, 62, 69, 64, 71, 66, 61, 68, 63, 70, 65];
    ROUND.forEach((name, i) => {
      for (const p of [PITCH[i]!, PITCH[i]! + 12]) {
        expect(apart(placeOf(p).deg, i * 30), `${p}`).toBeLessThan(3);
        expect(pan.parts.find((q) => q.key === `k${p}`)!.decals[0]!.svg).toContain(`>${name}<`);
      }
    });
    // The five in the middle, each near its own octave.
    expect([84, 86, 88, 85, 87].map((p) => Math.round(((placeOf(p).deg + 360) % 360) / 72) % 5)).toEqual([0, 1, 2, 3, 4]);
    for (const p of range(84, 88)) expect(apart(placeOf(p).deg, placeOf(p - 12).deg)).toBeLessThan(31);
  });

  it("has the low notes large and outside, their octaves small and inside, and no two of them touch", () => {
    for (const p of range(72, 88)) expect(placeOf(p).r).toBeLessThan(placeOf(p - 12).r - 5);
    const edges = range(60, 88).map((p) => pan.parts.find((q) => q.key === `k${p}`)!.faces.map((f) => level(f.pts[0]!)));
    for (let a = 0; a < edges.length; a++) for (let b = 0; b < a; b++) expect(Math.min(...edges[a]!.flatMap((p) => edges[b]!.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))), `${60 + a} and ${60 + b}`).toBeGreaterThan(0.3);
  });

  it("lights the one note that sounds, and what it has not an octave nearer; and a press sounds what it is", () => {
    for (const p of range(60, 88)) { expect(pan.light([p])).toEqual([`k${p}`]); expect(pan.pitchOf(`k${p}`)).toBe(p); }
    expect(pan.parts.filter((p) => p.key)).toHaveLength(29);
    expect(pan.light([55, 59, 89, 96])).toEqual(["k67", "k71", "k77", "k84"]);
  });

  it("is the high tenor for a part that goes above E6 and not below D4", () => {
    const player = (...pitches: number[]) => playersFrom(pitches.map((pitch, at): Sound => ({ id: at, voice: 0, program: 114, pitch, at, hold: 1, release: 0, gain: 1, fades: 1 })))[0]!;
    expect(instrumentOf(player(60))).toBe(steelpans);
    const keys = (...pitches: number[]) => figureOf(player(...pitches)).figure.light(pitches);
    expect(keys(62, 90)).toEqual(["k62", "k90"]);
    expect(keys(60, 90)).toEqual(["k60", "k78"]);
    expect(keys(62, 88)).toEqual(["k62", "k88"]);
    const high = steelpan(62);
    for (const p of range(62, 90)) expect(high.light([p])).toEqual([`k${p}`]);
    for (const p of range(86, 90)) expect(apart(placeOf(p, high).deg, placeOf(p - 12, high).deg), `${p}`).toBeLessThan(31);
  });

  it("is struck in the middle of a note, by sticks that never go through the steel, the left one on the left", () => {
    // The ball that the bowl is a piece of, from what the figure has: as deep as it goes, and its rim.
    const R = 28, bottom = Math.min(...pan.parts.filter((p) => p.mat === "metal" && !p.key)[0]!.faces.flatMap((f) => f.pts.map((p) => level(p)[2]))), deep = -0.75 - bottom, ball = (R * R + deep * deep) / (2 * deep);
    const over = (p: readonly number[]) => { const [x, y, z] = level(p), r = Math.hypot(x, y); return r < R ? z - (bottom + ball - Math.sqrt(ball * ball - r * r)) : r < 29.5 ? z : 99; };
    const note = (pitch: number, start: number) => ({ pitch, start, end: start + 0.4, loud: 0.8, volume: 1 }) as unknown as StageNote;
    for (const a of range(60, 88)) for (const b of range(60, a - 1)) {
      const sticks = new Sticks(pan, [note(a, 0), note(b, 0), note(b, 0.5), note(a, 0.75), note(b, 1)], steelpans.struck!), [left, right] = sticks.at(0) as [{ tip: readonly number[] }, { tip: readonly number[] }];
      expect(left.tip[0]! - right.tip[0]!, `${a} and ${b}`).toBeLessThan(0.1);
      for (const p of [a, b]) expect(Math.min(...[left, right].map(({ tip }) => Math.hypot(level(tip)[0] - placeOf(p).x, level(tip)[1] - placeOf(p).y))), `${p}`).toBeLessThan(1);
      for (let t = -0.2; t < 1.4; t += 0.05) for (const { tip, along } of sticks.at(t)) for (let l = 0; l < 19; l += 2) expect(over([0, 1, 2].map((k) => tip[k]! + along[k]! * l)), `${a} and ${b} at ${t.toFixed(2)}, ${l} cm up`).toBeGreaterThan(0.4);
    }
  });

  it("is seen from the side of whoever plays, and tipped toward them", () => {
    const { pose } = steelpans.hold(pan, { sits: false, face: 0 }), at = (p: number) => placed(pose, inSpace(pan.parts.find((q) => q.key === `k${p}`)!.decals[0]!.o));
    // The audience is toward -y.
    expect(at(66)[1]).toBeGreaterThan(at(60)[1] + 25); expect(at(66)[2]).toBeGreaterThan(at(60)[2] + 20); expect(at(67)[0]).toBeGreaterThan(at(65)[0] + 15);
  });

  it("says inside a note's own field, and beside its name, that it comes next", () => {
    for (const figure of [pan, steelpan(62)]) {
      const { pose, near } = steelpans.hold(figure, { sits: false, face: 0 }), shot = framed(near.points, near.ahead, 0.19, 2, { left: 0.06, right: 0.06, top: 0.07, bottom: 0.07 });
      // In the close-up, as the page writes it: a dot of 0.28 of the letters' size (words.ts), and letters less than two thirds of it high.
      const { right, up, ahead } = axesOf(near.ahead), see = (p: Vec3) => { const v = sub(placed(pose, p), shot.eye), d = dot(v, ahead); return [dot(v, right) / d, dot(v, up) / d, d] as const; };
      for (const { key, at, soon, size } of wordsOf(figure)) {
        const edge = figure.parts.find((q) => q.key === key)!.faces.map((f) => see(inSpace(f.pts[0]!))), [, name, far] = see(at), [x, y] = see(soon!), r = (0.28 * size) / far;
        // Every point of its edge is in the field if a line from there to the right crosses the field's edge an odd number of times.
        for (let a = 0; a < 6.28; a += 0.4) {
          const [u, v] = [x + r * Math.cos(a), y + r * Math.sin(a)];
          expect(edge.filter(([bx, by], i) => { const [ax, ay] = edge.at(i - 1)!; return ay > v !== by > v && u < ax + ((bx - ax) * (v - ay)) / (by - ay); }).length % 2, key).toBe(1);
        }
        expect((y - name) * far - 0.28 * size, key).toBeGreaterThan(size / 3);
      }
    }
  });

  it("hangs by cords that go into its skirt", () => {
    const far = (mat: string, up: number) => Math.max(...pan.parts.filter((p) => p.mat === mat).flatMap((p) => p.faces.flatMap((f) => f.pts.map(level))).filter(([, , z]) => z < up).map(([x, y]) => Math.hypot(x, y)));
    expect(far("cord", 0)).toBeGreaterThan(27); expect(far("cord", 0)).toBeLessThan(far("chrome", -3));
  });

  it("has a name on each note for whoever looks into it, and none on the outside of its skirt", () => {
    const written = (...from: [number, number, number]) => {
      const texts: string[] = [], ctx = new Proxy({ canvas: { width: 800, height: 800 }, fillText: (t: string) => { texts.push(t); } }, { get: (o, k) => k in o ? o[k as keyof typeof o] : () => {}, set: () => true });
      const at = inSpace(MID), shot: Shot = { eye: [at[0] + from[0], at[1] + from[1], at[2] + from[2]], at, lens: 0.45 };
      write(ctx as unknown as CanvasRenderingContext2D, wordsOf(pan), moved(0, 0, 0), shot, 1, {} as never, { struck: new Map(), next: new Set(), letters: new Map(), close: true });
      return texts;
    };
    expect(written(...inSpace(scale(OPEN, 120)))).toHaveLength(29);
    // From the player's side and no higher than the pan, the near wall hides C, and not F sharp and B on the far one. From behind one sees its outside.
    const low = written(0, -120, 0);
    expect(low).toContain("F♯"); expect(low).toContain("B"); expect(low.filter((name) => name === "C").length).toBeLessThan(3);
    expect(written(0, 120, 0)).toEqual([]);
  });
});
