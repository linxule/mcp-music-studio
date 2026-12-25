import { describe, expect, it } from "vitest";
import type { Figure } from "../src/stage/figures";
import { isBlack } from "../src/stage/figures";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import type { Player } from "../src/stage/stage-model";
import { wordsOf } from "../src/stage/words";
import { bounds, unionBox, type Part } from "../src/stage/solids";

const player = (program: number, low = 60, high = 72) => ({ id: "a", program, low, high, notes: [], parts: ["a"], seat: 0 }) as unknown as Player;
const made = (program: number, low?: number, high?: number): Figure => figureOf(player(program, low, high)).figure;
const all = (f: Figure, key: string): Part[] => f.parts.filter((p) => p.key === key);
const middle = ({ box: { min, max } }: Part) => (min[0] + max[0]) / 2;
/** From where to where its solids go, without the strings on it. */
const solid = (p: Part) => unionBox(p.faces.map((q) => bounds(q.pts)));
/** A string from its nut to its bridge. */
const ringing = (p: Part) => p.strokes[0]!.pts.slice(1, 3) as [readonly number[], readonly number[]];
const long = (p: Part) => { const [a, b] = ringing(p); return Math.hypot(...a.map((v, k) => v - b[k]!)); };

describe("harpsichord, celesta and upright piano", () => {
  it.each([[6, "harpsichord", 29, 89, 36], [8, "celesta", 48, 108, 36], [3, "upright", 21, 108, 52]])("program %i is a %s from %i to %i with %i white keys", (program, kind, lo, hi, whites) => {
    const f = made(program), keys = f.parts.filter((p) => /^k/.test(p.key ?? "")).map((p) => Number(p.key!.slice(1)));
    expect(instrumentOf(player(program)).kind).toBe(kind);
    expect([Math.min(...keys), Math.max(...keys), keys.length, keys.filter((p) => !isBlack(p)).length]).toEqual([lo, hi, hi - lo + 1, whites]);
    // Each note has its key and what this moves, and neither is far from the other.
    for (let p = lo; p <= hi; p++) {
      const [key, moved] = f.light([p]);
      expect([key, moved]).toEqual([`k${p}`, `s${p}`]);
      expect(all(f, key!)).toHaveLength(1);
      for (const part of all(f, moved!).slice(0, 1)) expect(Math.abs(middle({ ...part, box: solid(part) }) - middle(all(f, key!)[0]!)), `${p}`).toBeLessThan(3);
    }
    for (const key of new Set(f.parts.flatMap((p) => p.key ?? []))) expect(f.pitchOf(key), key).toBe(Number(key.slice(1)));
    // What is beyond its ends sounds in the nearest octave that it has.
    expect([f.light([lo - 1])[0], f.light([hi + 1])[0]]).toEqual([`k${lo + 11}`, `k${hi - 11}`]);
    // The renderer has room for so many parts, and for so many that move.
    expect(f.parts.length).toBeLessThan(512);
    expect(new Set(f.parts.flatMap((p) => p.limb ?? (/^k/.test(p.key ?? "") ? p.key! : []))).size).toBeLessThan(128);
  });

  it("frames the octaves that are played, and never less than two", () => {
    for (const program of [3, 6, 8]) for (const [low, high] of [[60, 71], [24, 40], [90, 120], [30, 100]]) {
      const { focus, size } = made(program, low, high);
      expect(focus!.min[0]).toBeGreaterThan(-4);
      expect(focus!.max[0]).toBeLessThan(size[0] + 4);
      expect(focus!.max[0] - focus!.min[0]).toBeGreaterThan(30);
    }
  });

  it("the harpsichord has two manuals of ebony with white sharps, and the strings of a French one", () => {
    const f = made(6);
    for (let p = 29; p <= 89; p++) for (const manual of ["k", "u"]) expect(all(f, `${manual}${p}`).map((k) => k.mat), `${manual}${p}`).toEqual([isBlack(p) ? "ivory" : "ebony"]);
    // What is written on it is light on the ebony.
    expect(wordsOf(f).filter((w) => w.text).map((w) => [w.text[0], w.dark])).toEqual(Array.from({ length: 36 }, (_, i) => ["FGABCDE"[i % 7], true]));
    expect(wordsOf(f).filter((w) => !w.text).every((w) => !w.dark)).toBe(true);
    const [lower, upper] = [all(f, "k60")[0]!, all(f, "u60")[0]!];
    expect(middle(upper)).toBeCloseTo(middle(lower));
    expect(upper.box.min[2]).toBeGreaterThan(lower.box.max[2]);
    // An octave of keys, and the string of c2, as they were measured; and each string is shorter than the one before it.
    expect(middle(all(f, "k72")[0]!) - middle(lower)).toBeCloseTo(15.9);
    expect(long(all(f, "s72")[0]!)).toBeCloseTo(34, 0);
    for (let p = 30; p <= 89; p++) expect(long(all(f, `s${p}`)[0]!), `${p}`).toBeLessThan(long(all(f, `s${p - 1}`)[0]!));
    expect(f.parts.some((p) => p.mat === "brass")).toBe(false);
  });

  it("a finger on the upper manual lights its key and not the lower one's", () => {
    const f = made(6);
    expect(f.light([60], { pressed: "u60" })).toEqual(["u60", "s60"]);
    expect(f.light([60], { pressed: "k60" })).toEqual(["k60", "s60"]);
    expect(f.light([60], { pressed: "s60" })).toEqual(["k60", "s60"]);
  });

  it("the celesta has C and C sharp in the upper row, D and D sharp in the lower one, and hammers above their bars", () => {
    const f = made(8), ends = new Map<number, number>();
    for (let p = 48; p <= 108; p++) {
      const [hammer, bar] = all(f, `s${p}`) as [Part, Part], felt = solid(hammer), steel = solid(bar);
      expect(steel.min[2] > 40, `${p}`).toBe(((p - 48) >> 1) % 2 === 0);
      expect(middle({ ...hammer, box: felt })).toBeCloseTo(middle({ ...bar, box: steel }));
      // It falls as far as the bar, and not into it.
      const left = felt.min[2] + f.moves![hammer.limb!]![2] - steel.max[2];
      expect(left, `${p}`).toBeGreaterThan(0);
      expect(left, `${p}`).toBeLessThan(0.3);
      // Bars of one row do not touch.
      expect(steel.min[0], `${p}`).toBeGreaterThan(ends.get(steel.min[2]) ?? -1);
      ends.set(steel.min[2], steel.max[0]);
    }
    expect(ends.size).toBe(2);
    expect(f.parts.filter((p) => p.mat === "brass")).toHaveLength(1);
  });

  it("the upright piano's hammers strike their strings, and the lowest strings cross before the others", () => {
    const f = made(3), at107 = (p: Part) => { const [a, b] = ringing(p), u = (107 - a[2]!) / (b[2]! - a[2]!); return a[0]! + (b[0]! - a[0]!) * u; };
    for (let p = 21; p <= 108; p++) {
      const [hammer, string] = all(f, `s${p}`) as [Part, Part], felt = solid(hammer), nose = felt.min[1], [, foot] = ringing(string);
      expect(at107(string), `${p}`).toBeCloseTo((felt.min[0] + felt.max[0]) / 2, 1);
      expect(nose - foot[1]!, `${p}`).toBeGreaterThan(4);
      expect(nose - foot[1]!, `${p}`).toBeLessThan(6);
      expect(foot[0]! > at107(string), `${p}`).toBe(p < 41);
    }
    expect(ringing(all(f, "s40")[1]!)[1][1]).toBeGreaterThan(ringing(all(f, "s41")[1]!)[1][1]! + 1);
    expect(f.parts.filter((p) => p.mat === "brass")).toHaveLength(3);
  });
});
