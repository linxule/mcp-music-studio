/** Two zithers: the koto, whose bridges stand where the piece needs them, and the hammered dulcimer, whose notes are where its maker's chart has them. */
import { describe, expect, it } from "vitest";
import { dulcimer, dulcimers } from "../src/stage/figures/dulcimer";
import { koto, tuned } from "../src/stage/figures/koto";
import type { Figure } from "../src/stage/figures/common";
import { figureOf } from "../src/stage/instruments";
import { playersFrom } from "../src/stage/stage-model";
import { add, scale, sub } from "../src/stage/solids";
import { Sticks } from "../src/stage/sticks";

const notes = (...pitches: number[]) => pitches.map((pitch) => ({ pitch }));
const from = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
/** What a figure lights for a note, as the pitch of each part. */
const sounds = (figure: Figure, pitch: number) => figure.light([pitch]).filter((key) => /f\d$/.test(key)).map((key) => figure.pitchOf(key));
/** Of a string: from its bridge, the first solid with its name, to where it ends. */
const ringing = (figure: Figure, key: string) => { const [, a, b] = figure.parts.find((p) => p.key === key && p.strokes.length)!.strokes[0]!.pts; return Math.abs(b![0] - a![0]); };
/** Hirajōshi from D, as the maker of a koto prints it (Suzuki WK, page 5), but for the first string, which here is the lowest. */
const HIRA = [50, 55, 57, 58, 62, 63, 67, 69, 70, 74, 75, 79, 81];

describe("the koto", () => {
  it("has thirteen strings, and is tuned to the piece", () => {
    expect(tuned(notes(...HIRA))).toEqual(HIRA);
    for (const piece of [[], [60], [60, 62, 64, 65, 67, 69, 71, 72], from(60, 71), from(50, 88), [40, 41, 99, 100]]) for (const fifths of [-7, 0, 7]) {
      const open = tuned(notes(...piece), fifths);
      expect(new Set(open).size, piece.join(" ")).toBe(13);
      expect(open).toEqual([...open].sort((a, b) => a - b));
    }
  });
  it("plays up to thirteen different notes on open strings, whatever they are", () => {
    for (let seed = 1; seed < 200; seed++) {
      const piece = from(0, seed % 13).map((k) => 50 + ((seed * 31 + k * k * 7 + k * 11) % 37)), figure = koto(...tuned(notes(...piece)));
      for (const p of piece) expect(figure.light([p]).at(-1), `${piece}`).toMatch(/f0$/);
    }
  });
  it("presses for the others, and those that are played least", () => {
    const open = tuned(notes(...from(60, 79), ...from(60, 79).filter((p) => ![1, 3, 6, 8, 10].includes(p % 12)))), figure = koto(...open);
    for (const p of from(60, 79)) expect(sounds(figure, p), String(p)).toEqual([p]);
    for (const p of from(60, 79).filter((p) => ![1, 3, 6, 8, 10].includes(p % 12))) expect(open).toContain(p);
  });
  it("has every note of a piece within three octaves, and of a wider one the same note in the nearest octave", () => {
    for (const piece of [HIRA, from(53, 88), from(60, 84), [60, 64, 67]]) {
      const figure = koto(...tuned(notes(...piece)));
      for (const p of piece) expect(sounds(figure, p), `${p} of ${piece}`).toEqual([p]);
    }
    expect(sounds(koto(...tuned(notes(38, 50))), 38)).toEqual([50]);
  });
  it("gives each note of a chord a string of its own", () => {
    const figure = koto(...tuned(notes(...from(60, 80))));
    for (const chord of [[60, 64, 67], [60, 61, 62], [62, 63], [70, 71, 72, 73]]) { const strings = figure.light(chord).filter((k) => /^s\d+$/.test(k)); expect(new Set(strings).size).toBe(strings.length); }
  });
  it("has its bridges where the strings sound what they are tuned to", () => {
    const figure = koto(...HIRA), long = HIRA.map((_, i) => ringing(figure, `s${i}`));
    HIRA.forEach((p, i) => expect(long[i]! / long[12]!).toBeCloseTo(2 ** ((81 - p) / 12), 5));
    // As in a maker's drawing: 24 cm for the thirteenth string, 107 for the second.
    expect(long[12]).toBeCloseTo(24.5, 0); expect(long[1]! / 107).toBeCloseTo(1, 1);
    // Each stands on the wood, under its own string and beside those of the others.
    const feet = HIRA.map((_, i) => figure.parts.find((p) => p.key === `s${i}` && p.faces.length)!.box);
    feet.slice(1).forEach((box, i) => { expect(box.min[1] + box.max[1]).toBeGreaterThan(feet[i]!.min[1] + feet[i]!.max[1] + 2.5); });
  });
  it("is pressed about 15 cm beyond a bridge, on the string and within the close-up", () => {
    const figure = koto(...tuned(notes(52, 53, 54, ...from(60, 86))));
    for (const p of figure.parts.filter((p) => /[ヲオ]/.test(p.decals[0]?.svg ?? ""))) {
      const [, , bridge, ridge] = figure.parts.find((q) => q.key === p.key!.slice(0, -2) && q.strokes.length)!.strokes[0]!.pts, at = p.decals[0]!.o;
      expect(Math.abs(bridge![0] - at[0] - 15), p.key).toBeLessThan(2); expect(at[0]).toBeGreaterThan(Math.max(ridge![0], figure.focus!.min[0]) + 1);
    }
  });
  it("is another one for another piece, and the same for the same", () => {
    const player = (...pitches: number[]) => playersFrom(pitches.map((pitch, i) => ({ id: i, voice: 0, program: 107, pitch, at: i, hold: 1, release: 0.2, gain: 1, fades: 1 })))[0]!;
    expect(figureOf(player(60, 64, 67)).key).toBe(figureOf(player(67, 64, 60, 60)).key);
    expect(figureOf(player(60, 63, 67)).key).not.toBe(figureOf(player(60, 64, 67)).key);
  });
});

