/** What a piece has said by the time it takes over in its middle. */
import * as core from "@strudel/core";
import { mini } from "@strudel/mini";
import { expect, it } from "vitest";
import type { Pattern, Piece } from "../src/strudel/engine.js";
import { Past } from "../src/strudel/past.js";
import { pieceOf } from "../src/strudel/piece.js";

const { note, s, stack } = core as unknown as Record<string, (...args: unknown[]) => Pattern>, m = mini as (text: string) => Pattern;
const piece = (pattern: unknown, code = ".djf(") => pieceOf({ code, cps: 1, parts: [], pattern: pattern as Pattern }) as Piece;
async function said(pattern: unknown, cycle: number, { looked = cycle, code }: { looked?: number; code?: string } = {}) {
  const past = new Past(piece(pattern, code), 1);
  await past.look(looked);
  return past.at(cycle);
}
const filters = async (...args: Parameters<typeof said>) => Object.fromEntries((await said(...args)).filters);

it("the filter of an orbit is what the last note before that moment has said, on each orbit by itself", async () => {
  const pattern = stack!(note!(m("c3 e3")).djf(m("<.1 .3>")), note!("c5").slow(8).clip(0.1).djf(0.8).orbit(2), s!("bd*4").orbit(3));
  expect(await filters(pattern, 4)).toEqual({ 1: 0.3, 2: 0.8 });
  expect(await filters(pattern, 5)).toEqual({ 1: 0.1, 2: 0.8 });
});

it("what begins at that very moment says it itself", async () => {
  expect(await filters(note!("c3").djf(m("<.1 .3>")), 0)).toEqual({});
});

it("a note that goes on has said it when it began, however long ago", async () => {
  expect(await filters(note!("c3").slow(100).djf(m("<.1 .3>")), 3)).toEqual({ 1: 0.1 });
  expect(await filters(note!("c3").slow(100).djf(m("<.1 .3>")), 51)).toEqual({ 1: 0.1 });
  const { held, begun } = await said(note!("c3").slow(100).gain(m("<.1 .3>")), 51, { code: "" });
  expect([held[0]!.controls.gain, begun(held[0]!).controls.gain]).toEqual([0.3, 0.1]);
});

it("a filter that changes while a note goes on is what it was when the note began, for only that is played", async () => {
  for (const at of [1, 2.5]) expect(await filters(note!("c3").djf(m("<.1 .3 .8 .5>*4")), at)).toEqual({ 1: 0.1 });
  const past = new Past(piece(note!("c3").slow(2).djf(m("<.1 .3>*4"))), 1);
  expect([Object.fromEntries(past.between(0, 1)), Object.fromEntries(past.between(1, 2))]).toEqual([{ 1: 0.1 }, {}]);
  const { held, begun } = await said(note!("c3").slow(4).gain(m("<.1 .3>*4")), 2.6, { code: "" });
  expect([held[0]!.controls.gain, begun(held[0]!).controls.gain]).toEqual([0.1, 0.1]);
  const later = await said(note!("c3").slow(4).gain(m("<.1 .3>*4")), 0.8);
  expect([later.held[0]!.controls.gain, later.begun(later.held[0]!).controls.gain]).toEqual([0.3, 0.1]);
});

it("of two that begin together the later one in the code is right, whatever their pitch", async () => {
  for (const [first, second] of [["c3", "c6"], ["c6", "c3"]]) expect(await filters(stack!(note!(first).djf(0.1), note!(second).djf(0.8)), 2)).toEqual({ 1: 0.8 });
});

it("the music goes on while somebody looks", async () => {
  expect(await filters(note!("c3*4").djf(m("<.1 .3>")), 6.4, { looked: 5.9 })).toEqual({ 1: 0.1 });
});

it("it says so if there was no time to look at everything, and asks nothing where the code has no filter", async () => {
  const pattern = note!("c3").djf(0.1).slow(16), unseen = new Past(piece(pattern), 1);
  void unseen.look(15);
  expect([unseen.at(15).all, (await said(pattern, 15)).all]).toEqual([false, true]);
  let asked = 0;
  const count = { queryArc: (...args: Parameters<Pattern["queryArc"]>) => (asked++, note!("c3").queryArc(...args)) } as unknown as Pattern;
  expect((await said(count, 15, { code: 'note("c3")' })).all).toBe(true);
  expect(asked).toBeLessThan(3);
});

it("a pattern that throws has said nothing", async () => {
  const { held, filters: found } = await said({ queryArc() { throw new Error("no"); } }, 5);
  expect([held, [...found]]).toEqual([[], []]);
});

it("of a stretch it says the filters that are set in it, and not those that stood before", () => {
  const between = (pattern: unknown, from: number, to: number, code?: string) => Object.fromEntries(new Past(piece(pattern, code), 1).between(from, to));
  const held = stack!(note!("c3").slow(100).djf(0.2), note!("c5 ~").djf(m("<.1 .3 .8>")), note!("c5").djf(0.5).slow(8).orbit(2));
  expect([between(held, 1, 2), between(held, 1.25, 1.75), between(held, 0, 3), between(held, 1.6, 2.1)]).toEqual([{ 1: 0.3 }, {}, { 1: 0.8, 2: 0.5 }, { 1: 0.8 }]);
  expect(between(held, 1, 2, 'note("c3")')).toEqual({});
  // Whoever counts in seconds may come a hair after the note that begins there.
  expect(between(held, 1 + 1e-9, 1.5)).toEqual({ 1: 0.3 });
});

it("of a stretch that nobody heard it knows what still goes on, as it was when it began", () => {
  const since = (pattern: unknown, from: number, to: number) => new Past(piece(pattern, ""), 1).heldSince(from, to).map(({ from, to, pitch, controls }) => [from, to, pitch, controls.gain]);
  const chord = stack!(note!("c3").slow(4).gain(m("<.1 .3 .5 .7>")), note!(m("c5*8")).gain(1));
  // The long one began in it, the short ones are over, and what begins at its end has yet to be asked for.
  expect(since(chord, 3.9, 5)).toEqual([[4, 8, 48, 0.1]]);
  expect(since(chord, 4 + 1e-9, 5)).toEqual([[4, 8, 48, 0.1]]);
  // It began before, and has been handed on.
  expect([since(chord, 5, 6), since(chord, 3, 4)]).toEqual([[], []]);
});

it("two notes in unison are two, each with its own effects", () => {
  const both = stack!(note!("c3").slow(4).gain(0.1).cut(1), note!("c3").slow(4).gain(0.9).cut(2));
  const found = new Past(piece(both, ""), 1).heldSince(0, 1).map(({ controls: { gain, cut } }) => [gain, cut]);
  expect(found.sort()).toEqual([[0.1, 1], [0.9, 2]]);
});

it("a drone that began while the page slept for long is found, both of two in unison, and not one that had been handed on", () => {
  const since = (pattern: unknown, from: number, to: number) => new Past(piece(pattern, ""), 1).heldSince(from, to).map(({ from, to, controls }) => [from, to, controls.gain]);
  const drone = stack!(note!("c3").slow(40).gain(0.1), note!("c3").slow(40).gain(0.9), note!("e3").slow(3).gain(1));
  expect(since(drone, 0, 20)).toEqual([[0, 40, 0.1], [0, 40, 0.9], [18, 21, 1]]);
  expect(since(drone, 1, 20)).toEqual([[18, 21, 1]]);
  expect(since(drone, 39.5, 70)).toEqual([[40, 80, 0.1], [40, 80, 0.9], [69, 72, 1]]);
});
