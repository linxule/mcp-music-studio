// The organs (src/stage/figures/organs.ts): what there is of each part, and what lights for which note.
import { describe, expect, it } from "vitest";
import { churchOrgan, drawbarOrgan, reedOrgan } from "../src/stage/figures/organs";
import type { Figure } from "../src/stage/figures/common";

const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const named = (figure: Figure, row: string) => figure.parts.filter((p) => new RegExp(`^${row}\\d+$`).test(p.key ?? ""));
const at = (figure: Figure, key: string) => figure.parts.find((p) => p.key === key)!.box;
const middle = (figure: Figure, key: string) => (at(figure, key).min[0] + at(figure, key).max[0]) / 2;

const church = churchOrgan(48, 84), tonewheels = drawbarOrgan(16, true, 48, 84), clicks = drawbarOrgan(17, true, 48, 84), roars = drawbarOrgan(18, false, 48, 84), reeds = reedOrgan(48, 84);

describe("the organs", () => {
  it("light for every note of their range one key that sounds it, and that is there to be pressed", () => {
    for (const [figure, lo, hi] of [[church, 24, 96], [tonewheels, 24, 96], [clicks, 24, 96], [roars, 24, 96], [reeds, 29, 89]] as const) for (const p of range(lo, hi)) {
      const lit = figure.light([p]), [key] = lit;
      expect(figure.pitchOf(key!)).toBe(p);
      expect(lit.filter((k) => /^[kq]/.test(k))).toHaveLength(1);
      for (const k of lit) expect(figure.parts.some((part) => part.key === k), k).toBe(true);
    }
  });
  it("have no more parts, and no more that moves, than the renderer has room for", () => {
    // MOST_PARTS and MOST_POSES in src/stage/ink/ink.ts; pose 0 is the whole. The plain renderer of a test browser has no such end.
    for (const { parts } of [church, tonewheels, clicks, roars, reeds]) {
      expect(parts.length).toBeLessThanOrEqual(512);
      expect(new Set(parts.map((p) => p.limb ?? (/^k\d+$/.test(p.key ?? "") ? p.key : undefined)).filter(Boolean)).size).toBeLessThan(128);
    }
  });
  it("take what is outside of it to the nearest octave", () => {
    expect(church.light([98])[0]).toBe("k86");
    expect(church.light([21])[0]).toBe("q45");
    expect(reeds.light([28, 91])).toEqual(["k40", "k79"]);
  });
  it("have two manuals of 61 keys and 32 or 25 pedals, and one from F to F", () => {
    for (const figure of [church, tonewheels, clicks]) expect([...named(figure, "k"), ...named(figure, "u")]).toHaveLength(122);
    expect(named(church, "q")).toHaveLength(32);
    expect(named(tonewheels, "q")).toHaveLength(25);
    expect(named(reeds, "k").map((p) => p.key).filter((k) => k === "k29" || k === "k89")).toHaveLength(2);
    expect(named(reeds, "k")).toHaveLength(61);
  });
  it("play below their manuals with the feet, an octave higher, as a 16-foot stop sounds", () => {
    expect(church.light([24])).toEqual(["q36"]);
    expect(church.light([35])).toEqual(["q47"]);
    expect(church.light([36])[0]).toBe("k36");
    expect(church.pitchOf("q36")).toBe(24);
  });
  it("play only the key that is pressed, on whichever manual, and its pedal", () => {
    expect(church.light([60], { pressed: "u60" })).toEqual(["u60"]);
    expect(church.light([36], { pressed: "q48" })).toEqual(["q48"]);
    expect(church.light([60], { pressed: "k60" })).toEqual(["k60", "p60"]);
    expect([church.pitchOf("u60"), church.pitchOf("p60"), church.pitchOf("q48")]).toEqual([60, 60, 36]);
  });
});

describe("the church organ", () => {
  it("has the console of the American Guild of Organists", () => {
    expect(at(church, "k60").max[2] - at(church, "q50").max[2]).toBeCloseTo(74.9, 0);
    // The music is on the lower manual; the upper one is as much higher and further back as it should be.
    expect(at(church, "u60").max[2] - at(church, "k60").max[2]).toBeCloseTo(6.4);
    expect(at(church, "k60").max[1] - at(church, "u60").max[1]).toBeCloseTo(10.8);
    // From the edge of the lower manual to the front of the black pedals: 8½ to 10 inches.
    const back = at(church, "k60").max[1] - at(church, "q51").max[1];
    expect(back).toBeGreaterThan(21.5);
    expect(back).toBeLessThan(25.5);
  });
  it("lets the pipe of the key speak, as long and as wide as a Principal 4′", () => {
    const long = (p: number) => at(church, `p${p}`).max[2] - at(church, `p${p}`).min[2] - 20 - (p - 36) / 4, wide = (p: number) => at(church, `p${p}`).max[0] - at(church, `p${p}`).min[0];
    for (const p of range(36, 96)) expect(church.light([p])).toEqual([`k${p}`, `p${p}`]);
    for (const p of range(36, 84)) expect(long(p) / long(p + 12)).toBeCloseTo(2);
    expect(long(36)).toBeCloseTo(122);
    expect(wide(36) / wide(52)).toBeCloseTo(2, 0);
  });
  it("has its pipes beside each other, C at the left and C♯ at the right, the smallest in the middle", () => {
    const order = named(church, "p").sort((a, b) => a.box.min[0] - b.box.min[0]);
    expect(order).toHaveLength(61);
    order.slice(1).forEach((p, i) => expect(p.box.min[0]).toBeGreaterThan(order[i]!.box.max[0]));
    expect(order.map((p) => Number(p.key!.slice(1)) - 36)).toEqual([...range(0, 30).map((i) => 2 * i), ...range(0, 29).map((i) => 59 - 2 * i)]);
  });
});

describe("the drawbar organs", () => {
  const upper = (figure: Figure, p: number) => at(figure, `k${p}`).max[2] > at(figure, `u${p}`).max[2];
  it("give each hand a manual, one hand the upper one, and all that clicks too", () => {
    expect(range(36, 96).map((p) => upper(tonewheels, p))).toEqual(range(36, 96).map((p) => p >= 60));
    for (const p of range(36, 96)) expect([upper(roars, p), upper(clicks, p)]).toEqual([true, true]);
  });
  it("sound from the slots of the Leslie, if there is one", () => {
    expect(tonewheels.light([64])).toEqual(["k64", "horn"]);
    expect(roars.light([24])).toEqual(["q36", "horn"]);
    expect(clicks.light([64])).toEqual(["k64"]);
    // The low keys are at the left, and the cabinet beyond them.
    expect(middle(tonewheels, "k36")).toBeLessThan(middle(tonewheels, "k96"));
    expect(at(tonewheels, "horn").max[0]).toBeLessThan(middle(tonewheels, "q36"));
  });
});
