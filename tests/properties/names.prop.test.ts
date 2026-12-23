import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findInstrument, isSoundFontName, isStyleName } from "../../src/music-logic";
import { readScore } from "../../src/score/read";
import { convertAbcToStrudel } from "../../src/shared/abc-to-strudel";
import { staticCheckStrudel } from "../../src/shared/strudel-static-check";

describe("names that come from outside", () => {
  it("never reach what every object inherits", () => {
    fc.assert(fc.property(fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype)), fc.constantFrom("", " ", "\t"), (key, pad) => {
      expect([findInstrument(pad + key + pad), isStyleName(key), isSoundFontName(key)]).toEqual([undefined, false, false]);
    }));
  });
});

describe("a converted tune", () => {
  const bar = fc.constantFrom("C D E F", "[CEG]2 z2", "(3cde f2", "{g}A2 B2", '"Am"A2 "D7"d2', "c4");
  it("has every bar of the original, rests of several bars too, in code that passes the checker", () => {
    fc.assert(fc.property(
      fc.constantFrom("C", "F#", "Bb", "Em", "Ddor"), fc.integer({ min: 0, max: 127 }), fc.array(bar, { minLength: 1, maxLength: 3 }), fc.integer({ min: 1, max: 4 }), fc.array(bar, { minLength: 1, maxLength: 3 }),
      (key, program, before, rest, after) => {
        const abcNotation = `X:1\nM:4/4\nL:1/4\nQ:1/4=120\n%%MIDI program ${program}\nK:${key}\n${before.join("|")}|Z${rest}|${after.join("|")}|\n`;
        const result = convertAbcToStrudel({ abcNotation }, readScore(abcNotation));
        if (!result.ok) throw new Error(result.error);
        expect(result.bars).toHaveLength(before.length + rest + after.length);
        expect(staticCheckStrudel(result.code)).toBeNull();
      },
    ), { numRuns: 200 });
  });
});
