/** The ocarina and the shakuhachi: every note of their charts comes out of the holes as they are drawn. */
import { describe, expect, it } from "vitest";
import { fingeringFor } from "../src/stage/fingerings";
import type { Figure } from "../src/stage/figures/common";
import { OCARINAS, OCARINA_HOLES, ocarina, ocarinaFor } from "../src/stage/figures/ocarina";
import { SHAKUHACHIS, shakuhachi, shakuhachiFor } from "../src/stage/figures/shakuhachi";

const keysOf = (fig: Figure) => [...new Set(fig.parts.flatMap((p) => p.key ?? []))];
const middle = (fig: Figure, key: string) => { const { min, max } = fig.parts.find((p) => p.key === key)!.box; return [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2) as [number, number, number]; };

describe("an ocarina", () => {
  it("is the smallest that goes down far enough, and all of them are fingered alike", () => {
    expect([90, 81, 80, 74, 73, 69, 68, 62, 61, 57, 56, 40].map(ocarinaFor)).toEqual([81, 81, 74, 74, 69, 69, 62, 62, 57, 57, 45, 45]);
    const long = (lowest: number) => ocarina(lowest).size[2];
    expect(long(69)).toBeCloseTo(17.5, 1);
    // An F of 21.5 cm, a bass of 24.5 and a contrabass of 35.5: within a centimetre and a bit.
    for (const [lowest, cm] of [[62, 21.5], [57, 24.5], [45, 35.5]] as const) expect(Math.abs(long(lowest) - cm)).toBeLessThan(1.4);
    for (let i = 0; i <= 20; i++) expect(ocarina(57).light([57 + i])).toEqual(ocarina(69).light([69 + i]));
  });

  it("sounds each note by all that lies open: the measured holes give every fingering its pitch, to a semitone", () => {
    // A vessel's pitch goes with the root of what is open: of each hole its area, over the wall's half centimetre and the air that moves outside.
    const lets = (cm: number) => (Math.PI * (cm / 2) ** 2) / (0.5 + 0.8 * cm), window = 0.665, fig = ocarina();
    for (let i = 0; i <= 20; i++) {
      const lit = new Set(fig.light([69 + i])), open = OCARINA_HOLES.reduce((sum, [key, , , wide]) => sum + (lit.has(key) ? 0 : lets(wide)), window);
      expect(lit.has("blow")).toBe(true);
      expect(Math.abs(6 * Math.log2(open / window) - i), `${i}: ${[...lit].join(" ")}`).toBeLessThan(1);
    }
    expect([fig.light([69]).length, fig.light([89])]).toEqual([13, ["blow"]]);
    // An F sharp above its highest F is played an octave lower, not with false fingers.
    expect(fig.light([90])).toEqual(fig.light([78]));
  });

  it("has four fingers of each hand on it and a thumb behind, and each hole that is pressed closes all that are lifted after it", () => {
    const fig = ocarina(), holes = keysOf(fig).filter((key) => key !== "blow"), front = middle(fig, "L3")[1];
    expect(holes).toHaveLength(12);
    // Its head is up here, at the player's left: from there the left hand, then the right.
    const down = ["L1", "L2", "L3", "Lp", "R1", "R2", "R3", "Rp"].map((key) => middle(fig, key)[2]);
    expect(down).toEqual([...down].sort((a, b) => b - a));
    for (const key of ["T", "Rt"]) expect(middle(fig, key)[1]).toBeLessThan(front - 2);
    expect(fig.held![0]).toBeLessThan(0.5);
    expect(["Lp", "Rt", "T", "L1", "L2", "L3", "R1", "R2", "R3", "Rp", "Rs", "Ls", "blow"].map((key) => fig.pitchOf(key))).toEqual([88, 86, 84, 83, 81, 79, 77, 76, 74, 72, 71, 70, 89]);
    for (const key of OCARINAS(69).keys) expect(holes).toContain(key);
  });
});

describe("a shakuhachi", () => {
  it("is one of 1.8 shaku, and of 2.4 where the music goes lower", () => {
    expect([80, 62, 60, 59, 57, 40].map(shakuhachiFor)).toEqual([62, 62, 62, 57, 57, 57]);
    for (let i = -2; i <= 26; i++) expect(shakuhachi(57).light([57 + i])).toEqual(shakuhachi().light([62 + i]));
  });

  it("sounds each note from the first hole that is open, a semitone lower if half of it is closed, a tone if a quarter is left", () => {
    // The five notes of its holes: D (behind), C, A, G and F, and D with all of them closed.
    const holes = [["T", "Th", "", 74], ["L1", "h1", "q1", 72], ["L3", "h3", "", 69], ["R1", "h4", "", 67], ["R3", "h6", "q6", 65]] as const, fig = shakuhachi();
    for (let p = 62; p <= 73; p++) {
      const lit = new Set(fig.light([p])), first = holes.find(([key]) => !lit.has(key));
      const sounds = first ? first[3] - Number(lit.has(first[1])) - Number(lit.has(first[2])) : 62;
      expect(sounds, `${p}: ${[...lit].join(" ")}`).toBe(p);
    }
    expect(fig.light([68])).toEqual(["blow", "Th", "T", "h1", "q1", "L1", "h3"]);
    // The next octave has the same fingers, blown harder; only the last three have their own.
    for (let p = 74; p <= 85; p++) expect(fig.light([p]), `${p}`).toEqual(fig.light([p - 12]));
  });

  it("can be pressed wherever it lights, and has its thumb behind", () => {
    const fig = shakuhachi(), chart = SHAKUHACHIS(62);
    for (let p = 60; p <= 88; p++) expect(fingeringFor(chart, p), `${p}`).not.toBeNull();
    for (const key of chart.keys) expect(keysOf(fig)).toContain(key);
    expect(["blow", "T", "L1", "L3", "R1", "R3", "h6", "q6", "h4", "h3", "h1", "q1", "Th"].map((key) => fig.pitchOf(key))).toEqual([74, 72, 69, 67, 65, 62, 64, 63, 66, 68, 71, 70, 73]);
    // Centimetres from the blown edge down; from the root's end up they are 31.95, 28.35, 22.75, 17.55 and 12.1 (Mujitsu).
    ["T", "L1", "L3", "R1", "R3"].forEach((key, i) => expect(fig.size[2] - middle(fig, key)[2], key).toBeCloseTo([22.55, 26.15, 31.75, 36.95, 42.4][i]!, 0));
    expect(middle(fig, "T")[1]).toBeLessThan(middle(fig, "L1")[1] - 2.5);
  });
});
