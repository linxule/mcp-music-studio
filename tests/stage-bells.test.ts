/** The tubular bells and the tinkle bell (src/stage/figures/bells.ts): what hangs where, what lights, and where the hammers fall. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import type { Figure } from "../src/stage/figures";
import { isBlack } from "../src/stage/figures";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import { inSpace } from "../src/stage/hold";
import { placed, seenAt } from "../src/stage/ink/space";
import { Scene } from "../src/stage/scene";
import { add, cross, norm, scale, type Part, type Vec3 } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";
import { Sticks, type StickAt } from "../src/stage/sticks";
import { wordsOf } from "../src/stage/words";
import { range } from "./helpers/stage-harness";

const playerOf = (program: number, ...pitches: number[]) => playersFrom(pitches.map((pitch, at) => ({ id: at, voice: 0, program, pitch, at, hold: 0.9, release: 0.5, gain: 1, fades: 1 })))[0]!;
const figure = (program: number, ...pitches: number[]) => figureOf(playerOf(program, ...pitches)).figure;
/** What is hung up for each pitch: from its lowest to its highest, from its left to its right. */
const hung = ({ parts }: Figure) => new Map([...new Set(parts.flatMap((p) => (/^k\d+$/.test(p.key ?? "") ? [Number(p.key!.slice(1))] : [])))].map((p) => {
  const all = parts.filter((q) => q.key === `k${p}` || q.key === `s${p}`), [min, max] = [0, 1].map((e) => [0, 1, 2].map((k) => (e ? Math.max : Math.min)(...all.map((q) => (e ? q.box.max : q.box.min)[k]!)))) as [number[], number[]];
  return [p, { left: min[0]!, right: max[0]!, x: (min[0]! + max[0]!) / 2, front: min[1]! + max[0]! - min[0]!, low: min[2]!, high: max[2]! }] as const;
}));
const SETS = [["tubular bells", 14, 60, 77], ["tinkle bell", 112, 72, 96]] as const;
/** Every corner of a part, once. */
const cornersOf = (part: Part): Vec3[] => [...new Map(part.faces.flatMap((f) => f.pts).map((p) => [p.map((v) => v.toFixed(3)).join(), p])).values()];
/** Every corner of the head of a hammer that is there. */
const headOf = (head: Part, { tip, along }: StickAt): Vec3[] => { const side = norm(cross([0, 0, 1], along)), up = cross(along, side); return cornersOf(head).map((p) => add(tip, add(scale(along, p[0]), add(scale(side, p[1]), scale(up, p[2]))))); };
/** Up and down by steps, then leaps, then two at once. */
const TUNE = [0, 2, 4, 5, 7, 5, 4, 2, 0, 1, 3, 6, 8, 10, 12, 0, 17, 4, 13], CHORDS = [[0, 1], [4, 5], [3, 15], [13, 15], [2], [0, 17], [6]];

describe.each(SETS)("the %s", (_, program, lo, hi) => {
  const f = figure(program, lo, hi), all = hung(f), notes = [...all.keys()].sort((a, b) => a - b);
  it("has one for each semitone, in order from the left, and the accidentals higher, each between its two neighbours", () => {
    expect(notes).toEqual(range(lo, hi));
    for (const p of notes.slice(1)) expect(all.get(p)!.x, `${p}`).toBeGreaterThan(all.get(p - 1)!.x);
    for (const black of [false, true]) {
      const row = notes.filter((p) => isBlack(p) === black).map((p) => all.get(p)!);
      row.slice(1).forEach((b, i) => expect(b.left - row[i]!.right).toBeGreaterThan(0.5));
      if (black) for (const p of notes.filter(isBlack)) { const [a, b, c] = [p - 1, p, p + 1].map((q) => all.get(q)!); expect(b!.high).toBeGreaterThan(a!.high + 15); expect(Math.abs(b!.x - (a!.right + c!.left) / 2)).toBeLessThan(0.05); }
    }
  });
  it("lights for each note the one of that name, all of it, and sounds it when it is pressed", () => {
    for (const p of notes) {
      const lit = f.light([p]), parts = f.parts.filter((q) => q.key && lit.includes(q.key));
      expect(parts).toHaveLength(2);
      for (const { key } of parts) expect(f.pitchOf(key!)).toBe(p);
    }
    expect(f.light([lo - 12, hi + 12])).toEqual([...f.light([lo]), ...f.light([hi])]);
    // Whatever stands around it is silent.
    for (const { key } of f.parts) if (key) expect(f.pitchOf(key), key).not.toBeNull();
  });
  it("is struck on its edge, from in front, whichever hand does it", () => {
    const player = playerOf(program, ...notes, ...notes.slice().reverse()), { struck } = instrumentOf(player), sticks = new Sticks(f, player.notes, struck);
    const [head] = struck!.with(f), face = head!.faces.filter((q) => !q.strip).map((q) => scale(q.pts.reduce(add), 1 / q.pts.length)).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0]!;
    for (const n of player.notes) {
      const { tip, along } = sticks.at(n.start).sort((a, b) => a.lift - b.lift)[0]!, side = norm(cross([0, 0, 1], along)), up = cross(along, side);
      const at = add(tip, add(scale(along, face[0]), add(scale(side, face[1]), scale(up, face[2])))) as Vec3, it = all.get(n.pitch)!;
      expect(Math.abs(at[0] - it.x), `${n.pitch}`).toBeLessThan(0.3);
      expect(Math.abs(at[1] - it.front), `${n.pitch}`).toBeLessThan(0.5);
      expect(Math.abs(at[2] - (program === 14 ? it.high : it.low + 1.4)), `${n.pitch}`).toBeLessThan(0.3);
    }
  });
  it.each([0.15, 0.3, 0.6, 2])("has two hammers that never touch each other, and one sees their heads, from afar and from close by: %s s a note", (gap) => {
    const notes = [...TUNE.map((p) => [p]), ...CHORDS].flatMap((chord, i) => chord.map((p): Sound => ({ id: 100 * i + p, voice: 0, program, pitch: lo + p, at: i * gap, hold: gap, release: 0.5, gain: 2, fades: 1 })));
    const scene = new Scene(playersFrom(notes), 2), camera = new Camera(scene.seats, [scene.seats[0]!.player]), { sticks, instrument: { struck }, body } = scene.seats[0]!, [head] = struck!.with(f);
    camera.aspect = 2;
    const views = [camera.home(), camera.near(0)].map(shotOf);
    for (let t = 0; t < (TUNE.length + CHORDS.length) * gap; t += gap / 30) {
      const [left, right] = sticks!.at(t).map((s) => headOf(head!, s));
      const reach = (head: Vec3[], k: number) => { const v = head.map((p) => p[k]!); return [Math.min(...v), Math.max(...v)] as const; };
      expect([0, 1, 2].some((k) => { const [a, b] = [reach(left!, k), reach(right!, k)]; return a[1] < b[0] || b[1] < a[0]; }), `${t}`).toBe(true);
      expect(reach(left!, 0)[0], `${t}`).toBeLessThan(reach(right!, 0)[0]);
      for (const p of [...left!, ...right!]) for (const shot of views) for (const v of seenAt(shot, 2, placed(body, inSpace(p))).slice(0, 2)) expect(Math.abs(v), `${t}`).toBeLessThan(1);
    }
  });
});

