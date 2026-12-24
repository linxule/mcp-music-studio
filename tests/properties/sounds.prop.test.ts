/** What is measured comes back from the index as it went in; and "shorter than this one" is shorter. */
import { met } from "../helpers/met";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import index from "../../src/strudel/sounds/index.json";
import { aboutSound, findSounds, type Found } from "../../src/strudel/sounds/find";
import { MEASURE_LENGTH, pack, unpack, type Measures } from "../../src/strudel/sounds/measures";

const measures: fc.Arbitrary<Measures> = fc.record({
  seconds: fc.oneof(fc.double({ min: 0, max: 40, noNaN: true }), fc.constant(Infinity)), attack: fc.double({ min: 0, max: 4000, noNaN: true }), bright: fc.double({ min: 20, max: 20_000, noNaN: true }),
  low: fc.double({ min: 0, max: 1, noNaN: true }), tone: fc.double({ min: 0, max: 1, noNaN: true }), pitch: fc.option(fc.double({ min: 0.1, max: 127, noNaN: true })),
  loud: fc.double({ min: -80, max: 6, noNaN: true }), top: fc.double({ min: 100, max: 24_000, noNaN: true }), grain: fc.double({ min: -90, max: 0, noNaN: true }), kilobytes: fc.double({ min: 0, max: 40_000, noNaN: true }),
});

describe("the index", () => {
  it("gives back what was measured, as nearly as it matters", () => {
    fc.assert(fc.property(measures, (m) => {
      const text = pack(m), back = unpack(text);
      expect(text).toHaveLength(MEASURE_LENGTH);
      expect(pack(back)).toBe(text);
      expect(back.pitch === null).toBe(m.pitch === null);
      if (m.pitch !== null) expect(Math.abs(back.pitch! - m.pitch)).toBeLessThanOrEqual(1 / 32);
      expect(back.seconds === Infinity).toBe(m.seconds === Infinity);
// Five is five or more.
      if (m.seconds >= 0.01 && m.seconds !== Infinity) expect(Math.abs(Math.log(back.seconds / Math.min(5, m.seconds)))).toBeLessThan(0.0502);
      if (m.kilobytes >= 1 && m.kilobytes <= 20_000) expect(Math.abs(Math.log2(back.kilobytes / m.kilobytes))).toBeLessThan(0.12);
      if (m.bright >= 80 && m.bright <= 12_000) expect(Math.abs(Math.log2(back.bright / m.bright))).toBeLessThan(0.06);
    }), { numRuns: 500 });
  });
});

const names = (index as unknown as [string, string, string][]).flatMap(([name, , text]) => Array.from({ length: text.length / MEASURE_LENGTH }, (_, i) => `${name}:${i}`));
const WORDS: Record<string, [of: (f: Found) => number, more: 1 | -1]> = {
  darker: [(f) => f.bright, -1], brighter: [(f) => f.bright, 1], shorter: [(f) => Math.min(8, f.seconds), -1], longer: [(f) => Math.min(8, f.seconds), 1],
};

/** All of a kind, asked for once. */
const kinds = new Map<string, Found[]>();
const allOf = (kind: string): Found[] => kinds.get(kind) ?? (kinds.set(kind, findSounds(kind, { most: 5000 }).sounds.filter((f) => f.kind === kind)), kinds.get(kind)!);

const seen = { moved: 0, atTheEnd: 0 };
describe("a comparison", () => {
  it("is true of the first that is found, wherever something of that kind can be", () => {
    fc.assert(fc.property(fc.constantFrom(...names), fc.constantFrom(...Object.keys(WORDS)), (like, word) => {
      const [of, more] = WORDS[word]!, model = aboutSound(like)!;
      const { sounds, unread } = findSounds(word, { like });
      expect(unread).toEqual([]);
      expect(sounds.length).toBeLessThanOrEqual(8);
      expect(new Set(sounds.map(({ write }) => write)).size).toBe(sounds.length);
      expect(sounds.some(({ write }) => write === model.write)).toBe(false);
      // What is found can be written.
      for (const found of sounds) expect(aboutSound(found.write)).toEqual(found);
      // The shortest clap of all has nothing shorter of its kind.
      const kin = allOf(model.kind).filter((f) => f.write !== model.write);
      if (!kin.some((f) => more * (Math.log2(of(f)) - Math.log2(of(model))) > 0.6)) { seen.atTheEnd++; return; }
      seen.moved++;
      expect(more * (of(sounds[0]!) - of(model)), `${word} than ${like}: ${sounds[0]!.write}`).toBeGreaterThan(0);
    }), { numRuns: 80 });
  });
  afterAll(() => { met({ moved: seen.moved, atTheEnd: seen.atTheEnd }); });
});
