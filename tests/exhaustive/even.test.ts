// The level of what plays, through every short sequence of pieces that take over, changes, findings and interruptions.
// What is expected is said plainly: whose level it is, that it gets there, and that nothing ever swells or bangs on the way.
import fc from "fast-check";
import { expect, it } from "vitest";
import type { Piece } from "../../src/strudel/engine";
import { alike, type Entry, Even } from "../../src/strudel/even";
import { everySequence, LONG } from "./every";

/** An AudioParam as the standard has it: what was scheduled, and what that comes to at any moment. */
class Param {
  private events: { at: number; to: number; ramp: boolean }[] = [];
  private put(at: number, to: number, ramp: boolean): void { this.events.splice(this.events.findLastIndex((e) => e.at <= at) + 1, 0, { at, to, ramp }); }
  setValueAtTime(to: number, at: number): void { this.put(at, to, false); }
  exponentialRampToValueAtTime(to: number, at: number): void { this.put(at, to, true); }
  cancelScheduledValues(at: number): void { this.events = this.events.filter((e) => e.at < at); }
  value(t: number): number {
    const i = this.events.findLastIndex((e) => e.at <= t), before = this.events[i] ?? { at: 0, to: 1 }, next = this.events[i + 1];
    return next?.ramp ? before.to * (next.to / before.to) ** ((t - before.at) / (next.at - before.at)) : before.to;
  }
}

const steps = ["another, louder", "another, softer", "another in 2 s", "the one that waits is taken back", "a change", "a change that makes it loud", "back to what was before", "found", "1 s", "8 s", "stop and play", "the page is hidden, or seen again"] as const;
/** What a piece should have, and what is guessed: a loud piece is turned down. */
const KINDS = { loud: { own: 0.1, guess: 0.06 }, soft: { own: 1.8, guess: 1 }, middle: { own: 0.5, guess: 0.4 } };

/** All short ones, and then longer ones by chance, the same at every run. */
function* sequences() {
  yield* everySequence(steps, 4);
  yield* fc.sample(fc.array(fc.constantFrom(...steps), { minLength: 5, maxLength: 14 }), { numRuns: 1500, seed: 16 });
}

