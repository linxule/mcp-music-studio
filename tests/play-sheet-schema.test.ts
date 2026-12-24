/** @file What play-sheet-music's schema promises, against what the player does. */
import { describe, expect, it } from "vitest";
import { playSheetInputSchema } from "../src/shared/tool-defs";
import { SWING_MAX, SWING_STRAIGHT } from "../src/music-logic";

const shape = playSheetInputSchema.shape;

function accepts(field: keyof typeof shape, value: unknown): boolean {
  return shape[field].safeParse(value).success;
}

it("wants a score: a misspelt name does not play another tune", () => {
  for (const args of [{}, { abc: "X:1\nK:C\nCDEF|" }, { notation: "CDEF|" }]) expect(playSheetInputSchema.safeParse(args).success).toBe(false);
});

describe("playSheetInputSchema.swing", () => {
  it("stops at the maximum", () => {
    expect(accepts("swing", SWING_MAX)).toBe(true);
    expect(accepts("swing", 76)).toBe(false);
    expect(accepts("swing", 100)).toBe(false);
  });

  it("still accepts the legacy 0 = straight convention", () => {
    // Kept over a hard `.min(50)` so callers written against the old schema
    // get a no-op rather than a validation error.
    expect(accepts("swing", 0)).toBe(true);
    expect(accepts("swing", 33)).toBe(true);
    expect(accepts("swing", -1)).toBe(false);
  });

  it("documents the real anchor points and the meter requirement", () => {
    const description = shape.swing.description ?? "";
    expect(description).toContain(String(SWING_STRAIGHT));
    expect(description).toContain(String(SWING_MAX));
    expect(description).toMatch(/x\/4 or x\/8/);
    // The old text called 33 a "light swing"; anything up to 50 is straight.
    expect(description).not.toMatch(/33/);
  });
});

describe("playSheetInputSchema.drumIntro", () => {
  it("accepts whole bars of count-in, 0 through 8", () => {
    expect(accepts("drumIntro", 0)).toBe(true);
    expect(accepts("drumIntro", 4)).toBe(true);
    expect(accepts("drumIntro", 8)).toBe(true);
    expect(accepts("drumIntro", 9)).toBe(false);
    expect(accepts("drumIntro", -1)).toBe(false);
    expect(accepts("drumIntro", 1.5)).toBe(false);
  });

  it("is optional", () => {
    expect(accepts("drumIntro", undefined)).toBe(true);
  });

  it("says what plays it, with a style and without", () => {
    expect(shape.drumIntro.description ?? "").toMatch(/style's drum kit, or a click without a style/);
  });
});

describe("playSheetInputSchema.transpose", () => {
  it("promises a notation change, not an audio-only shift", () => {
    const description = shape.transpose.description ?? "";
    expect(description).toMatch(/key signature/i);
    expect(description).not.toMatch(/%%MIDI/);
  });
});

describe("playSheetInputSchema.title", () => {
  it("describes both places the title is now actually used", () => {
    const description = shape.title.description ?? "";
    expect(description).toMatch(/header/i);
    expect(description).toMatch(/filename|download/i);
  });
});
