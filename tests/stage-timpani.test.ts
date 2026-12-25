import { describe, expect, it } from "vitest";
import { kettles, timpani, tuningOf } from "../src/stage/figures/timpani";
import { Sticks } from "../src/stage/sticks";
import { noteName, type Figure } from "../src/stage/figures";
import type { StageNote } from "../src/stage/stage-model";

/** The manual of Adams' Professional timpani, and C2 and C♯2, which the largest has besides. */
const RANGES = [[32, 36, 47], [29, 41, 50], [26, 45, 53], [23, 48, 57], [20, 52, 60]] as const;
const part = (pitches: readonly number[], every = 0.5): StageNote[] => pitches.map((pitch, i) => ({ pitch, start: i * every, end: i * every + every / 2, volume: 1, loud: 1, fades: 1, id: i }));
const played = (pitches: readonly number[], every?: number): Figure => kettles(0, ...tuningOf(part(pitches, every)));
const skins = ({ parts }: Figure) => parts.filter((p) => p.key?.startsWith("d:"));
const kettleOf = (figure: Figure, pitch: number) => Number(figure.light([pitch])[0]!.slice(2));

describe("timpani", () => {
  it("are 32, 29, 26 and 23 inches across, from the player's left to their right, and a fifth only for what is above A3", () => {
    const four = skins(played([45, 50])), across = four.map(({ box }) => box.max[0] - box.min[0]);
    [32, 29, 26, 23].forEach((inches, k) => expect(across[k]).toBeCloseTo(inches * 2.54 + 3.8, 0));
    expect(four.map(({ box }) => box.min[0])).toEqual([...four.map(({ box }) => box.min[0])].sort((a, b) => a - b));
    expect(skins(played([48, 57]))).toHaveLength(4);
    expect(skins(played([48, 58]))).toHaveLength(5);
  });

  it("have bowls that touch neither their struts nor their rods, nor one kettle the next", () => {
    const { parts } = played([36, 41, 45, 50, 60]), of = (mat: string) => parts.filter((p) => p.mat === mat).flatMap((p) => p.faces.flatMap((f) => f.pts));
    const bowls = parts.filter((p) => p.mat === "wood"), mids = skins(played([36, 41, 45, 50, 60])).map(({ box }) => [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.max[0] - box.min[0]) / 2] as const);
    expect(bowls).toHaveLength(5);
    bowls.forEach((bowl, k) => {
      const [x, y] = mids[k]!, round = bowl.faces.flatMap((f) => f.pts).map((p) => [Math.hypot(p[0] - x, p[1] - y), p[2]] as const).sort((a, b) => a[1] - b[1]);
      const wide = (z: number) => { const i = round.findIndex((p) => p[1] >= z), [a, b] = [round[i - 1], round[i]]; return !a || !b ? 0 : a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1] || 1); };
      // The rods and struts are straight: along each of their faces.
      for (const [mat, high] of [["chrome", 79], ["ebony", 66]] as const) for (const { faces } of parts.filter((p) => p.mat === mat)) for (const { pts } of faces) pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]!; for (let u = 0; u <= 1; u += 0.05) { const z = a[2] + (b[2] - a[2]) * u; if (z < high && z > round[0]![1] + 3) expect(Math.hypot(a[0] + (b[0] - a[0]) * u - x, a[1] + (b[1] - a[1]) * u - y)).toBeGreaterThan(wide(z)); } });
    });
    for (let k = 1; k < 5; k++) expect(Math.hypot(mids[k]![0] - mids[k - 1]![0], mids[k]![1] - mids[k - 1]![1]) - mids[k]![2] - mids[k - 1]![2]).toBeGreaterThan(6);
    expect(of("skin").every((p) => p[2] <= 85)).toBe(true);
  });

  it("have every note on a kettle that can be tuned to it, and what is out of reach by the nearest octave", () => {
    for (let pitch = 24; pitch <= 84; pitch++) {
      const figure = played([pitch]), [skin, name] = figure.light([pitch]), at = figure.pitchOf(name!)!, [, low, high] = RANGES[kettleOf(figure, pitch)]!;
      expect(skin, noteName(pitch)).toMatch(/^d:\d$/);
      expect(Math.abs(at - pitch) % 12, noteName(pitch)).toBe(0);
      if (pitch >= 36 && pitch <= 60) expect(at).toBe(pitch);
      expect(at, noteName(pitch)).toBeGreaterThanOrEqual(low);
      expect(at, noteName(pitch)).toBeLessThanOrEqual(high);
    }
  });

  it("give tonic and dominant to the usual pair, the 29 and the 26", () => {
    for (const [low, high] of [[45, 50], [43, 48], [44, 49], [45, 52], [46, 51], [47, 52]] as const) expect([low, high].map((p) => kettleOf(played([high, low, high]), p)), noteName(low) + " " + noteName(high)).toEqual([1, 2]);
    // What sounds dull on one of these stays with its neighbour: F♯2 with the 32, D3 with the 26.
    expect([42, 47].map((p) => kettleOf(played([42, 47, 42]), p))).toEqual([0, 1]);
    expect([43, 48, 50].map((p) => kettleOf(played([43, 48, 50, 43]), p))).toEqual([0, 1, 2]);
  });

  it("keep one tuning for the piece, the lower notes on the larger kettles, and leave the pedals alone in a quick passage", () => {
    for (const pitches of [[38, 41, 45, 50], [41, 43, 48, 53], [45, 47, 48, 50], [40, 45, 47, 52]]) {
      const figure = played([...pitches, ...pitches, ...[...pitches].reverse()], 0.25);
      expect(pitches.map((p) => kettleOf(figure, p)), pitches.map((p) => noteName(p)).join(" ")).toEqual([0, 1, 2, 3]);
    }
    // Two close notes that are never near each other in time can share one; two that sound together cannot.
    const together = kettles(0, ...tuningOf([...part([45, 50, 45, 50]), { ...part([46])[0]!, start: 0 }]));
    expect(new Set([45, 46, 50].map((p) => kettleOf(together, p))).size).toBe(3);
  });

  it("light the skin and the name on it, and both sound what they show", () => {
    const pitches = [38, 41, 43, 45, 50, 53], figure = played(pitches, 3);
    for (const p of pitches) {
      const [skin, name] = figure.light([p]);
      expect(name).toBe(`k${p}`);
      expect(figure.pitchOf(name!)).toBe(p);
      expect(pitches.filter((q) => figure.light([q])[0] === skin)).toContain(figure.pitchOf(skin!));
      expect(figure.parts.find((part) => part.key === name)!.decals[0]!.svg).toContain(`>${noteName(p, 0).slice(0, -1)}<`);
    }
    // One without a note of its own sounds another than all that are played, and lights alone.
    const two = played([45, 50]), sounds = [0, 1, 2, 3].map((k) => two.pitchOf(`d:${k}`)!);
    expect(new Set(sounds).size).toBe(4);
    sounds.forEach((p, k) => expect(two.light([p])[0]).toBe(`d:${k}`));
    // And one of the key, with up to seven sharps or flats.
    for (let fifths = -7; fifths <= 7; fifths++) { const own = kettles(fifths, "", "", "", "", ""); [0, 1, 2, 3, 4].forEach((k) => { const p = own.pitchOf(`d:${k}`)!; expect([0, 2, 4, 5, 7, 9, 11], String(fifths)).toContain((((p - 7 * fifths) % 12) + 12) % 12); expect(p).toBeLessThanOrEqual(RANGES[k]![2]); }); }
  });

  it("are struck 10 cm from the edge on the player's side, as far from the player at every kettle", () => {
    const pitches = [38, 45, 50, 55], figure = played(pitches), sticks = new Sticks(figure, part(pitches), timpani.struck);
    const reach = pitches.map((p, i) => {
      const { min, max } = skins(figure)[kettleOf(figure, p)]!.box, [x, y] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2], r = (max[0] - min[0]) / 2 - 1.9;
      const at = sticks.at(i * 0.5).reduce((a, b) => (a.tip[2] < b.tip[2] ? a : b)), out = Math.hypot(at.tip[0] - x, at.tip[1] - y), far = Math.hypot(at.tip[0] - figure.held![0], at.tip[1] - figure.held![1]);
      expect(r - out, noteName(p)).toBeCloseTo(10, -0.5);
      expect(at.tip[2] - max[2]).toBeLessThan(2.4);
      expect(far).toBeLessThan(Math.hypot(x - figure.held![0], y - figure.held![1]));
      return far;
    });
    expect(Math.max(...reach) - Math.min(...reach)).toBeLessThan(1);
  });
});
