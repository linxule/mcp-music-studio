import { describe, expect, it } from "vitest";
import { readScore } from "../src/score/read";
import { transposed } from "../src/score/source";
import { noteName } from "../src/stage/figures/common";

const names = (fifths?: number) => [61, 63, 66, 68, 70].map((p) => noteName(p, fifths)).join(" ");
describe("the names of the black keys", () => {
  it("go with the key of the piece", () => {
    expect(names()).toBe("C♯4 D♯4 F♯4 G♯4 A♯4");
    expect(names(0)).toBe("C♯4 E♭4 F♯4 G♯4 B♭4");
    expect(names(-1)).toBe("C♯4 E♭4 F♯4 A♭4 B♭4");
    expect(names(-3)).toBe("D♭4 E♭4 G♭4 A♭4 B♭4");
    expect(names(4)).toBe("C♯4 D♯4 F♯4 G♯4 A♯4");
    expect(noteName(60, -7)).toBe("C4");
    expect(noteName(59, -7)).toBe("B3");
  });
  it("and the score says which that is, as it sounds", () => {
    const tune = (key: string) => `X:1\nT:x\nM:4/4\nL:1/4\nK:${key}\nCDEF|[K:A]GABc|\n`;
    expect(["Eb", "Gm", "C", "none", "D"].map((key) => readScore(tune(key)).fifths)).toEqual([-3, -2, 0, 0, 2]);
    expect(readScore(transposed(tune("Eb"), 2)).fifths).toBe(-1);
  });
});
