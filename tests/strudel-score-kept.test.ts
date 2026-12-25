// What a pattern's scores were played to, while nobody hears the player and when somebody comes back.
import fc from "fast-check";
import { expect, it, vi } from "vitest";
// @ts-ignore -- no types published
import * as core from "@strudel/core";
import type { Instrument, Piece } from "../src/strudel/engine";
import { pieceOf } from "../src/strudel/piece";
import { Scores, type ScoresOptions } from "../src/strudel/score";
import { planOf } from "../src/strudel/score-plan";

const played = vi.hoisted(() => ({ times: 0, length: 4800, ms: 0 }));
vi.mock("../src/sound/render", () => ({ render: async (plan: { sounds: { pitch: number }[] }) => {
  played.times++;
  if (played.ms) await new Promise((done) => setTimeout(done, played.ms));
  return { length: played.length, duration: 0.1, numberOfChannels: 2, getChannelData: () => new Float32Array(4800).fill(0.1), first: plan.sounds[0]!.pitch };
} }));
/** What is heard is told by the first note of its tune. */
vi.mock("../src/strudel/sounds/recording", () => ({ recording: (find: () => { buffer: { first: number } }) => ({ play: () => find().buffer.first }) }));
vi.mock("../src/page/apart", () => ({ Apart: class { rest = () => {}; ask = async ({ abc, wishes }: { abc: string; wishes: object }) => planOf(abc, wishes); } }));

it("a score that the code has is still there when somebody comes back, and one that it has no more is given back", async () => {
  const problem = vi.fn<(message: string) => void>(), scores = new Scores({ samples: { folder: () => null }, register() {}, has: () => false, script: () => "", problem } as unknown as ScoresOptions);
  const piece: Piece = pieceOf({ code: "", cps: 0.5, parts: [], pattern: (core as any).s("tune") }), tune = (bar: string) => `X:1\nM:4/4\nL:1/4\nK:C\n${bar}|]\n`;
  /** What the engine does with a code: it runs, and then all that it plays of its scores is to be here. */
  const plays = async (bar: string) => { const before = played.times, run = scores.begin(); await run.score("tune", tune(bar)); run.end(piece); await scores.ready(piece, 0.5); return played.times - before; };
  expect(await plays("CDEF")).toBe(1);
  scores.rest();
  expect(await plays("CDEF")).toBe(0);
  // Somebody changes it. As long as they are there they may take that back.
  expect([await plays("GABc"), await plays("CDEF"), await plays("GABc")]).toEqual([1, 0, 0]);
  scores.rest();
  expect([await plays("GABc"), await plays("CDEF")]).toEqual([0, 1]);
  expect(problem).not.toHaveBeenCalled();
});

