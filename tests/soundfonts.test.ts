/** @file The sound banks on offer. Each needs the layout src/sound/samples.ts asks for, and a percussion folder. */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SOUNDFONT,
  SOUNDFONTS,
  SOUNDFONT_NAMES,
  isSoundFontName,
} from "../src/music-logic";

describe("SOUNDFONTS", () => {
  it("exposes exactly the declared names", () => {
    expect(Object.keys(SOUNDFONTS).sort()).toEqual([...SOUNDFONT_NAMES].sort());
  });

  it("starts with FluidR3", () => {
    expect(DEFAULT_SOUNDFONT).toBe("default");
    expect(SOUNDFONTS.default.url).toBe(
      "https://paulrosen.github.io/midi-js-soundfonts/FluidR3_GM/",
    );
    expect(SOUNDFONTS.default.volumeMultiplier).toBe(3.0);
  });

  it("gives every bank an https base URL with a trailing slash", () => {
    for (const font of Object.values(SOUNDFONTS)) {
      expect(font.url.startsWith("https://")).toBe(true);
      expect(font.url.endsWith("/")).toBe(true);
      expect(font.label.length).toBeGreaterThan(0);
      expect(font.volumeMultiplier).toBeGreaterThan(0);
    }
  });

  it("only offers banks on a host already allowed by SHEET_CSP", () => {
    for (const font of Object.values(SOUNDFONTS)) {
      expect(new URL(font.url).origin).toBe("https://paulrosen.github.io");
    }
  });

  it("recognises valid names and rejects others", () => {
    expect(isSoundFontName("musyngkite")).toBe(true);
    expect(isSoundFontName("gleitz")).toBe(false);
  });
});
