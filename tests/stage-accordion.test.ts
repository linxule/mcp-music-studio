import { describe, expect, it } from "vitest";
import { accordion, accordions } from "../src/stage/figures/accordion";
import { bandoneon, bandoneons } from "../src/stage/figures/bandoneon";
import { isBlack, noteName, type Figure } from "../src/stage/figures/common";
import type { Player } from "../src/stage/stage-model";

const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const middle = (figure: Figure, key: string) => { const { min, max } = figure.parts.find((p) => p.key === key)!.box; return [0, 1, 2].map((k) => (min[k]! + max[k]!) / 2) as [number, number, number]; };
/** So wide and deep and high at most is a button, however it leans; and that many there are. */
const buttons = (figure: Figure) => figure.parts.filter((p) => p.mat === "page" && [0, 1, 2].every((k) => p.box.max[k]! - p.box.min[k]! < 2.2));
const lit = (figure: Figure, p: number) => { const [key, ...more] = figure.light([p]); expect(more).toEqual([]); return key!; };
/** Everything that lights can be pressed, says its name, and gives back what it is lit for. */
const answers = (figure: Figure, p: number) => {
  const key = lit(figure, p), sounds = figure.pitchOf(key)!, parts = figure.parts.filter((q) => q.key === key);
  expect(parts[0]!.faces.length, key).toBeGreaterThan(4);
  expect(lit(figure, sounds)).toBe(key);
  if (!isBlack(sounds) || key[0] === "b") expect(parts.some((q) => q.decals.some((d) => d.svg.includes(`>${noteName(sounds).slice(0, -1)}`))), key).toBe(true);
  return sounds;
};

describe("the accordion", () => {
  const figure = accordion();
  it("has 41 keys from F3 to A6, the low ones nearer to the chin", () => {
    const keys = range(53, 93);
    expect(figure.parts.filter((p) => /^k/.test(p.key ?? ""))).toHaveLength(41);
    expect(keys.filter((p) => !isBlack(p))).toHaveLength(24);
    for (const p of keys) {
      expect(answers(figure, p)).toBe(p);
      if (p > 53) expect(middle(figure, `k${p}`)[0], noteName(p)).toBeGreaterThan(middle(figure, `k${p - 1}`)[0] + 0.5);
      // A black key stands on the two beside it.
      if (isBlack(p)) for (const q of [p - 1, p + 1]) expect(figure.parts.find((x) => x.key === `k${p}`)!.box.min[2]).toBeCloseTo(figure.parts.find((x) => x.key === `k${q}`)!.box.max[2], 6);
    }
    expect([lit(figure, 94), lit(figure, 107)]).toEqual(["k82", "k83"]);
  });
  it("has 120 basses, and lights the root of a low note: up a button, up a fifth, C in the middle", () => {
    expect(buttons(figure)).toHaveLength(120);
    for (const p of range(21, 52)) expect(answers(figure, p) % 12, noteName(p)).toBe(p % 12);
    const up = range(41, 52).sort((a, b) => middle(figure, `b${b}`)[0] - middle(figure, `b${a}`)[0]);
    expect(up.map((p) => noteName(p).slice(0, -1))).toEqual(["C♯", "G♯", "D♯", "A♯", "F", "C", "G", "D", "A", "E", "B", "F♯"]);
    // Nine of its row are under C and ten over it, and its row is the second from the bellows.
    const { point, x } = ((c) => ({ point: c, x: c[0] }))(middle(figure, "b48")), step = middle(figure, "b43").map((v, k) => v - point[k]!), long = Math.hypot(...step);
    const inRow = buttons(figure).map((p) => [0, 1, 2].map((k) => (p.box.min[k]! + p.box.max[k]!) / 2 - point[k]!)).map((d) => ({ along: d.reduce((s, v, k) => s + v * step[k]!, 0) / long, d })).filter(({ along, d }) => Math.hypot(...d) ** 2 - along ** 2 < 0.1);
    expect(x).toBeGreaterThan(0);
    expect(inRow.filter((b) => b.along < -0.5)).toHaveLength(9);
    expect(inRow.filter((b) => b.along > 0.5)).toHaveLength(10);
  });
  it("shows from close by the keys that a tune uses, and all of it if there are basses", () => {
    const near = (low: number, high: number) => accordions.build(...((accordions.from!({ low, high } as Player)) as never[])).focus;
    expect(near(60, 76)!.max[0] - near(60, 76)!.min[0]).toBeLessThan(35);
    expect(near(45, 76)).toBeUndefined();
  });
});

