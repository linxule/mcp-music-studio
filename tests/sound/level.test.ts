/** The level of a score, found from its notes. What it sounds like then is measured in a browser, by scripts/verify-keep.mjs. */
import fc from "fast-check";
import { expect, it } from "vitest";
import type { Sound } from "../../src/score/sounds.js";
import { levelFor, levelOf, loudnessOf } from "../../src/sound/level.js";
import { soon } from "../soon.js";

const decibels = (gain: number) => 20 * Math.log10(gain);
const note = fc.record({ program: fc.constantFrom(0, 12, 24, 32, 40, 46, 48, 56, 68, 73, 128), pitch: fc.integer({ min: 30, max: 87 }), at: fc.double({ min: 0, max: 20, noNaN: true }), hold: fc.double({ min: 0.05, max: 4, noNaN: true }), gain: fc.double({ min: 0.5, max: 3, noNaN: true }), fades: fc.double({ min: 0.5, max: 3, noNaN: true }) });
const piece = (notes: object[], begins = 0) => ({ begins, sounds: notes.map((n, i): Sound => ({ id: i, voice: 0, release: 0.5, ...n }) as Sound) });

it("down as far as it takes, up by 6 dB at most and never over the highest point allowed", () => {
  fc.assert(fc.property(fc.double({ min: -60, max: 12, noNaN: true }), fc.double({ min: 0, max: 25, noNaN: true }), (loudness, crest) => {
    const gain = decibels(levelFor(loudness, loudness + crest));
    expect(loudness + gain).toBeLessThanOrEqual(-16 + 1e-9);
    if (gain > 0) { expect(gain).toBeLessThanOrEqual(6 + 1e-9); expect(loudness + crest + gain).toBeLessThanOrEqual(-1 + 1e-9); }
    if (loudness > -16) expect(loudness + gain).toBeCloseTo(-16, 9);
  }));
});

it("a score played harder is turned down by as much, whenever it begins, and in whatever order its notes come", () => {
  fc.assert(fc.property(fc.array(note, { minLength: 1, maxLength: 30 }), fc.double({ min: 1, max: 6, noNaN: true }), fc.integer({ min: -8, max: 8 }), (some, harder, later) => {
    // What is under -70 LUFS is silence, and played harder it would be none. So nothing here is as soft: they are loud, and begin and end at a millisecond, so that no sliver of one is alone in a block.
    const whole = (seconds: number) => Math.round(1000 * seconds) / 1000, notes = some.map((n) => ({ ...n, at: whole(n.at), hold: whole(n.hold), gain: 1000 * n.gain, fades: 1000 * n.fades }));
    const louder = notes.map((n) => ({ ...n, gain: n.gain * harder, fades: n.fades * harder })).reverse();
    const here = loudnessOf(piece(notes))!, there = loudnessOf(piece(louder))!, then = loudnessOf(piece(louder.map((n) => ({ ...n, at: n.at + later })), later))!;
    // A blow that falls just before a tenth of a second, or just after, is counted in one block more or less.
    expect(Math.abs(then.whole - there.whole)).toBeLessThan(2);
    expect(there.whole - here.whole).toBeCloseTo(decibels(harder), 6);
    expect(there.loudest - here.loudest).toBeCloseTo(decibels(harder), 6);
    expect(here.loudest).toBeGreaterThanOrEqual(here.whole - 1e-9);
  }));
});

it("a loud passage counts and a long silence does not", () => {
  const long = (at: number, gain: number) => ({ program: 40, pitch: 69, at, hold: 4, gain, fades: gain });
  const { whole } = loudnessOf(piece([long(0, 1)]))!;
  expect(loudnessOf(piece([long(0, 1), long(60, 1)]))!.whole).toBeCloseTo(whole, 0);
  // Half of the time at four times the gain.
  expect(loudnessOf(piece([long(0, 1), long(4, 4)]))!.whole - whole).toBeCloseTo(10 * Math.log10((1 + 4 ** 2) / 2), 0);
});

it("what is held evenly is the same as what nearly is, however long", () => {
  fc.assert(fc.property(fc.array(note.map((n) => ({ ...n, program: 40, fades: n.gain })), { minLength: 1, maxLength: 12 }), (notes) => {
    const [even, nearly] = [notes, notes.map((n) => ({ ...n, fades: n.gain * (1 + 1e-9) }))].map((all) => loudnessOf(piece(all))!);
    expect(even!.whole).toBeCloseTo(nearly!.whole, 5);
    expect(even!.loudest).toBeCloseTo(nearly!.loudest, 5);
  }));
});

it("every drum that there is has its weight, and that is the same wherever in a tenth of a second it is struck", () => {
  const row = (pitch: number, at = 0) => loudnessOf(piece(Array.from({ length: 40 }, (_, i) => ({ program: 128, pitch, at: at + 0.4 * i, hold: 0.1, gain: 1, fades: 1 }))));
  for (let pitch = 20; pitch < 100; pitch++) expect(row(pitch) === null, `key ${pitch}`).toBe(pitch < 28 || pitch > 87);
  for (const pitch of [36, 38, 42, 49, 72, 84]) for (const at of [0.03, 0.05, 0.08]) {
    const [here, between] = [row(pitch)!, row(pitch, at)!];
    expect(Math.abs(between.whole - here.whole), `key ${pitch} at ${at}`).toBeLessThan(0.2);
    // But for what still rings from the one before. Split between two tenths it would be 3 dB lower.
    if (pitch !== 84) expect(between.loudest, `key ${pitch} at ${at}`).toBeGreaterThan(here.loudest - 1);
  }
  // A crash rings on, a kick is over at once, and a bell tree has yet to begin.
  const more = (pitch: number) => row(pitch)!.whole - row(pitch)!.loudest;
  expect([more(49) > -2, more(36) < -5]).toEqual([true, true]);
});

it("nothing that sounds is left as it is, and a page of notes without an end is weighed in no time", () => {
  expect(levelOf(piece([]))).toBe(1);
  expect(levelOf(piece([{ program: 128, pitch: 24, at: 0, hold: 1, gain: 1, fades: 1 }]))).toBe(1);
  expect(levelOf(piece([{ program: 0, pitch: 60, at: 0, hold: 1, gain: 0, fades: 0 }]))).toBe(1);
  const endless = piece(Array.from({ length: 12_000 }, (_, i) => ({ program: 40, pitch: 60 + (i % 12), at: 0, hold: 40_000, gain: 1, fades: 1 }))), gain = soon(2000, () => levelOf(endless));
  expect(gain).toBeGreaterThan(0);
  expect(gain).toBeLessThan(0.1);
});
