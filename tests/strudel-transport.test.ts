import { describe, expect, it, vi } from "vitest";
// @ts-ignore -- no types published
import * as core from "@strudel/core";
// @ts-ignore -- no types published
import { mini } from "@strudel/mini";
import fc from "fast-check";
import { Past } from "../src/strudel/past";
import { pieceOf } from "../src/strudel/piece";
import { ahead, LATENCY, Transport } from "../src/strudel/transport";
import type { Pattern } from "../src/strudel/engine";

const { s, note, slowcat, stack } = core as any;
const piece = (pattern: Pattern, cps: number | null = null) => pieceOf({ code: "", cps, parts: [], pattern });

/** A clock that is moved by hand. */
function booth(away = () => false) {
  let seconds = 5, tick: (() => void) | null = null;
  const notes: { at: number; what: string; cps: number }[] = [], passed: [from: number, to: number, at: number][] = [], problems: string[] = [], onPlaying = vi.fn();
  const transport = new Transport({
    now: () => seconds,
    onNote: (hap, at, cps) => notes.push({ at: +(at - LATENCY - 5.01).toFixed(4), what: String((hap.value as any).s ?? (hap.value as any).note), cps }),
    onPassed: (from, to, at) => passed.push([Number(from), Number(to), +(at - LATENCY - 5.01).toFixed(4)]),
    onPlaying,
    away,
    onProblem: (message) => problems.push(message),
    setInterval: (f) => (tick = f),
    clearInterval: () => (tick = null),
  });
  const run = (time: number, step = 0.1) => { for (const end = seconds + time - 1e-9; seconds < end; ) { seconds += step; tick?.(); } };
  return { transport, notes, passed, problems, onPlaying, run, at: () => seconds - 5 };
}

it("a picture that looks ahead sees each piece on its side of the bar, and a note that rings across it once", () => {
  const turn = (what: string, at: number) => ({ piece: piece(s(mini(what))), at });
  const seen = ahead(piece(s(mini("bd cp")).slow(1.5)), [turn("hh*2", 1), turn("oh", 2)], stack).queryArc(0, 3) as any[];
  const starts = seen.filter((hap) => hap.hasOnset()).map((hap) => `${Number(hap.whole.begin)} ${hap.value.s}`).sort();
  expect(starts).toEqual(["0 bd", "0.75 cp", "1 hh", "1.5 hh", "2 oh"]);
  expect(seen.filter((hap) => hap.value.s === "cp").every((hap) => Number(hap.whole.end) === 1.5)).toBe(true);
});

