/** The keyboards of the Stage: in whatever part, the key that lights is the one that sounds. */
import { describe, expect, it } from "vitest";
import { inSpace } from "../src/stage/hold";
import { instrumentOf, figureOf } from "../src/stage/instruments";
import { playersFrom, type Player } from "../src/stage/stage-model";
import { wordsOf } from "../src/stage/words";
import { INKS, toneOf } from "../src/stage/ink/mesh";
import { placed } from "../src/stage/ink/space";
import { pick } from "../src/stage/pick";
import { Scene } from "../src/stage/scene";
import { add, scale, sub, type Vec3 } from "../src/stage/solids";

const playing = (program: number, ...pitches: number[]): Player =>
  playersFrom(pitches.map((pitch, at) => ({ id: at, voice: 0, program, pitch, at, hold: 1, release: 0.2, gain: 1, fades: 1 })))[0]!;
const figure = (program: number, ...pitches: number[]) => figureOf(playing(program, ...pitches)).figure;
const pitchesOf = (program: number, ...pitches: number[]) => figure(program, ...pitches).parts.flatMap((p) => (/^k\d+$/.test(p.key ?? "") ? [Number(p.key!.slice(1))] : [])).sort((a, b) => a - b);

describe("a keyboard", () => {
  it.each([["the grand", 0, 21, 108], ["the electric piano", 4, 21, 108], ["the clavinet", 7, 29, 88], ["a synthesizer", 80, 21, 108]] as const)("%s lights the key that sounds, however wide the part is", (_, program, from, to) => {
    for (let low = from; low <= to; low += 3) for (const high of new Set([low, ...Array.from({ length: 30 }, (_, k) => low + k * 5).filter((p) => p < to), to])) {
      const f = figure(program, low, high);
      for (const p of [low, Math.floor((low + high) / 2), high]) {
        expect(f.light([p])[0], `${low} to ${high}`).toBe(`k${p}`);
        expect(f.pitchOf(`k${p}`)).toBe(p);
      }
    }
  });

  it("has as many keys as somebody makes it with, and no more than the part needs", () => {
    const ends = (...of: Parameters<typeof pitchesOf>) => { const all = pitchesOf(...of); return [all[0], all.at(-1), all.length]; };
    expect([[60, 72], [36, 96], [28, 84], [28, 101], [35, 97], [21, 60], [60, 108], [0, 127]].map(([low, high]) => ends(81, low!, high!))).toEqual([[36, 96, 61], [36, 96, 61], [28, 100, 73], [28, 103, 76], [28, 100, 73], [21, 108, 88], [21, 108, 88], [21, 108, 88]]);
    expect([ends(4, 60), ends(4, 28, 100), ends(4, 27), ends(7, 41), ends(0, 60)]).toEqual([[28, 100, 73], [28, 100, 73], [21, 108, 88], [29, 88, 60], [21, 108, 88]]);
  });

  it("is what its player would call it", () => {
    expect([0, 4, 5, 7, 80].map((program) => instrumentOf({ program, low: 60 }).kind)).toEqual(["grand", "epiano", "keys", "clavinet", "keys"]);
    // Whatever has no figure of its own says so itself.
    expect([5, 81, 98].map((program) => wordsOf(figure(program, 60)).filter((w) => !w.key).map((w) => w.text))).toEqual([["Electric Piano 2"], ["Sawtooth Lead"], ["Crystal (FX)"]]);
    expect([0, 4, 7].flatMap((program) => wordsOf(figure(program, 60)).filter((w) => !w.key))).toEqual([]);
  });
});

describe("the grand", () => {
  const grand = figure(0, 60), of = (key: string) => grand.parts.filter((p) => p.key === key);
  it("has a string to every key, that sounds and is played with it", () => {
    for (let p = 21; p <= 108; p++) { expect(grand.light([p])).toEqual([`k${p}`, `w${p}`]); expect([of(`k${p}`).length, of(`w${p}`).length, grand.pitchOf(`w${p}`)]).toEqual([1, 1, p]); }
  });

  it("has its soundboard and its plate inside of the case, under the strings", () => {
    const all = grand.parts.filter((p) => ["spruce", "plate"].includes(p.mat));
    expect(all.map((p) => p.mat)).toEqual(["spruce", "plate"]);
    for (const p of all) expect(p.box.max[2]).toBeLessThan(of("w60")[0]!.box.min[2]);
  });

  it("has no second keyboard under the desk: the plate is not as white as the keys, and before it nothing shows from below", () => {
    const plate = grand.parts.find((p) => p.mat === "plate")!, edge = plate.faces.flatMap((f) => f.pts), front = Math.max(...edge.map((p) => p[1])), top = edge[0]![2];
    expect(INKS[toneOf(plate)]).toBe("wood"); expect(INKS[toneOf(of("k60")[0]!)]).toBe("paper");
    // The wall behind the keys stands right before its edge, and is as high.
    const [wall, ...more] = grand.parts.filter((p) => p.mat === "lacquer" && !p.key && Math.abs(p.box.min[1] - front) < 0.01 && p.box.min[2] < top - 5);
    expect(more).toEqual([]); expect(wall!.box.max[2]).toBeCloseTo(top, 6); expect(wall!.box.max[0] - wall!.box.min[0]).toBeGreaterThan(120);
  });

  it("has every string on its own pin, and whoever presses one from above plays that one", () => {
    const player = playing(0, 60), seat = new Scene([player], 2).seats[0]!;
    for (let p = 21; p <= 108; p++) {
      const { strokes, decals } = seat.figure.parts.find((part) => part.key === `w${p}`)!, [pin, from, to] = strokes[0]!.pts as [Vec3, Vec3, Vec3];
      const [x, y, z] = decals.find((d) => d.svg.includes("gp-pin"))!.o;
      expect([pin[0] - x, pin[1] - y]).toEqual([0, 0]); expect(pin[2] - z).toBeLessThan(0.5);
      // Between the desk and the lid, before the bass strings cross the others.
      const at = placed(seat.now, inSpace(add(from, scale(sub(to, from), 0.3 / (from[1] - to[1]))))), eye = add(at, [0, 0.1, 40]);
      expect(pick([seat], { eye, at, lens: 0.3 }, 2, 0, 0)?.key).toBe(`w${p}`);
    }
  });
});
