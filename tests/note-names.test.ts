import { describe, expect, it } from "vitest";
import { readScore } from "../src/score/read";
import { transposed } from "../src/score/source";
import { noteName } from "../src/stage/figures/common";

const names = (fifths?: number) => [61, 63, 66, 68, 70].map((p) => noteName(p, fifths)).join(" ");
describe("the names of the keys", () => {
  it("go with the key of the piece, the black ones", () => {
    expect(names()).toBe("C♯4 D♯4 F♯4 G♯4 A♯4");
    expect(names(0)).toBe("C♯4 E♭4 F♯4 G♯4 B♭4");
    expect(names(-1)).toBe("C♯4 E♭4 F♯4 A♭4 B♭4");
    expect(names(-3)).toBe("D♭4 E♭4 G♭4 A♭4 B♭4");
    expect(names(4)).toBe("C♯4 D♯4 F♯4 G♯4 A♯4");
    expect(noteName(60, -7)).toBe("C4");
  });
  it("call a white key what the scale calls it in the keys of six and seven, in the octave of that letter", () => {
    const scale = (tonic: number, fifths: number) => [0, 2, 4, 5, 7, 9, 11].map((k) => noteName(tonic + k, fifths)).join(" ");
    expect(scale(66, 6)).toBe("F♯4 G♯4 A♯4 B4 C♯5 D♯5 E♯5");
    expect(scale(61, 7)).toBe("C♯4 D♯4 E♯4 F♯4 G♯4 A♯4 B♯4");
    expect(scale(66, -6)).toBe("G♭4 A♭4 B♭4 C♭5 D♭5 E♭5 F5");
    expect(scale(59, -7)).toBe("C♭4 D♭4 E♭4 F♭4 G♭4 A♭4 B♭4");
    for (const fifths of [undefined, -5, 0, 5]) expect([59, 60, 64, 65].map((p) => noteName(p, fifths)).join(" ")).toBe("B3 C4 E4 F4");
  });
  it("and the score says which that is, as it sounds", () => {
    const tune = (key: string) => `X:1\nT:x\nM:4/4\nL:1/4\nK:${key}\nCDEF|[K:A]GABc|\n`;
    expect(["Eb", "Gm", "C", "none", "D"].map((key) => readScore(tune(key)).fifths)).toEqual([-3, -2, 0, 0, 2]);
    expect(readScore(transposed(tune("Eb"), 2)).fifths).toBe(-1);
  });
});