/** The page around the scores, as src/strudel/player.ts has it: codes that run, pieces that play, wait for their bar and give up. */
function page(megabytes: () => number) {
  type Code = { reads: { name: string; bar: string }[]; plays: string[]; late: string[]; cps: number };
  const LATE = 40, sounds = new Map<string, Instrument>(), problem = vi.fn<(message: string) => void>();
  const at = { piece: null as (Piece & { code: string }) | null, turn: null as Piece | null, cps: 0.5 };
  const scores = new Scores({ samples: { folder: () => null }, register: (name: string, it: Instrument) => sounds.set(name, it), has: () => false, script: () => "", problem, now: () => ({ cps: at.cps, pieces: [at.piece, at.turn].filter((it) => it !== null) }) } as unknown as ScoresOptions);
  /** The bar that a name means: to each piece, and to whoever plays now. */
  const needs = new Map<unknown, Map<string, string>>(), now = new Map<string, string>();
  const note = (sound: string, from: number) => ({ sound, from, to: from + 1, pitch: null, variant: 0, controls: {} });
  let last: Piece | null = null;
  return {
    at, now, problem, scores,
    get last() { return last; },
    /** Which bars were played, and what they take: the first bar tells them apart. */
    held: () => [...(scores as unknown as { takes: Map<string, { take: { buffer: AudioBuffer } | null }> }).takes].map(([key, { take }]) => ({ bar: /\n(\w+)\|\]/.exec((JSON.parse(key.slice(0, key.lastIndexOf("]") + 1)) as string[])[0]!)![1]!, bytes: take ? take.buffer.length * 8 : 0 })),
    /** Which bars the code that ran last has, and what plays or waits; and at how many tempi. */
    get tempi() { return new Set([at.cps, ...[last, at.piece, at.turn].flatMap((it) => it?.cps ?? [])]).size; },
    needed: () => new Set([last, at.piece, at.turn].flatMap((it) => [...((it && needs.get(it.pattern)) ?? [])]).flatMap(([name, bar]) => [bar, now.get(name)!])),
    async run({ reads, plays, late, cps }: Code): Promise<Piece> {
      played.length = megabytes() * 125_000;
      const run = scores.begin();
      for (const { name, bar } of reads) await run.score(name, `X:1\nM:4/4\nL:1/4\nK:C\n${bar}|]\n`);
      const piece = { code: "", cps, pattern: {}, parts: [], notes: (from: number, to: number) => ({ notes: [...plays.map((name) => note(name, 0)), ...late.map((name) => note(name, LATE))].filter((it) => it.from >= from && it.from < to) }) } as unknown as Piece & { code: string };
      const means = new Map([...plays.flatMap((name) => (now.has(name) ? [[name, now.get(name)!] as const] : [])), ...reads.map(({ name, bar }) => [name, bar] as const)]);
      needs.set(piece.pattern, means);
      last = piece;
      run.end(piece);
      await scores.ready(piece, at.cps);
      for (const [name, bar] of means) now.set(name, bar);
      return piece;
    },
    /** All its notes, up to the one that comes late, as the player asks for them ahead of the music. How many recordings had to be made for them. */
    async asks(piece: Piece): Promise<number> {
      const before = played.times;
      for (const it of piece.notes(0, 2 * LATE).notes) await sounds.get(it.sound)?.load?.({ atSeconds: 0, seconds: 2, pitch: null, variant: 0, cps: at.cps, controls: {} }, null as never);
      return played.times - before;
    },
  };
}

it("while a piece plays and its score waits for a bar at another tempo, both have their recordings, however large", async () => {
  const it = page(() => 60), code = (cps: number) => ({ reads: [{ name: "a", bar: "CDEF" }], plays: ["a"], late: [], cps });
  it.at.piece = (await it.run(code(0.5))) as typeof it.at.piece;
  it.at.turn = await it.run(code(0.4));
  expect(await it.asks(it.at.piece!)).toBe(0);
  // Its bar has come.
  it.at.piece = it.at.turn as typeof it.at.piece, it.at.turn = null, it.at.cps = 0.4;
  it.scores.forget();
  expect([it.held().length, await it.asks(it.at.piece!)]).toEqual([1, 0]);
});

