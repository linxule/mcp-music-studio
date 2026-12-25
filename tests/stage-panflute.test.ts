// The pan flute and the blown bottles: how many there are, and that each note lights the tube or the bottle that gives it.
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { BEER, WINE, bottles } from "../src/stage/figures/bottles";
import { panFlute, panFluteFor } from "../src/stage/figures/panflute";
import { lerpTable, type Figure } from "../src/stage/figures/common";
import type { Renderer } from "../src/stage/ink/ink";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";

const keys = (f: Figure, of: RegExp) => [...new Set(f.parts.flatMap((p) => p.key ?? []))].filter((k) => of.test(k));
const boxOf = (f: Figure, key: string) => f.parts.find((p) => p.key === key)!.box;

describe("a pan flute", () => {
  it("is the smallest that has the part: 22, 25 or 29 tubes in G, 22 in C", () => {
    expect([[67, 84], [66, 84], [65, 84], [61, 80], [60, 72], [59, 96], [60, 98], [58, 70], [40, 90], [90, 107]].map(([low, high]) => panFluteFor(low!, high!))).toEqual([67, 67, 62, 62, 60, 60, 55, 55, 55, 55]);
    expect([67, 62, 60, 55].map((low) => keys(panFlute(low), /^t\d+$/).length)).toEqual([22, 25, 22, 29]);
  });

  it.each([67, 62, 60, 55])("from %i lights for each note its tube, and for what lies between two the upper one, with the lip over half its mouth", (lowest) => {
    const f = panFlute(lowest), tubes = keys(f, /^t\d+$/).map((k) => Number(k.slice(1))), scale = lowest === 60 ? [0, 2, 4, 5, 7, 9, 11] : [7, 9, 11, 0, 2, 4, 6];
    expect(tubes.every((p) => scale.includes(p % 12))).toBe(true);
    for (let p = lowest - 1; p <= lowest + 36; p++) {
      const lit = f.light([p]);
      expect(lit, `${p}`).toEqual(tubes.includes(p) ? [`t${p}`] : [`t${p + 1}`, `t${p + 1}b`]);
      // The last one says it: the tube alone, or its covered half. And pressed, it sounds that.
      expect(f.pitchOf(lit.at(-1)!), `${p}`).toBe(p);
      for (const key of lit) expect(f.parts.some((part) => part.key === key), key).toBe(true);
    }
    // Beyond it, the nearest octave.
    expect([f.light([lowest - 13]), f.light([tubes.at(-1)! + 12])]).toEqual([f.light([lowest - 1]), f.light([tubes.at(-1)!])]);
    // Low ones are long and at the player's right (-x), their mouths level, the row bent round the player (-y).
    const box = tubes.map((p) => boxOf(f, `t${p}`)), middle = box.map(({ min, max }) => [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2] - min[2]] as const);
    for (let i = 1; i < box.length; i++) { expect(middle[i]![0]).toBeGreaterThan(middle[i - 1]![0]); expect(middle[i]![2]).toBeLessThan(middle[i - 1]![2]); expect(box[i]!.max[2]).toBeCloseTo(box[0]!.max[2], 6); }
    expect(middle[box.length >> 1]![1] - Math.max(middle[0]![1], middle.at(-1)![1])).toBeGreaterThan(4);
    // A tube stands in the wood, and does not come out below.
    const wood = f.parts.at(-1)!;
    expect(wood.mat).toBe("rosewood");
    expect(Math.min(...box.map((b) => b.min[2]))).toBeGreaterThan(wood.box.min[2]);
  });

  it("has one breath: of a chord one sees the highest", () => {
    const chord = playersFrom([67, 71, 74].map((pitch, id): Sound => ({ id, voice: 0, program: 75, pitch, at: 0, hold: 1, release: 0.2, gain: 1, fades: 1 }))), scene = new Scene(chord, 2.5);
    scene.show({ pose() {}, light() {} } as unknown as Renderer, 0.5);
    expect([...scene.seats[0]!.struck.keys()]).toEqual(["t74"]);
  });
});

