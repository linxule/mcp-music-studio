/** The banjo and the shamisen: which string has a note, where it is stopped, and what the plectrum strikes. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { banjo } from "../src/stage/figures/banjo";
import { shamisen } from "../src/stage/figures/shamisen";
import { assignStops } from "../src/stage/figures/necks";
import type { Renderer } from "../src/stage/ink/ink";
import type { Figure } from "../src/stage/figures";
import { plectrumAt } from "../src/stage/playing";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";

const string = (f: Figure, i: number) => f.parts.find((p) => p.key === `s${i}`)!.strokes[0]!.pts;
/** Where a stop is pressed: the middle of what one presses. */
const placeOf = (f: Figure, key: string) => f.parts.find((p) => p.key === key)!.decals[0]!.o;
const stopsOf = (f: Figure, ...pitches: number[]) => f.light(pitches).filter((k) => k.includes("f"));

describe("the banjo", () => {
  const f = banjo(), OPEN = [67, 50, 55, 59, 62], { nut, bridge } = f.neck!;
  it("has five strings in open G, the highest beside the lowest and a quarter shorter: it begins at the fifth fret", () => {
    expect(OPEN.map((_, i) => f.pitchOf(`s${i}`))).toEqual(OPEN);
    const xs = OPEN.map((_, i) => string(f, i)[1]![0]);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    for (const i of [1, 2, 3, 4]) expect(string(f, i)[2]![2]).toBeCloseTo(nut, 5);
    expect((string(f, 0)[2]![2] - bridge) / (nut - bridge)).toBeCloseTo(2 ** (-5 / 12), 5);
    expect(nut - bridge).toBeCloseTo(66.7, 5);
  });
  it("plays every note from D3 to C6 where it sounds, between two frets", () => {
    for (let pitch = 50; pitch <= 84; pitch++) {
      const [key] = stopsOf(f, pitch), [, i, k] = /^s(\d)f(\d+)$/.exec(key!)!, from = i === "0" ? 5 : 0, fret = Number(k) + from;
      expect(f.pitchOf(key!), key).toBe(pitch);
      expect(f.light([pitch])).toContain(`s${i}`);
      const high = (n: number) => bridge + (nut - bridge) * 2 ** (-n / 12), at = placeOf(f, key!)[2];
      if (Number(k)) { expect(at).toBeLessThan(high(fret - 1)); expect(at).toBeGreaterThan(high(fret)); } else expect(at).toBeGreaterThan(high(from));
      // The fifth string is a drone: whoever wants another note has the first string beside it.
      if (i === "0") expect(pitch).toBe(67);
    }
  });
  it("rings the open strings together, and stops the fifth only for want of another", () => {
    expect(stopsOf(f, 50, 55, 59, 62, 67).sort()).toEqual(["s0f0", "s1f0", "s2f0", "s3f0", "s4f0"]);
    expect(stopsOf(f, 69)).toEqual(["s4f7"]);
    expect(stopsOf(f, 69, 74).sort()).toEqual(["s3f10", "s4f12"]);
    // Five notes over the seventh fret need all of its strings.
    const barre = stopsOf(f, 57, 62, 66, 69, 72);
    expect(barre).toHaveLength(5); expect(barre.filter((k) => k.startsWith("s0"))).toHaveLength(1);
    expect(f.pitchOf(barre.find((k) => k.startsWith("s0"))!)).toBeGreaterThan(67);
  });
  it("folds what it has not by octaves", () => {
    expect(f.pitchOf(stopsOf(f, 43)[0]!)).toBe(55); expect(f.pitchOf(stopsOf(f, 88)[0]!)).toBe(76);
  });
  it("has 24 hooks and 22 frets", () => {
    const hooks = f.parts.filter((p) => p.mat === "metal" && Math.abs(p.box.max[1] - p.box.min[1] - 2.8) < 0.1);
    expect(hooks).toHaveLength(24);
    expect(f.parts.flatMap((p) => p.decals).map((d) => d.svg.split('class="fret"').length - 1).filter(Boolean)).toEqual([22]);
  });
});

it("strings that all begin at the nut are stopped as before", () => {
  const guitar = [40, 45, 50, 55, 59, 64];
  for (const chord of [[48, 52, 55], [40], [64, 67, 72], [43, 47, 50, 55, 59, 67], [76]]) expect(assignStops(chord, guitar, 12, { from: [] })).toEqual(assignStops(chord, guitar, 12));
});

