/**
 * @file What src/hearing/ says of one hit of a sound, as the player plays it (scripts/sounds/hear.mjs), in eleven characters of the index.
 * Coarser than it was measured, and finer than anybody hears.
 */

export interface Measures {
  /** From where it begins to where it has faded by 30 dB; 5 is five or more. Infinity for a sound that lasts as long as its note. */
  seconds: number;
  /** Milliseconds until it is there. */
  attack: number;
  /** Where the middle of what the ear hears lies, in Hz. */
  bright: number;
  /** The share of it below 150 Hz. */
  low: number;
  /** How much of a tone it is, and not a noise: 0 to 1. */
  tone: number;
  /** MIDI number, with a fraction; null where there is none to speak of. */
  pitch: number | null;
  /** LUFS of its loudest 400 ms, played with a gain of 1; -63 is as good as silent. */
  loud: number;
  /** Nothing is above this, in Hz: old samplers and telephones have little there. */
  top: number;
  /** Decibels of what lies above 1 kHz once the hit is over, under all that is left then. A pure tone has nothing there; room, tape and hiss have. */
  grain: number;
  /** Kilobytes to be fetched before a note of it sounds; 1 is one or less, and nothing for what is computed. */
  kilobytes: number;
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export const MEASURE_LENGTH = 11;
const LAST = 63;
/** For a pitch: 32 steps to a semitone, and 0 for none. */
const FINE = 32;

interface Scale { from: number; to: number; log?: true; most?: number }
const SCALES = {
  seconds: { from: 0.01, to: 5, log: true, most: LAST - 1 },
  attack: { from: 0.5, to: 2000, log: true },
  bright: { from: 80, to: 12_000, log: true },
  low: { from: 0, to: 1 },
  tone: { from: 0, to: 1 },
  loud: { from: -63, to: 0 },
  top: { from: 500, to: 20_000, log: true },
  grain: { from: -63, to: 0 },
  kilobytes: { from: 1, to: 20_000, log: true },
} satisfies Record<string, Scale>;

const step = (value: number, { from, to, log, most = LAST }: Scale): number => {
  const at = log ? Math.log(Math.max(value, from) / from) / Math.log(to / from) : (value - from) / (to - from);
  return Math.round(most * Math.min(1, Math.max(0, at)));
};
const back = (digit: number, { from, to, log, most = LAST }: Scale): number => (log ? from * (to / from) ** (digit / most) : from + ((to - from) * digit) / most);

export function pack(m: Measures): string {
  const pitch = m.pitch === null ? 0 : Math.min(64 * 64 - 1, Math.max(1, Math.round(m.pitch * FINE)));
  return [
    m.seconds === Infinity ? LAST : step(m.seconds, SCALES.seconds), step(m.attack, SCALES.attack), step(m.bright, SCALES.bright), step(m.low, SCALES.low),
    step(m.tone, SCALES.tone), pitch >> 6, pitch & 63, step(m.loud, SCALES.loud), step(m.top, SCALES.top), step(m.grain, SCALES.grain), step(m.kilobytes, SCALES.kilobytes),
  ].map((digit) => DIGITS[digit]).join("");
}

export function unpack(text: string): Measures {
  const d = [...text].map((digit) => DIGITS.indexOf(digit)) as [number, number, number, number, number, number, number, number, number, number, number];
  const pitch = d[5] * 64 + d[6];
  return {
    seconds: d[0] === LAST ? Infinity : back(d[0], SCALES.seconds), attack: back(d[1], SCALES.attack), bright: back(d[2], SCALES.bright), low: back(d[3], SCALES.low),
    tone: back(d[4], SCALES.tone), pitch: pitch ? pitch / FINE : null, loud: back(d[7], SCALES.loud), top: back(d[8], SCALES.top), grain: back(d[9], SCALES.grain), kilobytes: back(d[10], SCALES.kilobytes),
  };
}
