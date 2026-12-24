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
