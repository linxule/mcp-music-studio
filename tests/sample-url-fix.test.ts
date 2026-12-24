import { describe, expect, it } from "vitest";
import { fixSampleUrl } from "../src/shared/sample-url-fix";

const STEINWAY =
  "https://raw.githubusercontent.com/sgossner/VCSL/master/Chordophones/Zithers/Grand%20Piano%2C%20Steinway%20B/Sus/JHPiano_Sus_Close_C4_vl4_rr1.wav";

describe("VCSL comma paths (silent in Chromium)", () => {
  it("routes a comma path to jsDelivr, and leaves everything else alone", () => {
    expect(fixSampleUrl(STEINWAY)).toBe(
      "https://cdn.jsdelivr.net/gh/sgossner/VCSL@master/Chordophones/Zithers/Grand%20Piano%2C%20Steinway%20B/Sus/JHPiano_Sus_Close_C4_vl4_rr1.wav",
    );
    const plain = "https://raw.githubusercontent.com/sgossner/VCSL/master/Idiophones/Struck%20Idiophones/Marimba/x.wav";
    expect(fixSampleUrl(plain)).toBe(plain);
    const dirt = "https://raw.githubusercontent.com/tidalcycles/Dirt-Samples/master/bd/a,b.wav";
    expect(fixSampleUrl(dirt)).toBe(dirt);
  });

  it("finds the toms that Strudel's list has in the wrong folder", () => {
    const vcsl = "https://raw.githubusercontent.com/sgossner/VCSL/master/", tom = "Struck%20Membranophones/Tom%201/";
    expect(fixSampleUrl(`${vcsl}${tom}Mallet/TomH_HitM_v2_rr1_Mid.wav`)).toBe(`${vcsl}Membranophones/${tom}Mallet/TomH_HitM_v2_rr1_Mid.wav`);
    // The others of that family are where they should be.
    const stick = `${vcsl}Membranophones/${tom}Stick/TomH_HitS_v2_rr1_Mid.wav`;
    expect(fixSampleUrl(stick)).toBe(stick);
  });
});
