/** The level of a pattern, found by listening to some of it. Here a note is a tone as loud as its gain, so that the truth is known. */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { loudnessOf, sums, Weighing } from "../src/hearing/loudness";
import { levelFor } from "../src/sound/level";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { STRUDEL_STYLES } from "../src/strudel-styles";
import type { Piece, RenderOptions } from "../src/strudel/engine";
import { alike } from "../src/strudel/even";
import { guess, Levels } from "../src/strudel/level";
import { TWELVE } from "../src/strudel/sounds/twelve";
import { run } from "./helpers/lanes";

const RATE = 8000;
const pieceOf = async (code: string): Promise<Piece> => (await run(code)).reading.piece;
/** All at one tempo a cycle, as the pieces here are. */
function tones(piece: Piece, { from, to, cps = 0.5, level = 1 }: RenderOptions): { buffer: AudioBuffer; seconds: number; notes: number } {
  const tempo = piece.tempo(from, to, cps), starts = [0];
  for (let c = from; c < to; c++) starts.push(starts.at(-1)! + 1 / tempo.findLast((t) => t.at <= c)!.cps);
  const at = (cycle: number) => { const c = Math.min(to - 1, Math.floor(cycle)); return starts[c - from]! + (cycle - c) * (starts[c - from + 1]! - starts[c - from]!); };
  const x = new Float32Array(Math.ceil(starts.at(-1)! * RATE)), { notes } = piece.notes(from, to);
  notes.forEach((n, k) => { for (let i = Math.round(at(n.from) * RATE); i < Math.min(x.length, at(n.to) * RATE); i++) x[i]! += 0.2 * n.gain * level * Math.sin((2 * Math.PI * (500 + 37 * (k % 7)) * i) / RATE); });
  return { buffer: { numberOfChannels: 1, sampleRate: RATE, length: x.length, getChannelData: () => x } as unknown as AudioBuffer, seconds: starts.at(-1)!, notes: notes.length };
}
const loudness = (buffer: AudioBuffer) => { const w = new Weighing(RATE); w.push(buffer.getChannelData(0)); const squares = w.done(); return loudnessOf(sums(squares, squares), 1).integrated; };
const levels = () => { const render = vi.fn(async (piece: Piece, options: RenderOptions) => tones(piece, options).buffer); return { render, levels: new Levels(render) }; };
const decibels = (gain: number) => 20 * Math.log10(gain);

it("two pieces are two, and a piece is itself when somebody has changed it", () => {
  const pieces = [...STRUDEL_GALLERY, ...TWELVE, ...STRUDEL_STYLES].map((p) => p.code), edits: ((code: string) => string)[] = [
    (code) => code.replace(/gain\(([\d.]+)\)/g, (_, x) => `gain(${+x / 2})`),
    (code) => code.replace(/^\$:/m, "_$:"),
    (code) => `${code}\n$: note("c4 e4 g4 a4 c5 a4 g4 e4 d4 f4 a4 c5 d5 c5 a4 f4").s("gm_epiano1").gain(.6)`,
    (code) => code.slice(0, (2 * code.length) / 3),
  ];
  expect(pieces.length).toBeGreaterThan(30);
  pieces.forEach((one, i) => {
    for (const other of pieces.slice(0, i)) expect(alike(one, other), `${one.slice(0, 200)}\n—\n${other.slice(0, 200)}`).toBe(false);
    for (const edit of edits) expect(alike(one, edit(one)), one.slice(0, 200)).toBe(true);
  });
  expect([alike('s("bd*4")', 's("bd*4, hh*8")'), alike('note("c4*4").s("sine").gain(20)', 'note("e4*4").s("sine").gain(.5)'), alike('s("bd*4")', 'note("c3 e3 g3").s("sawtooth")'), alike("", "")]).toEqual([true, true, false, true]);
});

