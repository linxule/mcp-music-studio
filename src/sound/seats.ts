/** @file Where each player sits. Two violins on one spot are heard as one. */
import type { Sound } from "../score/sounds.js";

/** Those who sit on a chair of their own: solo strings, brass, winds and pipes. Everyone else is in the middle. */
const SEATED = [[40, 43], [56, 60], [64, 79]] as const;
/** The furthest from the middle, of 1; two players sit closer than four. */
const WIDEST = 0.55;
const APART = 0.36;

/** Voices from left to right in the order of the score, as numbers from -1 to 1. A second line sits with its voice. */
export function seats(sounds: readonly Pick<Sound, "voice" | "over" | "program" | "id">[]): Map<number, number> {
  const players = new Set<number>();
  const others = new Set<number>();
  const voices = new Map<number, number>();
  for (const { voice, over = voice, program, id } of sounds) {
    voices.set(voice, over).set(over, over);
    (id >= 0 && SEATED.some(([low, high]) => program >= low && program <= high) ? players : others).add(over);
  }
  // Someone who also plays a piano stays with it.
  const row = [...players].filter((player) => !others.has(player)).sort((a, b) => a - b);
  const wide = Math.min(WIDEST, (APART * (row.length - 1)) / 2);
  const chairs = new Map(row.map((player, i) => [player, row.length > 1 ? wide * ((2 * i) / (row.length - 1) - 1) : 0]));
  return new Map([...voices].flatMap(([voice, player]) => (chairs.has(player) ? [[voice, chairs.get(player)!] as const] : [])));
}

/**
 * A chair for whatever plays into it. Everybody has one, in the middle too: a panner makes a mono sound in the
 * middle 3 dB softer, so whoever went past it would be louder than the others.
 */
export function chair(ctx: BaseAudioContext, pan: number, out: AudioNode): StereoPannerNode {
  const seat = ctx.createStereoPanner();
  seat.pan.value = pan;
  seat.connect(out);
  return seat;
}