it("whose level it is, that it gets there, that it never swells, and that nobody looks for what nobody needs: every sequence of up to 4", LONG, async () => {
  let glided = 0, early = 0, came = 0;
  for (const sequence of sequences()) {
    const why = sequence.join(", "), known = new Map<string, number>(), searches: { piece: Piece; signal: AbortSignal; found: () => void }[] = [];
    let param = new Param(), now = 10, made = 0, hidden = false, playing = false, show = () => {}, landed = 0;
    const settle = async () => { for (let i = 0; i < 40; i++) await null; };
    const even = new Even({
      levels: {
        known: ({ code }) => known.get(code),
        of: ({ code }, _, signal) => known.has(code) ? Promise.resolve(known.get(code)!) : new Promise((resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason));
          searches.push({ piece: { code } as Piece, signal: signal!, found: () => { known.set(code, own(code)); resolve(own(code)); } });
        }),
      },
      guess: async ({ code }) => kind(code).guess,
      loudness: async ({ code }) => written(code),
      gain: () => ({ param: param as unknown as AudioParam, now }),
      cps: () => 0.5,
      seen: (signal) => new Promise((resolve, reject) => { signal.addEventListener("abort", () => reject(signal.reason)); if (!hidden) resolve(); else { const before = show; show = () => { before(); resolve(); }; } }),
    });
    const kind = (code: string) => KINDS[code.split(" ")[0] as keyof typeof KINDS], own = (code: string) => kind(code).own, piece = (kind: keyof typeof KINDS) => ({ code: `${kind} ${made++}` }) as Piece;
    /** What the notes tell of its loudness is off by up to 8 dB. */
    const written = (code: string) => -16 - 20 * Math.log10(own(code)) + 8 * ((Number(/\d+/.exec(code)) % 3) - 1), louder = () => written(heard.code) - written(whose.code) >= 3;
    /** The plain list: who is heard, and whose level that is. */
    let heard = piece("middle"), whose = heard, before = heard, fresh = true;
    const held: { waiting: { entry: Entry; piece: Piece; at: number; first: number } | null } = { waiting: null };
    const last = new Map<string, Piece>();
    const enter = async (it: Piece, bar: number | null, isOwn?: boolean) => {
      // Known, or a version of what was heard and as far from that as one guess is from the other, or the guess.
      const mine = last.get(it.code) ?? it, first = known.get(mine.code) ?? (known.has(whose.code) && alike(whose.code, mine.code) ? (own(whose.code) * kind(mine.code).guess) / kind(whose.code).guess : kind(mine.code).guess);
      const entry = await even.enter(it, { playing, waits: bar !== null, ...(isOwn === undefined ? {} : { own: isOwn }) });
      if (bar !== null) return void (held.waiting?.entry.leave(), held.waiting = { entry, piece: it, at: bar, first });
      held.waiting?.entry.leave(), held.waiting = null;
      land(entry, it, now + 0.1, isOwn !== false, first);
    };
    const land = (entry: Entry, it: Piece, at: number, brings: boolean, guessed: number) => {
      const loud = param.value(now), there = param.value(at), mine = last.get(it.code) ?? it, first = known.get(mine.code) ?? guessed;
      const gone = entry.another(at);
      // What plays keeps the gain it has.
      if (gone) param = new Param();
      entry.arrive(at, gone);
      // Of another piece nothing rings on, nor what would swell.
      if (playing && Math.abs(first / there / 1.41 - 1) > 1e-6) expect(gone, `${why}: what rings of the one before is let go`).toBe(brings && (!alike(heard.code, it.code) || first > 1.41 * there));
      if (gone) fresh = true;
      if (heard.code !== it.code) before = heard;
      heard = it;
      if (brings) whose = mine;
      last.set(it.code, whose);
      if (!brings) return;
      if (known.has(whose.code)) early++;
      // It begins there. Or, if that is a louder version of what plays, it is on its way: what rings of the one before does not swell.
      if (!playing || gone) expect(param.value(now), why).toBeCloseTo(first, 9);
      // One that takes over from another before that had a note of its own only has to get there.
      else if (at === landed) return;
      else if (first < loud) expect(param.value(at) / first, why).toBeCloseTo(1, 6);
      else expect(param.value(at + 0.1) / loud, why).toBeLessThan(1.85); // 26 dB a second, for two tenths
      landed = at;
    };
    /** A changed piece that is much louder than the one it was made from has got its own level, once both are known. */
    const grown = () => {
      if (even.whose.get(heard.code)!.code === whose.code) return;
      expect(even.whose.get(heard.code)!.code, why).toBe(heard.code);
      expect([known.has(heard.code), known.has(whose.code), own(whose.code) > 1.41 * own(heard.code), louder()], `${why}: it had grown`).toEqual([true, true, true, true]);
      whose = heard;
      last.set(heard.code, whose);
      came++;
    };
    const pass = (seconds: number) => {
      for (const end = now + seconds; now < end - 1e-9; now += 0.05) {
        if (held.waiting && held.waiting.at <= now + 0.1) { const { entry, piece, at, first } = held.waiting; held.waiting = null; land(entry, piece, at, true, first); }
        // 26 dB in a second is the most there is. Louder is only louder little by little, unless it begins.
        if (!fresh && !(param.value(now + 0.05) / param.value(now) < 1.2)) expect.fail(`${why}: it swells, ${param.value(now)} to ${param.value(now + 0.05)}`);
        fresh = false;
      }
    };
    await enter(heard, null);
    playing = true;
    await settle();
    expect(param.value(now), why).toBeCloseTo(0.4, 9);
    for (const step of sequence) {
      const asleep = hidden, sought = searches.length;
      if (step === "another, louder") await enter(piece("loud"), null, true);
      else if (step === "another, softer") await enter(piece("soft"), null);
      else if (step === "another in 2 s") await enter(piece(made % 2 ? "loud" : "soft"), now + 2, true);
      else if (step === "the one that waits is taken back") held.waiting?.entry.leave(), held.waiting = null;
      else if (step === "a change") await enter({ code: made++ % 2 ? `${heard.code} and more` : `${heard.code.split(" ")[0]} other${made}` } as Piece, null, false); // the page knows, whatever the texts say
      else if (step === "a change that makes it loud") await enter(piece("loud"), null, false);
      else if (step === "back to what was before") await enter({ code: before.code } as Piece, null, true);
      else if (step === "found") { const search = searches.find(({ signal, piece }) => !signal.aborted && !known.has(piece.code)); if (search) glided++, search.found(); }
      else if (step === "1 s") pass(1);
      else if (step === "8 s") pass(8);
      else if (step === "stop and play") {
        // What sounded stays behind with its gain. A key that is pressed now is as loud as before.
        const loud = param.value(now);
        param = new Param();
        even.stop();
        expect(param.value(now), `${why}: after Stop`).toBeCloseTo(loud, 9);
        held.waiting?.entry.leave(), held.waiting = null;
        await settle();
        expect(searches.every(({ signal, piece }) => signal.aborted || known.has(piece.code)), `${why}: nobody looks after Stop`).toBe(true);
        playing = false, fresh = true;
        await enter({ code: heard.code } as Piece, null);
        playing = true;
      } else if ((hidden = !hidden) === false) show(), show = () => {};
      await settle();
      if (asleep && hidden) expect(searches.length, `${why}: a page that nobody sees looks for nothing`).toBe(sought);
      grown();
      const wanted = [whose.code, held.waiting?.piece.code, heard.code];
      for (const { signal, piece } of searches) if (!signal.aborted && !known.has(piece.code)) expect(wanted, `${why}: nobody needs ${piece.code}`).toContain(piece.code);
      if (heard.code !== whose.code && !louder()) expect(searches.some((s) => s.piece.code === heard.code && !s.signal.aborted && !known.has(heard.code)), `${why}: a small change costs nothing`).toBe(held.waiting?.piece.code === heard.code);
    }
    // In the end the page is seen, everything is found, and it is where it should be; and a file has the same level.
    held.waiting?.entry.leave(), held.waiting = null;
    hidden = false, show();
    await settle();
    for (let i = 0; i < 4; i++) {
      for (const { signal, found } of searches) if (!signal.aborted) found();
      await settle();
    }
    grown();
    expect(louder() && own(whose.code) > 1.42 * own(heard.code), `${why}: nobody is left in the limiter`).toBe(false);
    pass(1);
    now += 60; // half a decibel a second, at the slowest
    expect(param.value(now), why).toBeCloseTo(own(whose.code), 9);
    expect(even.glide.at(now), why).toBeCloseTo(own(whose.code), 9);
    expect(await Promise.race([even.of(heard, 0.5), settle()]), why).toBe(own(whose.code));
  }
  expect(Math.min(glided, early, came)).toBeGreaterThan(100);
});

