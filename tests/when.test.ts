import fc from "fast-check";
import { expect, test } from "vitest";
import { carried } from "../src/pattern/other-sound";
import { inTime, written } from "../src/pattern/played";
import { lateBy } from "../src/pattern/when";

test("the same hands give the same line, however late the page comes round to each press", () => {
  const cps = 0.5, heard = (ms: number) => (ms / 1000) * cps;
  // When each key went down, and how long the page took until it had dealt with that and with its release.
  const hand = fc.uniqueArray(fc.nat(31), { minLength: 3, maxLength: 12 }).map((places) => places.sort((a, b) => a - b).map((at) => ({ down: 9000 + at * 125, up: 9000 + at * 125 + 90 })));
  fc.assert(fc.property(hand, fc.array(fc.nat(300), { minLength: 24, maxLength: 24 }), (keys, delays) => {
    const struck = (delay: (i: number) => number) => keys.map(({ down, up }, i) => {
      const when = (made: number, now: number) => heard(now) - lateBy({ timeStamp: made }, now) * cps;
      return { word: ["c4", "e4", "g4"][i % 3]!, from: when(down, down + delay(2 * i)), to: when(up, up + delay(2 * i + 1)) };
    });
    expect(written(inTime(struck((i) => delays[i]!), cps)!, true)).toBe(written(inTime(struck(() => 0), cps)!, true));
  }), { numRuns: 300 });
});

test("without an event, or with one that goes by another clock, a press is made now", () => {
  expect([lateBy(undefined, 5000), lateBy({ timeStamp: 0 }, 5000), lateBy({ timeStamp: 1.7e12 }, 5000), lateBy({ timeStamp: 4900 }, 5000)]).toEqual([0, 0, 0, 0.1]);
});

test("an edit is carried to where its words are now, or not at all", () => {
  const of = 'setcps(0.5)\nkeys: note("c4").s("piano")\nbass: note("c2").s("saw")', from = of.indexOf("piano"), edits = [{ from, to: from + 5, insert: "marimba" }];
  const made = (now: string) => { const all = carried(edits, of, now); return all && all.reduceRight((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), now); };
  expect(made(of)).toBe(of.replace("piano", "marimba"));
  expect(made(of.replace("0.5", "0.625"))).toBe(of.replace("0.5", "0.625").replace("piano", "marimba"));
  expect(made(of.replace("saw", "sawtooth"))).toBe(of.replace("saw", "sawtooth").replace("piano", "marimba"));
  expect(made(of.replace("piano", "organ"))).toBeNull();
  expect(made(of.replace("0.5", "0.625").replace("saw", "sawtooth"))).toBeNull();
});
