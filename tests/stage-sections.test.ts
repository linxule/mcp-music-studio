/** A section of strings says by the name of its part which instrument it is, and by its notes if the name says nothing. */
import { expect, it } from "vitest";
import { SECTIONS } from "../src/stage/figures/bowed";
import { instrumentOf } from "../src/stage/instruments";

const kind = (label: string, low: number, high: number, program = 48) => instrumentOf({ program, low, high, label }).kind;

it("is what its part is called after", () => {
  for (const program of SECTIONS) {
    // The five parts of a string orchestra, as they are written for one.
    expect([["Violins I", 65, 81], ["Violins II", 59, 65], ["Violas", 55, 60], ["Cellos", 48, 67], ["Double Basses", 48, 55]].map(([label, low, high]) => kind(label as string, low as number, high as number, program)))
      .toEqual(["violin", "violin", "viola", "cello", "bass"]);
  }
});

it("is found by its notes if its name says nothing, or if what it is called after does not go so low", () => {
  for (const label of ["Strings", "String Ensemble 1", "Pad", ""]) expect([kind(label, 60, 80), kind(label, 48, 64), kind(label, 30, 50)], label).toEqual(["violin", "viola", "bass"]);
  expect(kind("Violins", 36, 50)).toBe("cello");
});

it("is nobody's name that plays another instrument", () => {
  expect(instrumentOf({ program: 73, low: 60, high: 80, label: "Cello" }).kind).toBe("flute");
});
