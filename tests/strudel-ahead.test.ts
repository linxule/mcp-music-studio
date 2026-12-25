/** Read a cycle at a time, a piece is what it is when it is read at once. */
import fc from "fast-check";
import { expect, it } from "vitest";
import { notesOf, tempoReader } from "../src/strudel/ahead";
import { run } from "./helpers/lanes";

const CODES = [
  'stack(note("<c3 e3>*4").s("piano").cps("<.5 .5 .8 1.2 .7>"), s("bd*4, [~ hh?]*4"))', 's("bd(3,8)").loopAt(3).late(.013)', 'setcps(.7)\nnote("c3 [e3 g3]*3").slow(2.5).every(3, x => x.rev()).gain(rand)',
  'stack(note("c5*8").chop(3), pure({ cps: 0.4 }).slow(7), pure({ cps: 0.9 }).slow(7).late(2.25))', '$: note("[c3,e3,g3]/4").s("sawtooth")\n$: s("hh*16").swingBy(1/3, 4)',
];

it("has the same notes in the same order, and the same tempi, wherever one begins and ends", async () => {
  await fc.assert(fc.asyncProperty(fc.constantFrom(...CODES), fc.integer({ min: 0, max: 5 }), fc.double({ min: 0.1, max: 20, noNaN: true }), fc.double({ min: 0.3, max: 2, noNaN: true }), async (code, from, long, cps) => {
    const { piece } = (await run(code)).reading, to = from + long, tempi = piece.tempo(from, to, cps), tempoOf = tempoReader();
    expect(await tempoOf(piece, from, to, cps)).toEqual(tempi);
    // Again, and shorter: what has been read is remembered.
    expect(await tempoOf(piece, from, from + long / 2, cps)).toEqual(piece.tempo(from, from + long / 2, cps));
    const [slow, once] = [await notesOf(piece, from, to, tempi), piece.notes(from, to, { cps: tempi })], said = (all: typeof once) => all.notes.map(({ from, to, pitch, sound, gain }) => [from, to, pitch, sound, gain]);
    expect([said(slow), slow.until, slow.problem]).toEqual([said(once), once.until, once.problem]);
  }), { numRuns: 60 });
});

it("asks a tempo that hangs on a slider anew for the next file, and not in the middle of one", async () => {
  const { piece } = (await run('globalThis.slides = 0.5\nnote("c3 e3").cps(signal(() => globalThis.slides))')).reading, one = tempoReader(), slide = (to: number) => void ((globalThis as unknown as { slides: number }).slides = to);
  expect(await one(piece, 0, 4)).toEqual([{ at: 0, cps: 0.5 }]);
  slide(1);
  expect([await one(piece, 0, 4), await tempoReader()(piece, 0, 4)]).toEqual([[{ at: 0, cps: 0.5 }], [{ at: 0, cps: 1 }]]);
});

it("says where a pattern throws", async () => {
  const { piece } = (await run('note("c3*2").withValue((v) => v).fmap((v) => v)')).reading, wrong = { ...piece, notes: (from: number, to: number) => (from >= 3 ? { notes: [], until: from, problem: "no" } : piece.notes(from, to)) };
  expect(await notesOf(wrong, 0, 8, [{ at: 0, cps: 0.5 }])).toMatchObject({ until: 3, problem: "no", notes: { length: 6 } });
});