describe("the level of a pattern", () => {
  it("is that of its first cycles, though only a few of them are heard", async () => {
    let leans = 0;
    const off: number[] = [], loud = fc.constantFrom("2", "3", "5", "8", "12"), rhythm = fc.constantFrom("a4", "a4*4", "a4 ~ a4 a4", "~ a4", "[a4 c5]*2");
    await fc.assert(fc.asyncProperty(fc.array(loud, { minLength: 1, maxLength: 7 }), fc.array(fc.oneof({ weight: 12, arbitrary: rhythm }, { weight: 1, arbitrary: fc.constant("~") }), { minLength: 1, maxLength: 5 }), fc.constantFrom("1", "2", "<1 2>", "<.5 .5 1>"), async (gains, rhythms, tempo) => {
      const piece = await pieceOf(`note("<${rhythms.map((r) => `[${r}]`).join(" ")}>").s("sine").gain("<${gains.join(" ")}>").cps("${tempo}")`), loop = gains.length * rhythms.length * tempo.split(" ").length;
      // As one hears it, round and round: of a loop of one second the first and the last block would decide.
      const whole = loudness(tones(piece, { from: 0, to: loop * Math.ceil(24 / loop) }).buffer);
      const found = await levels().levels.of(piece, 0.5);
      if (whole === null) return void expect(found).toBe(1);
      const by = decibels(found) - decibels(levelFor(whole, whole + 20));
      // A cycle that lies just where the measure begins to count is in it or not. Of many thousands the worst was off by 9.2,
      // and of a thousand 999 by less than 4. What this must not find is a level that belongs to another piece; how near it is on the whole, the shares below ask.
      expect(Math.abs(by)).toBeLessThan(12);
      if (rhythms.includes("~")) return;
      leans += by;
      off.push(Math.abs(by));
    }), { numRuns: 150 });
    expect(Math.abs(leans / off.length), "neither too loud on the whole nor too soft").toBeLessThan(0.25);
    off.sort((a, b) => a - b);
    expect(off.length).toBeGreaterThan(40);
    const share = (part: number) => off[Math.floor(part * (off.length - 1))]!;
    expect([share(0.5) < 0.4, share(0.9) < 1.5], [0.5, 0.9].map((part) => share(part).toFixed(2)).join(" ")).toEqual([true, true]);
  });

  it("is found once for a piece, by rendering at most a dozen seconds, far below the limiter", async () => {
    const { levels: all, render } = levels(), piece = await pieceOf('note("<a4 c5 e5>*4").s("sine").gain(6)');
    const [a, b] = await Promise.all([all.of(piece, 0.5), all.of(piece, 0.5)]);
    expect([a, all.known(piece), await all.of(await pieceOf('note("<a4 c5 e5>*4").s("sine").gain(6)'), 0.5)]).toEqual([b, b, b]);
    expect(render).toHaveBeenCalledTimes(1);
    const [, { from, to, level }] = render.mock.calls[0]!;
    expect([from, to, level! < 0.02]).toEqual([0, 6, true]);
    expect(b).toBeLessThan(0.7);
  });

  it("is that of its loud part, however late that comes and however short it is, and of a very soft piece too", async () => {
    const tone = (gains: string) => `note("a4*2").s("sine").gain("<${gains}>").cps(1)`;
    const pieces: Record<string, [code: string, cycles: number]> = {
      "loud from the 33rd cycle on": [tone(Array.from({ length: 300 }, (_, i) => (i < 32 ? 0.2 : 4)).join(" ")), 256],
      "a loop for a hundred cycles, and then loud": [tone("0.5!100 6!100"), 200],
      "loud for eight cycles of 128": [tone("0.3!60 9!8 0.3!60"), 128],
      "soft": [tone("0.01"), 8], "very soft": [tone("0.004"), 8],
    };
    for (const [name, [code, cycles]] of Object.entries(pieces)) {
      const piece = await pieceOf(code), { levels: all, render } = levels(), found = await all.of(piece, 1), { buffer } = tones(piece, { from: 0, to: cycles });
      const x = buffer.getChannelData(0), by = x.reduce((most, v) => Math.max(most, v), 0);
      // The measure itself takes nothing for silence that is only soft.
      x.forEach((v, i) => { x[i] = v / by; });
      const whole = loudness(buffer)! + 20 * Math.log10(by);
      expect(Math.abs(decibels(found) - decibels(levelFor(whole, whole + 3))), name).toBeLessThan(0.6);
      expect(render.mock.calls[0]![1].to, name).toBeLessThanOrEqual(6);
    }
  });

  it("listens to the fullest cycle of all, where the highest point is", async () => {
    const { levels: all, render } = levels(), piece = await pieceOf(`note("a4*4").s("sine").gain("<${Array.from({ length: 48 }, (_, i) => (i === 37 ? 1.7 : 1 + (i % 7) / 20)).join(" ")}>")`);
    await all.of(piece, 0.5);
    expect(Math.max(...render.mock.calls[0]![0].notes(0, 6).notes.map((n) => n.gain))).toBe(1.7);
  });

  it("before anything is known it is guessed: at once, from eight cycles, rather too soft, and never up", async () => {
    let read = 0;
    const counted = async (code: string) => { const piece = await pieceOf(code); return Object.create(piece, { notes: { value: (...args: Parameters<Piece["notes"]>) => (read++, piece.notes(...args)) } }) as Piece; };
    const loud = await counted('note("[a3,c4,e4]*4").s("sawtooth").gain(2)'), first = await guess(loud, 0.5);
    expect(read).toBe(8);
    expect([first < 0.5, first > 0.05]).toEqual([true, true]);
    expect(await guess(await pieceOf('note("a4").s("sine").gain(.02)'), 0.5)).toBe(1);
    expect(await guess(await pieceOf('note("~").s("sine")'), 0.5)).toBe(1);
    // What is driven is loud however little goes in.
    expect(await guess(await pieceOf('note("a2*8").s("sawtooth").gain(.2).distort(4)'), 0.5)).toBeLessThan(0.5);
    // Full noise is loud; brown noise is not, nor is a crackle, which is mostly silence. A sound can have any name.
    const bed = async (sound: string) => guess(await pieceOf(`s("${sound}").gain(3)`), 0.5);
    expect(await bed("white")).toBeLessThan(0.4);
    expect([await bed("brown"), await bed("crackle"), await bed("crackle:0").then(() => bed("constructor"))]).toEqual([1, 1, 1]);
    expect(await guess(await pieceOf('s("crackle").density(100).gain(3)'), 0.5)).toBeCloseTo(await bed("white"), 6);
    // It looks ahead: this one is loud from the 17th cycle on.
    expect(await guess(await pieceOf('note("a4*4").s("sawtooth").gain("<.05!16 4!48>")'), 0.5)).toBeLessThan(0.5);
    expect(await guess(Object.create(loud, { code: { value: 'say("hello")' } }) as Piece, 0.5)).toBe(1);
  });

  it("two pieces are looked for side by side, and one that fails is tried again", async () => {
    const { levels: all, render } = levels(), [one, two] = [await pieceOf('note("a4*4").s("sine").gain(6)'), await pieceOf('note("a4*4").s("sine").gain(12)')];
    const [a, b] = await Promise.all([all.of(one, 0.5), all.of(two, 0.5)]);
    expect(decibels(a / b)).toBeCloseTo(6, 0);
    const third = await pieceOf('note("a4*8").s("sine").gain(6)');
    render.mockRejectedValueOnce(new Error("no more memory"));
    expect([await all.of(third, 0.5), all.known(third)]).toEqual([await guess(third, 0.5), undefined]);
    expect(await all.of(third, 0.5)).toBeLessThan(0.7);
  });

  it("is looked for no further when nobody waits for it, and goes on for whoever still does", async () => {
    const { levels: all, render } = levels(), piece = await pieceOf('note("a4*4").s("sine").gain(6)'), [one, two, three] = [1, 2, 3].map(() => new AbortController());
    const [a, b] = [one, two].map((who) => all.of(piece, 0.5, who!.signal).then((level) => level, () => "given up"));
    one!.abort();
    expect([await a, typeof await b]).toEqual(["given up", "number"]);
    const other = await pieceOf('note("a4*8").s("sine").gain(6)'), c = all.of(other, 0.5, three!.signal).then((level) => level, () => "given up");
    three!.abort();
    expect([await c, all.known(other), render.mock.calls.length]).toEqual(["given up", undefined, 1]);
    // Whoever asks then has not to live with that.
    expect(await all.of(other, 0.5)).toBeLessThan(0.7);
  });

  it("stays as it is with a voice or a microphone; what waits for a hand is weighed as it sounds untouched", async () => {
    const { levels: all, render } = levels(), loud = 'note("a4*4").s("sine").gain(6)', piece = await pieceOf(loud), as = (code: string) => all.of(Object.create(piece, { code: { value: code } }) as Piece, 0.5);
    for (const code of [`stack(${loud}, say("hello"))`, `sing(["la"], "c4")\n${loud}`, `${loud}.lpf(mic().range(200, 2000))`]) expect(await as(code), code).toBe(1);
    expect(render).not.toHaveBeenCalled();
    for (const code of [`onTap(() => {})\n${loud}`, `${loud}.lpf(mousex.range(200, 2000))`, `${loud}.gain(pad('hit'))`, `${loud}.lpf(tilt().x)`, `sing: ${loud}`, `// say("hello")\n${loud}`, `${loud}.color("mic()")`]) expect(await as(code), code).toBeLessThan(0.7);
  });

  it("nothing at all is left as it is", async () => {
    const { levels: all, render } = levels();
    expect([await all.of(await pieceOf('note("~").s("sine")'), 0.5), await all.of(await pieceOf('note("a4").s("sine").gain(0)'), 0.5)]).toEqual([1, 1]);
    expect(render).not.toHaveBeenCalled();
  });
});