describe("blown bottles", () => {
  /** The lowest note of what is drawn, 3 mm thick and with a straight neck inside its lip, with water up to `level`: its air as a horn, closed there, and open 0.6 of a radius over the mouth. */
  function noteOf({ shape }: typeof BEER, level: number): number {
    const inside = [...shape.slice(0, -4), shape.at(-2)!].map(([r, z]) => [z, r - 0.3] as const), mouth = inside.at(-1)![1], to = shape.at(-1)![1] + 0.6 * mouth, n = 300, dz = (to - level) / n;
    const area = Array.from({ length: n }, (_, i) => Math.PI * lerpTable(level + (i + 0.5) * dz, inside) ** 2);
    const atTheMouth = (hz: number) => { const k = (2 * Math.PI * hz) / 34300; let p = 1, flow = 0; for (const S of area) { flow -= k * k * S * (p + (flow / S) * (dz / 2)) * dz; p += (flow / S) * dz; } return p; };
    let [low, high] = [40, 50];
    while (atTheMouth(high) > 0) [low, high] = [high, high * 1.05];
    for (let i = 0; i < 30; i++) { const hz = (low + high) / 2; if (atTheMouth(hz) > 0) low = hz; else high = hz; }
    return 69 + 12 * Math.log2(low / 440);
  }

  it("have as much water in them as their note wants", () => {
    // What was measured on an empty one, and how thick its foot is. The drawn one is so far off, and with water in it no further.
    for (const [bottle, hz, foot, from, to, most] of [[BEER, 191.5, 0.6, 55, 96, 0.4], [WINE, 114, 1.5, 46, 54, 1.4]] as const) {
      const off = noteOf(bottle, foot) - 69 - 12 * Math.log2(hz / 440);
      expect(Math.abs(off)).toBeLessThan(most);
      for (let p = from; p <= to; p++) expect(Math.abs(noteOf(bottle, lerpTable(p, bottle.water)) - off - p), `${p}`).toBeLessThan(0.5);
    }
  });

  it("are one for each note of the part, an octave at least, three at most, and nothing below an empty one", () => {
    const row = (low: number, high: number) => { const all = keys(bottles(low, high), /^b\d+$/).map((k) => Number(k.slice(1))); return [all.length, Math.min(...all), Math.max(...all)]; };
    expect([row(60, 77), row(64, 64), row(43, 60), row(48, 90), row(95, 100)]).toEqual([[18, 60, 77], [13, 64, 76], [15, 46, 60], [37, 48, 84], [13, 84, 96]]);
  });

  it.each([[60, 77], [46, 70], [80, 96]])("from %i to %i light whole, and sound when they are pressed", (low, high) => {
    const f = bottles(low, high), at = (p: number) => { const { min, max } = boxOf(f, `b${p}`); return (min[0] + max[0]) / 2; };
    for (let p = low; p <= high; p++) {
      expect(f.light([p])).toEqual([`b${p}`]);
      for (const key of [`b${p}`, `b${p}o`]) expect(f.pitchOf(key)).toBe(p);
      // Glass and water are both of them the bottle, and from left to right they are a keyboard.
      expect(f.parts.filter((part) => part.key === `b${p}`).map((part) => part.mat)).toEqual(["glass", "maple"]);
      if (p > low) expect(at(p)).toBeGreaterThan(at(p - 1));
    }
    expect(f.light([low - 12, high + 12])).toEqual([`b${low}`, `b${high}`]);
    // Nobody stands in anybody.
    const all = keys(f, /^b\d+$/).map((k) => f.parts.filter((p) => p.key === k).map((p) => p.box)), round = all.map((b) => { const min = b.map((q) => q.min), max = b.map((q) => q.max); return { x: (Math.min(...min.map((q) => q[0])) + Math.max(...max.map((q) => q[0]))) / 2, y: (Math.min(...min.map((q) => q[1])) + Math.max(...max.map((q) => q[1]))) / 2, r: (Math.max(...max.map((q) => q[0])) - Math.min(...min.map((q) => q[0]))) / 2 }; });
    round.forEach((a, i) => round.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r)));
  });
});