it("whatever is edited, played, stopped and left alone: what is held is the last code's, or what plays, or there is room for it; and that is here at once", async () => {
  const NAMES = ["a", "b", "c"], some = fc.subarray(NAMES), MB = 1e6;
  const code = fc.record({ reads: fc.uniqueArray(fc.record({ name: fc.constantFrom(...NAMES), bar: fc.constantFrom("CDEF", "GABc", "EFGA", "cdef") }), { selector: (it) => it.name }), plays: some, late: fc.subarray(NAMES, { minLength: 2 }), cps: fc.constantFrom(0.4, 0.5, 0.625) })
    // What it plays may have been read by a code before it. What comes in late it reads itself.
    .map((it) => ({ ...it, late: it.late.filter((name) => it.reads.some((read) => read.name === name)) }));
  const step = fc.oneof(
    { weight: 5, arbitrary: fc.record({ do: fc.constantFrom("play" as const, "wait" as const, "show" as const), code }) },
    { weight: 5, arbitrary: fc.record({ do: fc.constantFrom("arrive" as const, "withdraw" as const, "stop" as const, "rest" as const, "faster" as const) }) },
  );
  let [full, rested, late] = [0, 0, 0];
  await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 3, maxLength: 20 }), fc.constantFrom(8, 30, 60), async (steps, size) => {
    const it = page(() => size), { at, scores } = it;
    const arrive = (piece: Piece) => { at.piece = piece as typeof at.piece; at.turn = null; at.cps = piece.cps ?? at.cps; scores.forget(); };
    for (const s of steps) {
      if ("code" in s) {
        const piece = await it.run(s.code);
        if (s.do === "wait" && at.piece) at.turn = piece, scores.forget();
        else if (s.do !== "show") arrive(piece);
      }
      if (s.do === "arrive" && at.turn) arrive(at.turn);
      if (s.do === "withdraw") at.turn = null, scores.forget();
      if (s.do === "stop" || s.do === "rest") at.piece = at.turn = null, scores.forget();
      if (s.do === "faster") at.cps *= 1.25, scores.forget();
      const { piece } = at, { last } = it;
      if (piece) await it.asks(piece);
      // Whoever comes back finds the code that ran last, with the score that comes in late.
      if (s.do === "rest" && last) {
        at.cps = last.cps!;
        if (await it.asks(last)) late++;
        scores.rest();
        expect(it.held().filter(({ bar }) => !it.needed().has(bar))).toEqual([]);
        expect(await it.asks(last)).toBe(0);
        rested++;
      }
      // Of each score that is needed one recording for each tempo. And as long as there is none of a tune, one of what its name meant before.
      const held = it.held().reduce((sum, { bytes }) => sum + bytes, 0), without = NAMES.filter((name) => it.now.has(name) && !it.held().some(({ bar }) => bar === it.now.get(name))).length;
      if (held > 90 * MB) full++;
      expect(held, s.do).toBeLessThanOrEqual(Math.max(96 * MB, (it.needed().size * it.tempi + without) * size * MB));
    }
    expect(it.problem).not.toHaveBeenCalled();
  }), { numRuns: 200 });
  expect(Math.min(full, rested, 4 * late), `${full} full, ${rested} rested, ${late} late`).toBeGreaterThan(20);
});