it("has each letter on its own bell, also for somebody who walks round it", () => {
  const scene = new Scene([playerOf(112, 72, 96)], 2), { figure: f, body, player } = scene.seats[0]!, camera = new Camera(scene.seats, [player]);
  camera.aspect = 2;
  const words = wordsOf(f).filter((w) => w.text), near = camera.near(0);
  expect(words.map((w) => w.text).join(" ")).toBe("C5 D E F G A B C6 D E F G A B C7");
  // The dot for the next note is above its letter, and not on it.
  for (const { at, soon, size } of words) expect(soon![2] - at[2]).toBeGreaterThan(size);
  for (const round of [-45, -20, 0, 20, 45]) {
    const shot = shotOf({ ...near, round: near.round + round }), see = (p: Vec3) => seenAt(shot, 2, placed(body, p));
    for (const { key, at } of words) {
      const [x, y, far] = see(at), bell = cornersOf(f.parts.find((p) => p.key === key)!).map((p) => see(inSpace(p))), [xs, ys] = [0, 1].map((k) => bell.map((p) => p[k]!)) as [number[], number[]];
      expect(Math.min(...xs) < x && x < Math.max(...xs) && Math.min(...ys) < y && y < Math.max(...ys), `${key}, ${round} degrees round`).toBe(true);
      expect(far, `${key}, ${round} degrees round`).toBeLessThan(bell.reduce((sum, p) => sum + p[2], 0) / bell.length);
    }
  }
});

it("cuts a tube as long as its pitch wants it: an octave higher is shorter by the root of two", () => {
  const long = new Map([...hung(figure(14, 48, 84))].map(([p, { low, high }]) => [p, high - low]));
  expect([Math.min(...long.keys()), Math.max(...long.keys())]).toEqual([51, 79]);
  for (const [p, l] of long) if (long.has(p + 12)) expect(l / long.get(p + 12)!).toBeCloseTo(Math.SQRT2, 6);
  expect(long.get(60)).toBeCloseTo(155, 6);
});

it("has as many tubes and bells as the part needs, of the sets that are made", () => {
  expect([[60, 77], [67, 79], [59, 70], [53, 77], [52, 60], [59, 79], [40, 90]].map(([a, b]) => hung(figure(14, a!, b!)).size)).toEqual([18, 20, 25, 25, 29, 29, 29]);
  expect([[72, 84], [60, 84], [67, 96], [40, 50], [100, 120]].map(([a, b]) => { const all = [...hung(figure(112, a!, b!)).keys()]; return [Math.min(...all), Math.max(...all)]; })).toEqual([[72, 96], [60, 84], [60, 96], [60, 84], [84, 108]]);
});

it("hangs the tubes clear of the floor, of each other and of the columns, and each goes through the damper", () => {
  for (const range of [[60, 77], [60, 79], [53, 77], [51, 79]] as const) {
    const f = figure(14, ...range), all = [...hung(f).values()], columns = f.parts.filter((p) => !p.key && p.mat === "metal" && p.box.min[2] > 30 && p.box.max[2] - p.box.min[2] > 100);
    expect(columns).toHaveLength(2);
    expect(Math.min(...all.map((t) => t.low))).toBeGreaterThan(5);
    for (const t of all) for (const c of columns) expect(Math.max(c.box.min[0] - t.right, t.left - c.box.max[0])).toBeGreaterThan(0.5);
    const felts = f.parts.filter((p) => p.mat === "felt");
    expect(felts).toHaveLength(2);
    for (const [p, t] of hung(f)) for (const { box } of felts) expect(t.low, `${p}`).toBeLessThan(box.min[2] - 1);
  }
});

it("makes the bells as wide as those that have been measured: 144 mm for the G below, 90 for C6, 2 inches for the highest", () => {
  const wide = new Map([...hung(figure(112, 60, 96)), ...hung(figure(112, 100, 108))].map(([p, { left, right }]) => [p, right - left]));
  for (const [p, cm] of [[67, 14.4], [84, 9], [108, 5.1]] as const) expect(Math.abs(wide.get(p)! / cm - 1), `${p}`).toBeLessThan(0.04);
});
