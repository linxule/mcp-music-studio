/** What goes on sounding when something else plays, what is let go, and where it is heard. That it is heard so, scripts/verify-engine.mjs and verify-keep.mjs measure. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hap } from "../src/strudel/notes.js";
import { noteOf } from "../src/strudel/piece.js";
import { type Place, voice, Voices } from "../src/strudel/voices.js";

const CPS = 0.5;
/** Of a gain, what it has at a moment, and who hears it. */
class Gain {
  to: unknown[] = [];
  steps: [at: number, value: number][];
  value = 1;
  setValueAtTime = (value: number, at: number): this => (this.steps.push([at, value]), this);
  linearRampToValueAtTime = (value: number, at: number): this => (this.steps.push([at, value]), this);
  cancelScheduledValues = (from: number): this => ((this.steps = this.steps.filter(([at], i) => !i || at < from)), this);
  gain = this;
  constructor(_: unknown, { gain = 1 } = {}) { this.steps = [[0, gain]]; made.push(this); }
  connect<T>(to: T): T { this.to.push(to); return to; }
  /** All of it as ramps, for what is set at once is so before it is needed. */
  at(seconds: number): number {
    const i = this.steps.findLastIndex(([at]) => at <= seconds), [from, before] = this.steps[i]!, [to, after] = this.steps[i + 1] ?? [Infinity, before];
    return to === Infinity ? before : before + ((after - before) * (seconds - from)) / (to - from);
  }
}
let made: Gain[] = [];
beforeEach(() => { made = []; vi.stubGlobal("GainNode", Gain); });
afterEach(() => vi.unstubAllGlobals());

const note = (seconds: number, more = {}) => noteOf({ whole: { begin: 0, end: seconds * CPS }, part: { begin: 2.5, end: 2.5 + 1e-6 }, value: { s: "sine", note: 60, ...more }, endClipped: seconds * CPS, context: {}, hasOnset: () => false } as unknown as Hap, null, false)!;
const place = (name: string) => ({ summingNode: name }) as unknown as Place;
/** How much of a voice comes to each place at a moment. */
const heard = (out: Gain, seconds: number) => {
  const all: Record<string, number> = {};
  for (const to of out.to) if (typeof to === "string") all[to] = (all[to] ?? 0) + 1; else for (const next of (to as Gain).to as string[]) all[next] = (all[next] ?? 0) + (to as Gain).at(seconds);
  return Object.fromEntries(Object.entries(all).filter(([, x]) => x));
};

/** Notes that have begun at 0, in seconds, and how long each goes on when at 5 s something else plays. */
function changed({ another, holds = [] }: { another: boolean; holds?: number[] }): Record<string, number> {
  const context = { currentTime: 0 }, voices = new Voices(context as BaseAudioContext), ends: Record<string, number> = {};
  const sounds = (name: string, seconds: number, { byHand = false, rings = seconds } = {}) => {
    const value = {}, out = new Gain(null);
    if (!byHand) voices.expect(value, note(seconds), place("old"));
    ends[name] = rings;
    out.linearRampToValueAtTime = (to, at) => (expect(to).toBe(0), (ends[name] = at), out);
    voice(context as BaseAudioContext, value, { out: { gain: out } as unknown as GainNode, from: 0, to: seconds, rings: () => context.currentTime < ends[name]!, stop: (at) => { ends[name] = Math.min(ends[name]!, at); } });
  };
  sounds("short", 4);
  sounds("chord", 8);
  sounds("drone", 500);
  sounds("hand", 12, { byHand: true });
  sounds("tail", 4, { rings: 60 });
  context.currentTime = 4.7;
  voices.change({ held: holds.map((seconds) => note(seconds)), begun: (it) => it }, 5, CPS, another, (_, before) => before);
  // A sound that took until now to come belongs to what was before, too.
  sounds("late", 600);
  return ends;
}

it("in a changed piece a chord ends as it is written and a drone does not go on; what a hand holds is the hand's", () => {
  expect(changed({ another: false })).toEqual({ short: 4, chord: 8, drone: 5.4, hand: 12, tail: 60, late: 5.4 });
});

it("after another piece nothing of the one before goes on, nor what rings after its note", () => {
  expect(changed({ another: true })).toEqual({ short: 4, chord: 5.4, drone: 5.4, hand: 12, tail: 5.4, late: 5.4 });
});