it("whatever is edited, mistaken, tapped, stopped or made faster, and however slow the net: what plays is never without a sound, and never has a tune of a code that was wrong or withdrawn", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("OfflineAudioContext", class {});
  const NAMES = ["a", "b", "c"], notes = [",,", ",", "", "'", "''"].flatMap((octave) => [..."CDEFGAB"].map((it) => it + octave));
  const step = fc.record({
    do: fc.constantFrom("edit" as const, "edit" as const, "edit" as const, "mistake" as const, "wait" as const, "tap" as const, "faster" as const, "stop" as const, "rest" as const),
    reads: fc.subarray(NAMES), plays: fc.subarray(NAMES, { minLength: 1 }), cps: fc.constantFrom(0.4, 0.5, null), ms: fc.constantFrom(0, 40, 700, 2000), then: fc.constantFrom(0, 1, 3, 12, 30),
    /** Whether the code before it is withdrawn, or only overtaken. */
    withdraws: fc.boolean(),
  });
  let [edits, meanwhile, overtaken, strikes] = [0, 0, 0, 0];
  await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 3, maxLength: 11 }), fc.constantFrom(8, 60), async (steps, size) => {
    type Heard = Piece & { names: string[]; own: Map<string, number>; score: ReturnType<Scores["begin"]>["score"] };
    const sounds = new Map<string, Instrument>(), at = { piece: null as Heard | null, turn: null as Heard | null, cps: 0.5 }, context = { currentTime: 0 };
    const scores = new Scores({ samples: { folder: () => null }, register: (name: string, it: Instrument) => sounds.set(name, it), has: () => false, script: () => "", problem() {}, now: () => ({ cps: at.cps, pieces: [at.piece, at.turn].filter((it) => it !== null) }) } as unknown as ScoresOptions);
    /** The first notes that each name may be heard with: of codes that were run to their end for somebody, and of taps. And whose turn it was last. */
    const right = new Map<string, Set<number>>(NAMES.map((name) => [name, new Set()])), heard: Promise<unknown>[] = [];
    let newest: Heard | null = null, asked = new AbortController(), running: Promise<unknown> = Promise.resolve(), rendering = 0, ended = 0;
    const tune = (first: string) => `X:1\nM:4/4\nL:1/4\nK:C\n${first}DEF|]\n`, pitch = (first: string) => planOf(tune(first)).sounds[0]!.pitch;
    const arrive = (piece: Heard) => { at.piece = piece; at.turn = null; at.cps = piece.cps ?? at.cps; scores.forget(); };
    const tick = async () => {
      for (const name of at.piece?.names ?? []) {
        const { piece } = at, may = new Set(right.get(name)), own = newest === piece ? piece!.own.get(name) : undefined;
        strikes++;
        if (rendering) meanwhile++;
        heard.push(Promise.resolve(sounds.get(name)!.play({ atSeconds: context.currentTime + 0.1, seconds: 2, pitch: null, variant: 0, cps: at.cps, controls: {} }, context as BaseAudioContext, null as never)).then((it) => {
          expect(it, `${name} is silent`).toEqual(expect.any(Number));
          expect(own === undefined ? [...may] : [own], name).toContain(it);
        }));
      }
      await vi.advanceTimersByTimeAsync(100);
      context.currentTime += 0.1;
    };
    for (const [i, s] of steps.entries()) {
      played.length = size * 125_000, played.ms = s.ms;
      const first = (name: string) => notes[3 * i + NAMES.indexOf(name)]!;
      await vi.advanceTimersByTimeAsync(1);
      if (s.do === "edit" || s.do === "mistake" || s.do === "wait") {
        if (s.withdraws) asked.abort();
        const { signal } = (asked = new AbortController()), before = running;
        const known = NAMES.filter((name) => s.reads.includes(name) || right.get(name)!.size), names = s.plays.filter((name) => known.includes(name));
        if (at.piece) edits++;
        const run = (async () => {
          await before;
          if (signal.aborted) return;
          const { score, end } = scores.begin();
          for (const name of s.reads) await score(name, tune(first(name)));
          if (s.do === "mistake") return end(null);
          const own = new Map(s.reads.map((name) => [name, pitch(first(name))]));
          const piece = { code: "", cps: s.cps, pattern: {}, parts: [], names, own, score, notes: () => ({ notes: names.map((sound) => ({ sound, from: 0, to: 1, pitch: null, variant: 0, controls: {} })) }) } as unknown as Heard;
          end(piece);
          ended = i;
          return piece;
        })();
        running = run;
        void run.then(async (piece) => {
          if (!piece) return;
          rendering++;
          await scores.ready(piece, at.cps, signal).finally(() => rendering--);
          if (signal.aborted || ended !== i) return void overtaken++;
          for (const [name, it] of piece.own) right.get(name)!.add(it);
          newest = piece;
          if (s.do === "wait" && at.piece) at.turn = piece; else arrive(piece);
        });
      }
      // Somebody touches the page, and what the piece does then reads a score.
      if (s.do === "tap" && at.piece) for (const name of s.reads) { right.get(name)!.add(pitch(first(name))); await at.piece.score(name, tune(first(name))); newest = null; }
      if (s.do === "faster") at.cps *= 1.25, scores.forget();
      if (s.do === "stop" || s.do === "rest") asked.abort(), (at.piece = at.turn = null), scores.forget();
      if (s.do === "rest") scores.rest();
      for (let n = 0; n < s.then; n++) await tick();
      if (at.turn && s.then > 3) arrive(at.turn);
    }
    for (let n = 0; n < 25; n++) await tick();
    await Promise.all(heard);
  }), { numRuns: 150 }).finally(() => { vi.useRealTimers(); vi.unstubAllGlobals(); played.ms = 0; });
  expect(Math.min(edits, meanwhile, overtaken, strikes), `${edits} edits, ${overtaken} overtaken, ${meanwhile} of ${strikes} notes while a new recording was on its way`).toBeGreaterThan(20);
});