it("a version that brings its own level cuts no chord of the one before, and another piece does", async () => {
  const even = new Even({ levels: { known: () => 0.5, of: async () => 0.5 }, guess: async () => 0.5, loudness: async () => -16, cps: () => 0.5, seen: async () => {}, gain: () => ({ param: new Param() as unknown as AudioParam, now: 10 }) });
  const cuts = async (code: string, playing = true) => { const entry = await even.enter({ code } as Piece, { playing, waits: false, own: true }), another = entry.another(10); entry.arrive(10, another); return another; };
  await cuts('$: note("<[a3,c4,e4] g3>").s("sine").slow(4)', false);
  expect(await cuts('$: note("<[a3,c4,e4,g4] f3>").s("sine").slow(4)')).toBe(false);
  expect(await cuts('$: s("bd*4").bank("RolandTR909")')).toBe(true);
});

it("one that has grown gets there from where it begins, in a moment, also if that is known before its first note", async () => {
  let param = new Param();
  const level = new Map([["one", 0.5], ["one and drums", 0.1], ["other", 1.8]]), at = (seconds: number) => param.value(seconds);
  let now = 10;
  const even = new Even({
    levels: { known: ({ code }) => level.get(code), of: async ({ code }) => level.get(code)! },
    guess: async () => 1, loudness: async ({ code }) => -16 - 20 * Math.log10(level.get(code)!), cps: () => 0.5, seen: async () => {},
    gain: () => ({ param: param as unknown as AudioParam, now }),
  });
  const play = async (code: string, playing: boolean, own?: boolean) => {
    const entry = await even.enter({ code } as Piece, { playing, waits: false, ...(own === undefined ? {} : { own }) });
    // What plays keeps the gain it has.
    const anew = entry.another(now + 0.1);
    if (anew) param = new Param();
    entry.arrive(now + 0.1, anew);
  };
  const settle = async () => { for (let i = 0; i < 40; i++) await null; };
  await play("one", false);
  await play("one and drums", true, false);
  // Gone again before anybody could weigh it.
  await play("other", true, true);
  await settle();
  now = 20;
  expect(at(now)).toBeCloseTo(1.8, 9);
  const before = param;
  await play("one and drums", true, true);
  await settle();
  expect(before.value(30), "the one before keeps its level, for what still rings of it").toBeCloseTo(1.8, 9);
  expect(at(22.2), "it is there two seconds after its bar").toBeCloseTo(0.1, 9);

  now = 30;
  await play("one", true, true);
  await play("one and louder drums", true, false);
  level.set("one and louder drums", 0.05);
  await play("other", true, true);
  await settle();
  now = 40;
  even.stop();
  await play("one and louder drums", false);
  await settle();
  expect(at(40), "begun again it begins where it was heard, not where the other one was").toBeCloseTo(0.5, 9);
  expect(at(42.2)).toBeCloseTo(0.05, 9);
});