describe("the transport", () => {
  it("hands on each note once, when it is due", () => {
    const { transport, notes, run, onPlaying } = booth();
    transport.play(piece(s(mini("bd hh sd hh"))));
    run(4);
    expect(notes.slice(0, 8).map((n) => [n.at, n.what])).toEqual([[0, "bd"], [0.5, "hh"], [1, "sd"], [1.5, "hh"], [2, "bd"], [2.5, "hh"], [3, "sd"], [3.5, "hh"]]);
    expect(onPlaying.mock.calls).toEqual([[true]]);
    transport.stop();
    const before = notes.length;
    run(1);
    expect(notes.length).toBe(before);
    expect(onPlaying.mock.calls).toEqual([[true], [false]]);
    expect([transport.heard(), transport.asked(), transport.playing]).toEqual([null, null, false]);
  });

  it("hands on every note in time on a page that nobody sees, though that is woken once a second, and when somebody looks again", () => {
    let away = false;
    const { transport, notes, run, at } = booth(() => away), late: number[] = [];
    const goOn = (times: number, step: number) => { for (let i = 0; i < times; i++) { const before = notes.length; run(step, step); late.push(...notes.slice(before).filter((n) => n.at + LATENCY < at() - 0.01).map((n) => n.at)); } };
    transport.play(piece(s(mini("hh*8"))));
    goOn(20, 0.1);
    away = true;
    goOn(1, 0.001); // told at once
    goOn(20, 1);
    away = false;
    goOn(20, 0.1);
    expect(late).toEqual([]);
    expect(notes.length).toBeGreaterThan(24 * 4);
    expect(notes.map((n) => n.at)).toEqual(notes.map((_, i) => i / 4));
  });

  it("hands over no further ahead when somebody has come back than before they went, however long the timer waited meanwhile", () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 0.05, max: 3, noNaN: true }), { minLength: 1, maxLength: 12 }), fc.constantFrom(0.001, 0.1, 1), (waits, back) => {
      let away = false;
      const { transport, run, at } = booth(() => away), reach = () => { let most = 0; for (let i = 0; i < 20; i++) run(0.1), most = Math.max(most, transport.asked()! / transport.cps - at()); return most; };
      transport.play(piece(s("hh")));
      const before = reach();
      away = true;
      for (const wait of waits) run(wait, wait);
      away = false;
      run(back, back);
      run(2); // what was handed over for nobody to look at
      // It goes in steps of a twentieth of a second.
      expect(reach()).toBeLessThan(before + 0.051);
    }), { numRuns: 30 });
  });

  it("asks for the same notes however irregular the timer is", () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 0.01, max: 0.19, noNaN: true }), { minLength: 5, maxLength: 40 }), (steps) => {
      const a = booth(), b = booth(), it = () => piece(stack(note(mini("c3*7 e3")).slow(3), s(mini("hh(5,8)"))));
      a.transport.play(it());
      b.transport.play(it());
      for (const step of steps) a.run(step, step);
      const until = a.at();
      b.run(until);
      const heard = (x: typeof a) => x.notes.filter((n) => n.at < until - 0.1);
      expect(heard(a)).toEqual(heard(b));
    }), { numRuns: 12 });
  });

  it("follows a tempo that the notes change, from the very note", () => {
    const { transport, notes, run } = booth();
    transport.play(piece(slowcat(s(mini("a b")).cps(1), s(mini("c d")).cps(0.25), s("e").cps(2))));
    run(6);
    expect(notes.slice(0, 6).map((n) => [n.at, n.what, n.cps])).toEqual([[0, "a", 1], [0.5, "b", 1], [1, "c", 0.25], [3, "d", 0.25], [5, "e", 2], [5.5, "a", 1]]);
  });

  it("goes over to another piece on its bar, tempo and all", () => {
    const { transport, notes, run } = booth(), arrived = vi.fn(() => notes.length);
    transport.play(piece(s(mini("a b"))));
    run(1);
    transport.play(piece(s(mini("x y")), 1), { at: 2, onArrive: arrived });
    run(1);
    expect(arrived).not.toHaveBeenCalled();
    expect(transport.cps).toBe(0.5);
    run(4);
    expect(notes.slice(0, 7).map((n) => [n.at, n.what, n.cps])).toEqual([[0, "a", 0.5], [1, "b", 0.5], [2, "a", 0.5], [3, "b", 0.5], [4, "x", 1], [4.5, "y", 1], [5, "x", 1]]);
    // Told before the first of the new notes was asked for.
    expect(arrived.mock.results).toEqual([{ type: "return", value: 4 }]);
  });

  it("gives everybody the bars before the next one's", () => {
    const { transport, notes, run } = booth();
    transport.play(piece(s("a")));
    transport.play(piece(s("late")), { at: 3 });
    transport.play(piece(s("b"), 1), { at: 1 });
    transport.play(piece(s("c")), { at: 3 });
    transport.play(piece(s("d")), { at: 4 });
    run(8);
    expect(notes.slice(0, 5).map((n) => [n.at, n.what])).toEqual([[0, "a"], [2, "b"], [3, "b"], [4, "c"], [5, "d"]]);
  });

  it("changes at once when no bar is given, or it has gone by", () => {
    for (const at of [undefined, 0]) {
      const { transport, notes, run } = booth();
      transport.play(piece(s(mini("a*8"))));
      run(1);
      transport.play(piece(s(mini("b*8"))), { at });
      run(1);
      const first = notes.findIndex((n) => n.what === "b");
      expect(notes[first]!.at).toBeGreaterThan(0.99);
      expect(notes[first]!.at).toBeLessThan(1.5);
      expect(notes.slice(first).every((n) => n.what === "b")).toBe(true);
    }
  });

  it("says when the first note of who takes over is due, on a bar, at once, and with another tempo just set", () => {
    fc.assert(fc.property(fc.double({ min: 0.3, max: 3, noNaN: true }), fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }), fc.option(fc.constantFrom(0.4, 1.3), { nil: undefined }), (before, at, cps) => {
      const { transport, notes, run } = booth(), said: number[] = [];
      transport.play(piece(s(mini("a*4"))));
      run(before);
      if (cps) transport.cps = cps;
      transport.play(piece(s(mini("b*4")), 0.7), { at, onArrive: (_, seconds) => said.push(+(seconds - LATENCY - 5.01).toFixed(4)) });
      const waits = transport.turns.length > 0;
      while (!said.length) run(0.5);
      run(0.5);
      const first = notes.find((n) => n.what === "b")!, last = notes.findLast((n) => n.what === "a")!;
      // On a bar it is that very moment. In the middle of one, the next quarter is not far.
      if (waits) expect(said).toEqual([first.at]);
      expect(said.length).toBe(1);
      expect(said[0]!).toBeGreaterThan(last.at - 1e-3);
      expect(first.at - said[0]!).toBeGreaterThan(-1e-3);
      expect(first.at - said[0]!).toBeLessThan(1 / 4 / 0.4 + 1e-3);
    }), { numRuns: 20, examples: [[1.3, 2, undefined], [0.7, undefined, 1.3]] });
  });

  it("tells everybody once whether their bar has come", () => {
    const said: string[] = [], { transport, notes, run } = booth();
    const wait = (name: string, at?: number) => transport.play(piece(s(name)), { at, onArrive: () => said.push(`${name} plays`), onGivenUp: () => said.push(`${name} does not`) });
    wait("a");
    const first = wait("b", 1);
    wait("c", 2);
    wait("d", 2);
    const never = wait("e", 5);
    expect(said).toEqual(["a plays", "c does not"]);
    run(3);
    first();
    never();
    never();
    expect(said.slice(2)).toEqual(["b plays", "e does not"]);
    wait("f", 9);
    wait("now");
    wait("g", 9);
    transport.stop();
    transport.stop();
    expect(said.slice(4)).toEqual(["d does not", "f does not", "now plays", "g does not"]);
    expect(notes.some((n) => ["c", "d", "e", "f", "g"].includes(n.what as string))).toBe(false);
  });

  it("says which cycle is heard, also after the tempo has changed", () => {
    const { transport, run } = booth();
    transport.play(piece(s("a")));
    run(2);
    expect(transport.heard()).toBeCloseTo((2 - 0.01 - LATENCY) * 0.5, 3);
    const before = transport.heard()!;
    transport.cps = 1;
    // What is on its way still comes at the old tempo.
    expect(transport.heard()).toBeCloseTo(before, 6);
    run(0.1);
    expect(transport.heard()! - before).toBeCloseTo(0.05, 6);
    run(1);
    const later = transport.heard()!;
    run(1);
    expect(transport.heard()! - later).toBeCloseTo(1, 6);
  });

  it("goes on after a stretch that could not be asked for, and says so", () => {
    const { transport, notes, problems, run } = booth();
    transport.play(piece(slowcat(s("a"), s("b").fmap(() => { throw new Error("no such thing"); }), s("c"))));
    run(6);
    expect(notes.map((n) => n.what).slice(0, 2)).toEqual(["a", "c"]);
    expect(new Set(problems)).toEqual(new Set(["no such thing"]));
  });

  it("is caught out once by a page that is busy, and not again", () => {
    const { transport, notes, run } = booth(), pattern = s(mini("a*8"));
    transport.play(piece(pattern));
    run(2);
    run(0.45, 0.45);
    const first = notes.length;
    for (let i = 0; i < 12; i++) run(0.45, 0.45);
    const times = notes.slice(first).map((n) => n.at);
    expect(times.length).toBeGreaterThan(18);
    expect(times.slice(1).every((t, i) => Math.abs(t - times[i]! - 0.25) < 1e-3)).toBe(true);
    // A quiet page gets its short reach back: what is changed is heard soon.
    run(60);
    expect(transport.asked()! / 0.5 - (transport.heard()! / 0.5 + LATENCY)).toBeLessThan(0.3);
  });

  it("passes over what it is too late for", () => {
    const { transport, notes, run } = booth();
    transport.play(piece(s(mini("a*4"))));
    run(1);
    run(3, 3);
    run(1);
    const times = notes.map((n) => n.at);
    expect(times.every((t, i) => !i || t > times[i - 1]!)).toBe(true);
    expect(times.some((t) => t > 1.3 && t < 3.9)).toBe(false);
    expect(times.at(-1)).toBeGreaterThan(4);
  });

  it("gives each note, or says that it was too late for it: never both, and never neither", () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 0.02, max: 1.5, noNaN: true }), { minLength: 1, maxLength: 12 }), (waits) => {
      const { transport, notes, passed, run } = booth();
      transport.play(piece(s(mini("a*8"))));
      for (const wait of waits) run(wait, wait);
      const given = new Set(notes.map(({ at }) => Math.round(at * 4)));
      // Strudel makes a fraction of a number: a note on the very edge may be on either side of it.
      const isPassed = (cycle: number, edge: number) => passed.some(([from, to]) => cycle >= from - edge && cycle < to + edge);
      for (let i = 0; i / 8 < transport.asked()! - 1e-6; i++) expect(given.has(i) ? !isPassed(i / 8, -1e-6) : isPassed(i / 8, 1e-6)).toBe(true);
    }), { numRuns: 60 });
  });

  it("a note that is held comes once, on whichever side of the edge it begins: given in time, or found among what was passed over", () => {
    // Thirds, fifths and sevenths have no number of their own. Some notes last four times as long as their place.
    const voice = fc.record({ parts: fc.constantFrom(1, 2, 3, 5, 7, 12), over: fc.constantFrom(1, 2, 3, 4, 5, 24), long: fc.constantFrom(1, 4) });
    // The page comes back just when it would ask for what begins with a note, or a moment before or after: that is where the edges are.
    const stop = fc.record({ steps: fc.integer({ min: 1, max: 12 }), before: fc.oneof(fc.constantFrom(0, 0.05, 1e-9, 0.05 - 1e-9), fc.double({ min: -0.05, max: 0.1, noNaN: true })) });
    fc.assert(fc.property(fc.array(voice, { minLength: 1, maxLength: 3 }), fc.constantFrom(0.5, 1, 0.3, 7 / 12), fc.array(stop, { minLength: 1, maxLength: 10 }), (voices, cps, stops) => {
      const pattern = stack(...voices.map(({ parts, over, long }, i) => note(mini(Array(parts).fill(`c${i}`).join(" "))).slow(over).clip(long)));
      const [{ parts, over }] = voices as [{ parts: number; over: number }];
      // What lasts longer than its place is looked for as far back as 16 cycles, and what is in its place wherever it began.
      const most = voices.some(({ long }) => long > 1) ? 15 : 60, unit = over / parts > most ? 1 : over / parts;
      let step = 0;
      comesOnce(pattern, cps, stops.map(({ steps, before }) => 5.01 + ((step += Math.min(steps, Math.floor(most / unit))) * unit) / cps - before));
    }), { numRuns: 200 });
    // Found by Kimi: a few millionths of a second decide it.
    comesOnce(note("c3").slow(4), 1, [11.0848, 12.960000001]);
  });
  /** The page is there at these seconds only, and then as usual. Every note that is still held when it comes back has been given, once. */
  function comesOnce(pattern: any, cps: number, at: number[]) {
    const it = piece(pattern, cps), came: string[] = [], over: string[] = [], name = (from: number, what: unknown) => `${from.toFixed(6)} ${String(what)}`;
    let seconds = 5, tick = () => {};
    const transport = new Transport({
      now: () => seconds, setInterval: (f) => (tick = f), clearInterval() {},
      onNote: (hap) => came.push(name(Number(hap.whole!.begin), (hap.value as any).note)),
      onPassed(from, to) {
        for (const { from: at, controls } of new Past(it, cps).heldSince(from, to)) came.push(name(at, controls.note));
        for (const hap of pattern.queryArc(Number(from), Number(to))) if (hap.hasOnset() && Number(hap.endClipped) <= Number(to) + 1e-6) over.push(name(Number(hap.whole.begin), hap.value.note));
      },
    });
    transport.play(it);
    for (const moment of at) if (moment > seconds) (seconds = moment), tick();
    for (let i = 0; i < 3; i++) (seconds += 0.1), tick();
    const due = pattern.queryArc(0, transport.asked()! - 1e-6).filter((hap: any) => hap.hasOnset()).map((hap: any) => name(Number(hap.whole.begin), hap.value.note));
    const times = (list: string[], one: string) => list.filter((it) => it === one).length;
    for (const one of new Set<string>(due)) {
      const meant = times(due, one), got = times(came, one);
      if (got !== meant && !(got < meant && over.includes(one))) throw new Error(`${one}: ${got} instead of ${meant}`);
    }
  }

  it("says of a piece that came meanwhile only what was its own", () => {
    const { transport, passed, run } = booth();
    transport.play(piece(s(mini("a*8"))));
    run(1);
    transport.play(piece(s(mini("b*8"))), { at: 2 });
    run(6, 6);
    expect(passed).toHaveLength(1);
    // It is due in the fourth second, however late it is said.
    expect([passed[0]![0], passed[0]![2]]).toEqual([2, 4]);
    expect(passed[0]![1]).toBeGreaterThan(3);
    expect(transport.turns).toEqual([]);
  });
});
