/** @file Music made in the test, with instruments simple enough to know what must be heard. */
import type { Audio, Written } from "../../src/hearing/index.js";

export const RATE = 44100;

/** The same numbers for the same seed. */
export function dice(seed: number): () => number {
  let s = (seed % 2147483646) + 1;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

export interface Instrument {
  /** How strong each overtone is, from the first. */
  overtones: readonly number[];
  /** Seconds until it is there. */
  rises: number;
  /** Decibels it loses in a second. */
  falls: number;
  /** Seconds to die away when it is let go. */
  release: number;
}
export const PLUCKED: Instrument = { overtones: [1, 0.6, 0.45, 0.25, 0.2, 0.12, 0.08, 0.05], rises: 0.002, falls: 18, release: 0.15 };
export const BOWED: Instrument = { overtones: [0.7, 1, 0.6, 0.5, 0.35, 0.3, 0.2, 0.15], rises: 0.05, falls: 0, release: 0.12 };

/** What is played: a note, and anything that is wrong with it. */
export interface Stroke extends Written { level?: number }

export function play(strokes: readonly Stroke[], instrument: Instrument, seconds = Math.max(0, ...strokes.map((s) => s.until)) + 0.6, seed = 1): Audio {
  const out = new Float32Array(Math.round(seconds * RATE)), roll = dice(seed);
  for (const { at, until, pitch, gain, level = 1 } of strokes) {
    const from = Math.max(0, Math.ceil(at * RATE)), to = Math.min(out.length, Math.ceil((until + instrument.release) * RATE)), g = 0.1 * gain * level;
    if (pitch === null) {
      // A drum: noise that dies away, over a low thud.
      for (let i = from; i < Math.min(out.length, from + 0.2 * RATE); i++) { const t = i / RATE - at; out[i]! += g * 2 * Math.exp(-t * 40) * (roll() * 2 - 1 + Math.sin(2 * Math.PI * 90 * t)); }
      continue;
    }
    const hertz = 440 * 2 ** ((pitch - 69) / 12), all = instrument.overtones.filter((_, h) => (h + 1) * hertz < RATE * 0.45);
    const begins = all.map(() => roll() * 2 * Math.PI);
    for (let i = from; i < to; i++) {
      const t = i / RATE - at, envelope = Math.min(1, t / instrument.rises) * 10 ** ((-instrument.falls * t) / 20) * Math.min(1, Math.max(0, 1 - (i / RATE - until) / instrument.release));
      let x = 0;
      for (let h = 0; h < all.length; h++) x += all[h]! * Math.sin(2 * Math.PI * (h + 1) * hertz * t + begins[h]!);
      out[i]! += g * envelope * x;
    }
  }
  return { rate: RATE, channels: [out] };
}

/** A tune, or chords, or a bass: some seconds of notes that a person might write. */
export function tune(roll: () => number, { count = 12, low = 45, high = 84, chords = 0.25, part = "part" } = {}): Written[] {
  const out: Written[] = [], scale = [0, 2, 4, 5, 7, 9, 11];
  const pitch = () => { const steps = Math.floor(low / 12) * 7 + Math.floor((roll() * (high - low) * 7) / 12); return 12 * Math.floor(steps / 7) + scale[steps % 7]!; };
  let at = 0.1;
  for (let i = 0; i < count; i++) {
    const long = [0.15, 0.25, 0.25, 0.5, 0.75][Math.floor(roll() * 5)]!, gain = 0.6 + 0.8 * roll(), root = Math.max(low, pitch());
    for (const by of roll() < chords ? [0, roll() < 0.5 ? 3 : 4, 7] : [0]) out.push({ at, until: at + long * 0.95, pitch: root + by, part, gain, once: true, id: out.length });
    at += long;
  }
  return out;
}

/** Decibels as a factor. */
export const factor = (decibels: number) => 10 ** (decibels / 20);
export const mixed = (...all: readonly Audio[]): Audio => ({ rate: RATE, channels: [Float32Array.from({ length: Math.max(...all.map((a) => a.channels[0]!.length)) }, (_, i) => all.reduce((s, a) => s + (a.channels[0]![i] ?? 0), 0))] });