it("but for the very note that this one holds as well", () => {
  expect(changed({ another: true, holds: [500] })).toEqual({ short: 4, chord: 5.4, drone: 500, hand: 12, tail: 5.4, late: 5.4 });
});

/** A drone, and what each new code makes of it, one after the other at 5, 10, … s. */
function moved(first: { dry?: number; [effect: string]: unknown }, ...codes: { held: object; begun?: object; to?: string; at?: number }[]) {
  const context = { currentTime: 1 }, voices = new Voices(context as BaseAudioContext), out = new Gain(null), value = {}, old = place("old"), places = [old];
  voices.expect(value, note(500, first), old);
  // As superdough does it.
  if (first.dry === undefined) out.connect("old");
  else out.connect(new Gain(null, { gain: first.dry })).connect("old");
  voice(context as BaseAudioContext, value, { out: out as unknown as GainNode, from: 0, to: 500, rings: () => true });
  codes.forEach(({ held, begun, to = `new ${codes.length > 1 ? places.length : ""}`.trim(), at: when }, i) => {
    const at = when ?? 5 * (i + 1);
    context.currentTime = Math.max(context.currentTime, at - 0.2);
    const next = to === "old" ? old : place(to);
    places.push(next);
    voices.change({ held: [note(500, held)], begun: () => note(500, begun ?? held) }, at, CPS, i % 2 === 0, () => next);
  });
  return { out, places, rings: (at: Place, before = context.currentTime) => voices.ringIn(at, before) };
}

it("a note that both have is heard where the new one has it, from the bar on, and never in two places at once", () => {
  const { out, places: [old, next], rings } = moved({ djf: 0.1 }, { held: { djf: 0.8 } });
  expect([4.99, 5.03].map((at) => heard(out, at))).toEqual([{ old: 1 }, { new: 1 }]);
  expect([rings(old!), rings(next!)]).toEqual([false, true]);
});

it("and moves on with every change after that", () => {
  const { out, places, rings } = moved({}, { held: {} }, { held: {} }, { held: {} });
  expect([4, 6, 11, 16].map((at) => heard(out, at))).toEqual([{ old: 1 }, { "new 1": 1 }, { "new 2": 1 }, { "new 3": 1 }]);
  expect(places.map(rings)).toEqual([false, false, false, true]);
});

it("it moves with what it had when it began, and with as much as goes there without effects", () => {
  expect(heard(moved({ gain: 0.1, dry: 0.5 }, { held: { gain: 0.9, dry: 0.5 }, begun: { gain: 0.1, dry: 0.5 } }).out, 6)).toEqual({ new: 0.5 });
});

it("where the room or the echo is that it goes on sounding in, somebody still sounds", () => {
  for (const effect of [{ room: 0.5 }, { delay: 0.5 }]) {
    const { places: [old, next], rings } = moved(effect, { held: effect });
    expect([rings(old!), rings(next!)]).toEqual([true, true]);
  }
});

it("with other effects it goes on as it was, for nobody knows how loud it would be there; and so it does where its orbit goes on", () => {
  for (const [first, change] of [[{ gain: 1.5 }, { held: { gain: 0.02 } }], [{}, { held: { lpf: 200 } }], [{}, { held: {}, to: "old" }]] as const) expect(heard(moved(first, change).out, 6)).toEqual({ old: 1 });
});

it("it is never heard twice, nor missing, however close together two codes take over", () => {
  const all = (out: Gain, at: number) => Object.values(heard(out, at)).reduce((sum, x) => sum + x, 0);
  for (const apart of [0, 1e-7, 0.01, 0.03, 0.05, 1]) {
    const { out, places } = moved({}, { held: {}, at: 5 }, { held: {}, at: 5 + apart }), sums = Array.from({ length: 300 }, (_, i) => all(out, 4.95 + i / 1000));
    expect([Math.min(...sums) > 0.74, Math.max(...sums) < 1.001], `${apart} s apart`).toEqual([true, true]);
    if (!apart || apart > 0.02) expect(Math.min(...sums), `${apart} s apart`).toBeCloseTo(1, 3);
    expect(Object.entries(heard(out, 7)).filter(([, x]) => Math.abs(x) > 1e-3)).toEqual([[(places.at(-1) as unknown as { summingNode: string }).summingNode, 1]]);
  }
});