describe("the bandoneon", () => {
  const right = bandoneon(), left = bandoneon(70), both = bandoneon(57, true), HIGH = 24, FRONT = 1;
  it("has 71 buttons, 38 for the right hand and 33 for the left, and one for each note while it opens", () => {
    for (const figure of [right, left, both]) expect(buttons(figure)).toHaveLength(71);
    expect(buttons(right).filter((p) => p.box.max[0] < right.size[0] / 2)).toHaveLength(38);
    const notes = range(36, 95).filter((p) => p !== 37 && p !== 94);
    for (const p of notes) {
      expect(answers(right, p), noteName(p)).toBe(p);
      expect(answers(left, p), noteName(p)).toBe(p);
      expect(middle(right, `b${p}`)[0] < right.size[0] / 2, noteName(p)).toBe(p >= 57);
      expect(answers(both, p), noteName(p)).toBe(p);
      expect(middle(left, `b${p}`)[0] < left.size[0] / 2, noteName(p)).toBe(p >= 70);
      expect(middle(both, `b${p}`)[0] < both.size[0] / 2, noteName(p)).toBe(p >= 57);
    }
    // What it does not have is shown an octave from there.
    expect([37, 94, 24, 98].map((p) => lit(right, p))).toEqual(["b49", "b82", "b36", "b86"]);
  });
  // Read from Carsten Heveling's chart, which is not the one that the places were taken from: the buttons furthest to the front, and the row nearest to the hand, from the chin down.
  const [A3, C4] = [57, 60];
  const FRONT_R = [A3, 59, C4, 61, 95, 92, 91, 89, 87, 86, 76, 83, 79], HAND_R = [58, 63, 77, 75, 78, 81, 85, 79];
  const FRONT_L = [36, 41, 68, 53, 49, 46, 44, 45, 40, 38], HAND_L = [36, 39, 54, 63, 69, 67, 47, 38];
  it.each([["right", right, FRONT_R, HAND_R], ["left", left, FRONT_L, HAND_L]] as const)("has the %s hand's where a second chart has them", (_, figure, front, hand) => {
    for (const row of [front, hand]) {
      const heights = row.map((p) => middle(figure, `b${p}`)[2]);
      heights.slice(1).forEach((z, k) => expect(z, `${noteName(row[k]!)} over ${noteName(row[k + 1]!)}`).toBeLessThan(heights[k]!));
    }
    // Beside each of the hand's row one of the front row is further to the front.
    for (const p of hand.slice(1, -1)) { const [, y, z] = middle(figure, `b${p}`); expect(front.some((q) => { const at = middle(figure, `b${q}`); return at[FRONT] > y + 2 && Math.abs(at[2] - z) < HIGH / 8; }), noteName(p)).toBe(true); }
  });
  it("shows both its ends if both hands play: a button of either goes down away from the audience, and from its own side to the middle", () => {
    for (const p of [36, 45, 56, 57, 72, 95]) { const [x, y] = both.moves![`b${p}`]!; expect(y, noteName(p)).toBeLessThan(-0.6 * Math.hypot(...both.moves![`b${p}`]!)); expect(Math.sign(x), noteName(p)).toBe(p >= 57 ? 1 : -1); }
  });
  it("gives a low part to the left hand, and a wide one to both", () => {
    const from = (low: number, high: number) => bandoneons.from!({ low, high } as Player);
    expect([from(48, 69), from(57, 81), from(48, 72), from(57, 60)]).toEqual([[70], [57], [57, true], [57]]);
  });
});