describe("the shamisen", () => {
  const f = shamisen(), { nut, bridge } = f.neck!, OPEN = [48, 53, 60];
  it("has three strings, C F C, and no frets: each stop is where the pitch is, up to where the neck bends", () => {
    expect([0, 1, 2, 3].map((i) => f.pitchOf(`s${i}`))).toEqual([...OPEN, null].map((p) => p));
    expect(nut - bridge).toBeCloseTo(81.1, 5);
    for (let pitch = 48; pitch <= 83; pitch++) {
      const [key] = stopsOf(f, pitch), [, i, k] = /^s(\d)f(\d+)$/.exec(key!)!;
      expect(f.pitchOf(key!)).toBe(pitch);
      if (Number(k)) expect((placeOf(f, key!)[2] - bridge) / (nut - bridge)).toBeCloseTo(2 ** ((OPEN[Number(i)]! - pitch) / 12), 5);
    }
    expect(f.parts.some((p) => p.decals.some((d) => d.svg.includes("fret")))).toBe(false);
  });

  const bachi = f.parts.filter((p) => p.limb === "plectrum");
  it("is struck by one corner of its plectrum: it falls from over a string through it, onto the skin", () => {
    expect(bachi).toHaveLength(1);
    const corners = bachi[0]!.faces.flatMap((q) => q.pts), tip = corners.reduce((a, b) => (b[0] < a[0] ? b : a)), { past, lift } = f.plectrum!;
    // The corner is on the broad edge, which is across the strings.
    expect(tip[2]).toBeCloseTo(Math.max(...corners.map((p) => p[2])), 5);
    const on = (i: number) => { const [, a, b] = string(f, i), u = (tip[2] - a![2]) / (b![2] - a![2]); return [a![0] + (b![0] - a![0]) * u, a![1]] as const; };
    for (const i of [0, 1, 2]) {
      const [x, y] = on(i), at = add2(tip, past(i)), from = add2(at, lift);
      expect(at[0]).toBeGreaterThan(x); expect(at[1]).toBeLessThan(y);
      if (i < 2) expect(at[0]).toBeLessThan(on(i + 1)[0]);
      expect(from[0]).toBeLessThan(x); expect(from[1]).toBeGreaterThan(y);
      if (i) expect(from[0]).toBeGreaterThan(on(i - 1)[0]);
    }
  });
  const add2 = (a: readonly number[], b: readonly number[]) => [a[0]! + b[0]!, a[1]! + b[1]!] as const;

  it("strikes each note when it begins, and a chord from the lowest string to the highest", () => {
    const strikes = [{ start: 1, from: 2, to: 2 }, { start: 2, from: 0, to: 2 }, { start: 2.05, from: 1, to: 1 }];
    for (const s of strikes) expect(plectrumAt(strikes, s.start)).toEqual({ string: s.to, off: 0 });
    expect(plectrumAt(strikes, 1.5)).toEqual({ string: 2, off: 0 });
    const falls = [1.94, 1.96, 1.98, 1.999].map((t) => plectrumAt(strikes, t));
    expect(falls[0]!.string).toBeLessThan(0.4);
    falls.slice(1).forEach((b, i) => { expect(b.string).toBeGreaterThan(falls[i]!.string); expect(b.off).toBeLessThan(falls[i]!.off); });
    expect(plectrumAt([], 1)).toEqual({ string: 0, off: 0 });
    expect(plectrumAt(strikes, 1.9, true)).toEqual({ string: 2, off: 0 });
    // Nothing jumps.
    for (let t = 0, was = plectrumAt(strikes, 0); t < 3; t += 0.001) { const is = plectrumAt(strikes, t); expect(Math.abs(is.off - was.off)).toBeLessThan(0.2); was = is; }
  });

  it("moves its plectrum in the band, and leaves it where it is for whoever is silenced", () => {
    const sound = (pitch: number, at: number): Sound => ({ id: at, voice: 0, program: 106, pitch, at, hold: 0.9, release: 0.2, gain: 1, fades: 1 });
    const scene = new Scene(playersFrom([sound(60, 1), sound(48, 2), sound(53, 3)]), 2), seat = scene.seats[0]!, k = seat.limbs.get("plectrum")!;
    const poses = new Map<string, readonly number[]>(), ink = { pose: (thing: number, n: number, pose: readonly number[]) => poses.set(`${thing} ${n}`, [...pose]), light() {} } as unknown as Renderer;
    const at = (t: number) => { scene.show(ink, t); return poses.get(`${seat.thing} ${k}`)!; };
    expect(at(1.2)).toEqual(at(1.5)); expect(at(1.9)).not.toEqual(at(1.5)); expect(at(2)).not.toEqual(at(1));
    scene.hush(seat, true, 1.2);
    expect(at(1.9)).toEqual(at(2.5));
  });
});
