/** Whoever is late joins in where the music is by then. */
import fc from "fast-check";
import { expect, it } from "vitest";
import { envelope, held, join, rise, worthwhile } from "../src/strudel/join.js";

const between = (min: number, max: number) => fc.double({ min, max, noNaN: true });
/** A recording that is as loud at its end as at its beginning, or what `at` says. */
const RATE = 1000;
function even(seconds: number, at = (_: number) => 1) {
  const data = Float32Array.from({ length: Math.ceil(seconds * RATE) }, (_, i) => at(i / RATE));
  return { duration: seconds, sampleRate: RATE, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
}
/** What a browser plays at a moment: how far into the recording, by the rules of an AudioBufferSourceNode. */
function placeAt({ loop, ends: [from, to], whole, speed }: { loop: boolean; ends: [number, number]; whole: number; speed: number }, { at, offset }: { at: number; offset: number }, moment: number): number {
  const place = offset + (moment - at) * speed;
  if (!loop || place <= to) return place;
  return from + ((place - from) % (to - from));
}

it("a recording that is late is at every moment where it would have been, however it goes round", () => {
  fc.assert(fc.property(fc.record({ now: between(1, 100), late: between(-1, 8), offset: between(0, 0.9), whole: between(0.5, 6), rate: between(0.1, 4), cents: between(-1200, 1200), loop: fc.boolean(), ends: fc.tuple(between(0, 1), between(0, 1.2)), after: between(0, 5) }),
    ({ now, late, offset: part, whole, rate, cents, loop, ends: [a, b], after }) => {
      const started: number[][] = [], at = now - late, offset = part * whole, ends: [number, number] = a < b && a < 1 ? [a * whole, Math.min(b, 1) * whole] : [0, whole];
      if (loop && offset > ends[1]) return;
      join({ context: { currentTime: now }, buffer: even(whole), loop, loopStart: a * whole, loopEnd: b * whole, playbackRate: { value: rate }, detune: { value: cents }, start: (...given: number[]) => started.push(given) } as unknown as AudioBufferSourceNode, at, offset);
      const [[begins, place]] = started as [[number, number]], how = { loop, ends, whole, speed: rate * 2 ** (cents / 1200) };
      expect(begins).toBeGreaterThanOrEqual(now);
      if (late > 0 && !loop && place === whole) return expect(offset + (begins - at + 0.5) * how.speed).toBeGreaterThan(whole - 0.01), undefined;
      if (late <= 0) {
        expect([begins, place]).toEqual([at, offset]);
        return;
      }
      const [own, meant] = [placeAt(how, { at: begins, offset: place }, begins + after), placeAt(how, { at, offset }, begins + after)], apart = Math.abs(own - meant);
      // The two ends of a loop are one place.
      expect(Math.min(apart, loop ? Math.abs(apart - (ends[1] - ends[0])) : apart)).toBeLessThan(1e-6);
    }), { numRuns: 2000 });
});

it("half a second to come is worth it, and nothing that is in time is left out", () => {
  const now = { currentTime: 10 } as BaseAudioContext;
  expect([worthwhile(now, 9, 1.6), worthwhile(now, 9, 1.4), worthwhile(now, 9.99, 0.2), worthwhile(now, 10, 0.01), worthwhile(now, 12, 0)]).toEqual([true, false, false, true, true]);
});

it("what is held joins in; a stroke does not, nor a sound that the code registers, a key that is held, or a recording that is bent", () => {
  const synth = { data: { type: "synth", prebake: true } }, sample = { data: { type: "sample", samples: ["a.wav"] } }, ours = { data: { type: "ours", prebake: true } }, table = { data: { type: "wavetable", tables: {} } };
  const of = (sound: object | undefined, value: Record<string, unknown>) => held(sound, value, 2);
  for (const sound of [synth, sample, ours, table]) {
    expect([{}, { attack: 1 }, { release: 1 }, { sustain: 0.2 }, { decay: 0.3, sustain: 0.2 }].map((value) => of(sound, value))).toEqual([2, 2, 2, 2, 2]);
    expect([{ decay: 0.3 }, { sustain: 0 }, { decay: 0.3, sustain: 0 }, { attack: 0.1, decay: 3 }, { decay: 0.3, sustain: null }].map((value) => of(sound, value))).toEqual([0, 0, 0, 0, 0]);
  }
  expect([of(synth, { s: "sbd" }), of(synth, { s: "goabd" }), of(sample, { penv: 12 }), of(ours, { pdecay: 0.1 }), of(synth, { penv: 12 })]).toEqual([0, 0, 0, 0, 2]);
  expect([of(undefined, {}), of({}, {}), of({ data: { type: "synth" } }, {})]).toEqual([0, 0, 0]);
});

it("a recording that has died away half a second on is a stroke, however long its file is, and says nothing", () => {
  const started = (at: (t: number) => number, loop = false) => {
    const starts: number[][] = [];
    join({ context: { currentTime: 10 }, buffer: even(4, at), loop, loopStart: 0, loopEnd: 0, playbackRate: { value: 1 }, detune: { value: 0 }, start: (...given: number[]) => starts.push(given) } as unknown as AudioBufferSourceNode, 9.85);
    return starts[0]![1]!;
  };
  const drum = (t: number) => Math.exp(-6 * t), bell = (t: number) => Math.exp(-0.5 * t), beats = (t: number) => Math.exp(-20 * (t % 0.5));
  expect(started(drum)).toBe(4);
  expect(started(bell)).toBeCloseTo(0.17, 6);
  expect(started(beats)).toBeCloseTo(0.17, 6);
  expect(started(drum, true)).toBeCloseTo(0.17, 6);
});

/** An AudioParam with the rules of a browser: whatever should have been before now happens now. */
function param(now: number) {
  const events: { kind: "set" | "linear" | "exponential"; value: number; at: number }[] = [];
  const say = (kind: "set" | "linear" | "exponential") => (value: number, at: number) => void events.push({ kind, value, at: Math.max(now, at) });
  const valueAt = (t: number) => {
    let i = events.findLastIndex(({ at }) => at <= t);
    if (i < 0) i = 0;
    const from = events[i]!, to = events[i + 1];
    if (!to || to.kind === "set" || t <= from.at) return from.value;
    const part = (t - from.at) / (to.at - from.at);
    return to.kind === "linear" ? from.value + (to.value - from.value) * part : from.value * (to.value / from.value) ** part;
  };
  return { valueAt, events, as: { setValueAtTime: say("set"), linearRampToValueAtTime: say("linear"), exponentialRampToValueAtTime: say("exponential") } as unknown as AudioParam };
}

it("an envelope is as far as it would be, and loudness is never above what is held", () => {
  const times = fc.record({ attack: between(0.001, 2), decay: between(0.001, 2), sustain: between(0, 1), release: between(0.01, 1), late: between(0.001, 3), more: between(0.5, 4) });
  // A pitch may come from nothing too.
  const range = fc.constantFrom([0, 1, "linear", true], [0, 0.3, "linear", true], [0, 1200, "linear", false], [-1200, 0, "linear", false], [200, 3200, "exponential", false], [3200, 200, "exponential", false]) as fc.Arbitrary<[number, number, string, boolean]>;
  fc.assert(fc.property(times, range, between(0, 1), ({ attack, decay, sustain, release, late, more }, [min, max, curve, loud], part) => {
    const [now, begin, end] = [10, 10 - late, 10 + more], it = param(now), settled = min + sustain * (max - min);
    envelope(it.as, [attack, decay, sustain, release], [min, max], begin, end, curve, now, loud);
    const mix = (a: number, b: number, x: number) => (curve === "linear" ? a + (b - a) * x : a * (b / a) ** x);
    const meant = (t: number) => (t < attack ? mix(min, max, t / attack) : t < attack + decay ? mix(max, settled, (t - attack) / decay) : settled);
    const at = now + part * more, value = it.valueAt(at), right = meant(at - begin), near = 1e-6 * Math.max(Math.abs(min), Math.abs(max));
    if (loud) expect(value).toBeLessThanOrEqual(settled + near);
    // Between two corners a ramp is a ramp; where the note ends on the way it is one as well.
    expect(Math.abs(value - (loud ? Math.min(settled, right) : right))).toBeLessThan(near + 1e-9);
    expect(it.valueAt(end + release)).toBeCloseTo(min, 6);
  }), { numRuns: 3000 });
});

it("it comes out of silence, and what is in time is left as it is", () => {
  const said: [string, number, number][] = [], gain: Record<string, unknown> = {};
  for (const what of ["setValueAtTime", "linearRampToValueAtTime"]) gain[what] = (value: number, at: number) => (said.push([what, value, at]), gain);
  const node = { context: { currentTime: 10 }, gain } as unknown as GainNode;
  rise(node, 10, 0.7);
  expect(said).toEqual([]);
  rise(node, 9, 0.7);
  expect([said[0]![1], said.at(-1)![1], said.at(-1)![2] > 10]).toEqual([0, 0.7, true]);
});