describe("the hammered dulcimer", () => {
  const figure = dulcimer(), key = (p: number, of = figure) => of.light([p])[0]!;
  /** Which side of which bridge: from the maker's chart, the first sixteen to the right of the treble bridge, sixteen to its left, fourteen at the bass bridge, and the rest. */
  const side = (p: number, fifths = 0) => { const i = Number(key(p, dulcimer(fifths)).slice(1)); return i < 16 ? "right" : i < 32 ? "left" : i < 46 ? "bass" : "small"; };

  it("has every note from D3 to E6, and folds the others", () => {
    for (const p of from(50, 88)) expect(sounds(figure, p)).toEqual([p]);
    expect(sounds(figure, 48)).toEqual([60]); expect(sounds(figure, 91)).toEqual([79]);
    expect(figure.pitchOf("s52")).toBeNull();
  });
  it("sounds a fifth higher at the left of the treble bridge, where two fifths of the string are", () => {
    for (let i = 0; i < 16; i++) expect(figure.pitchOf(`s${i + 16}`)! - figure.pitchOf(`s${i}`)!, `course ${i + 1}`).toBe(i < 2 ? 6 : 7);
    for (let i = 3; i < 16; i++) expect(ringing(figure, `s${i + 16}`) / ringing(figure, `s${i}`)).toBeCloseTo(2 / 3, 1);
  });
  it("plays a scale as its owner's guide says: four notes on one side, four on the next", () => {
    const scale = (tonic: number, fifths: number) => [0, 2, 4, 5, 7, 9, 11].map((d) => side(tonic + d, fifths)).join(" ");
    expect(scale(50, 2)).toBe("bass bass bass bass right right right"); expect(scale(62, 2)).toBe("right right right right left left left");
    expect(scale(55, 1)).toBe("bass bass bass bass right right right"); expect(scale(67, 1)).toBe("right right right right left left left");
    expect(scale(60, 0)).toBe("bass bass bass bass right right right"); expect(scale(72, 0)).toBe("right right right right left left left");
    expect(scale(65, -1)).toBe("bass bass bass bass right right right"); expect(scale(57, 3)).toBe("right right right right left left left");
  });
  it("is struck about an inch from the bridge, on the string and nowhere else", () => {
    for (const p of figure.parts.filter((p) => p.mat === "cell")) {
      const string = figure.parts.find((q) => q.key === p.key!.slice(0, -2) && q.strokes.length)!, [bridge, , end] = string.strokes[0]!.pts, at = p.decals[0]!.o;
      expect(Math.abs(at[0] - bridge![0])).toBeCloseTo(3.5); expect((at[0] - bridge![0]) * (end![0] - bridge![0])).toBeGreaterThan(0); expect(at[1]).toBeCloseTo(string.box.min[1] + 0.25);
    }
  });
  it("has hammers that do not touch on their way back", () => {
    for (const pitches of [[57, 60], [60, 64], [69, 72]]) {
      const sticks = new Sticks(figure, pitches.map((pitch, id) => ({ id, pitch, start: 1, end: 1.4, volume: 1, loud: 1, fades: 1 })), dulcimers.struck);
      for (let t = 1; t < 2.5; t += 0.05) {
        // Points along both, from the head to the hand.
        const [a, b] = sticks.at(t).map(({ tip, along }) => Array.from({ length: 41 }, (_, i) => add(tip, scale(along, i * 0.6))));
        expect(Math.min(...a!.flatMap((p) => b!.map((q) => Math.hypot(...sub(p, q))))), `${pitches} at ${t.toFixed(2)}`).toBeGreaterThan(1.35);
      }
    }
  });
  it("is struck with two hammers that do not cross, though its low notes are at the right", () => {
    const apart = (...pitches: number[]) => { const [l, r] = new Sticks(figure, pitches.map((pitch, id) => ({ id, pitch, start: 1, end: 1.4, volume: 1, loud: 1, fades: 1 })), dulcimers.struck).at(1); return r!.tip[0] - l!.tip[0]; };
    for (const wide of [3, 4, 7, 12, 16, 24]) for (const p of from(50, 88 - wide)) expect(apart(p, p + wide), `${p} and ${p + wide}`).toBeGreaterThanOrEqual(0);
    expect(apart(55, 67)).toBeGreaterThan(5); expect(apart(60, 64, 67)).toBeGreaterThan(5);
  });
});
