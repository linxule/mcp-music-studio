/**
 * @file How somebody who is not drawn plays: from the notes, where the bow is, which key is
 * down and how far a string swings, at any moment of the music. Nothing is remembered from
 * one picture to the next, so the same moment always gives the same picture.
 */
import type { Figure } from "./figures";
import type { Player, StageNote } from "./stage-model";

export const smooth = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const between = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** The last of `list` that begins by `t`, or -1. */
export function lastBy(list: readonly { start: number }[], t: number): number {
  let [lo, hi] = [0, list.length];
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m]!.start <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}

// -----------------------------------------------------------------------------
// The bow
// -----------------------------------------------------------------------------

/** One stroke. Places on the bow go from -1 (at the frog, in the hand) to 1 (at the tip). */
interface Stroke { start: number; end: number; from: number; to: number; strings: number[]; loud: number; fades: number; plucked: boolean }
/** Where a bow is. `strings`: on which (between two for both), `near`: 0 at the bridge, 1 far from it, `lift`: centimetres in the air. */
export interface BowAt { draw: number; string: number; near: number; lift: number }

const TIP = 0.93;
/** Half bows a second. */
const QUICKEST = 5;
/** A pause in which the bow is taken off the string, and one after which the player begins anew. */
const LIFTED = 0.22, ANEW = 0.45;

export class Bowing {
  readonly strokes: Stroke[] = [];

  /** `stringsOf`: where the bow lies when these begin. */
  constructor(notes: readonly StageNote[], stringsOf: (chord: readonly StageNote[]) => number[]) {
    // What begins together is one stroke; so is a trill, but not a tremolo, which is many.
    for (let i = 0; i < notes.length; ) {
      const first = notes[i]!, together = [first];
      while (notes[++i] && (notes[i]!.start - first.start < 0.02 || (notes[i]!.id === first.id && notes[i]!.pitch !== together.at(-1)!.pitch))) together.push(notes[i]!);
      const chord = together.filter((n) => n.start - first.start < 0.02);
      this.strokes.push({ start: first.start, end: Math.max(...together.map((n) => n.end)), from: 0, to: 0, strings: stringsOf(chord), loud: Math.max(...chord.map((n) => n.loud)), fades: together.at(-1)!.fades, plucked: Boolean(first.plucked) });
    }
    // Whatever is held keeps the bow on the string, but a stroke is over when the next one begins.
    let held = 0;
    this.strokes.forEach((s, i) => { if (!s.plucked) { held = Math.max(held, s.end); s.end = Math.min(held, this.strokes[i + 1]?.start ?? held); } });
    const bowed = this.strokes.filter((s) => !s.plucked);
    /** Louder is faster; a long note is given what bow there is. */
    const wants = (s: Stroke | undefined) => (s ? between((s.end - s.start) * (0.42 + 0.6 * Math.min(1.6, (s.loud + s.fades) / 2)), 0.1, 1.8) : 0.6);
    let place = 0, down = 1;
    bowed.forEach((s, i) => {
      const before = bowed[i - 1], next = bowed[i + 1];
      if (before) s.start = Math.max(s.start, before.start + 0.03);
      if (!before || s.start - before.end > ANEW) {
        // A new beginning is a down-bow, from as near the hand as the note needs.
        down = 1;
        place = -between(wants(s) * 0.62, 0.35, TIP);
      }
      // As much as this note wants, and as the next one will need to come back.
      const need = next && next.start - s.end <= ANEW ? wants(next) - TIP + down * -place : 0;
      s.from = place;
      // An arm is only so quick.
      s.to = place = between(place + down * Math.min(Math.max(wants(s), need), (s.end - s.start) * QUICKEST), -TIP, TIP);
      down = -down;
    });
    // While a finger plucks, the bow is in the air, on its way to where it begins again.
    this.strokes.forEach((s, i) => {
      if (!s.plucked) return;
      const before = this.strokes[i - 1], next = this.strokes.slice(i + 1).find((b) => !b.plucked);
      s.from = before?.to ?? next?.from ?? -0.3; s.to = next?.from ?? s.from;
    });
    // The bow stays on the string until it turns.
    this.strokes.forEach((s, i) => { const next = this.strokes[i + 1]; if (next && !s.plucked && next.start - s.end < LIFTED) s.end = next.start; });
  }

  at(t: number): BowAt {
    const { strokes } = this;
    if (!strokes.length) return { draw: -0.3, string: 1.5, near: 0.5, lift: 9 };
    const i = lastBy(strokes, t), now = strokes[i], next = strokes[i + 1];
    const lane = (s: Stroke, u: number) => between(0.5 - 0.4 * (mix(s.loud, s.fades, u) - 0.5), 0.05, 0.9);
    const on = (s: Stroke) => s.strings.reduce((a, b) => a + b, 0) / Math.max(1, s.strings.length);
    const away = (s: Stroke | undefined) => (s?.plucked ? 11 : 0);
    if (!now) {
      const s = next!, u = smooth((t - s.start + 0.7) / 0.7);
      return { draw: s.from, string: on(s), near: lane(s, 0), lift: Math.max(away(s), s.start < 0.05 ? 0 : 7 * (1 - u)) };
    }
    const long = Math.max(0.02, now.end - now.start), u = between((t - now.start) / long, 0, 1), turn = between(0.075 / long, 0.04, 0.4);
    // Even in the middle, and slowing only where it turns.
    const v = u < turn ? (u * u) / (2 * turn * (1 - turn)) : u < 1 - turn ? (u - turn / 2) / (1 - turn) : 1 - ((1 - u) * (1 - u)) / (2 * turn * (1 - turn));
    let draw = mix(now.from, now.to, v), string = on(now), near = lane(now, u), lift = away(now);
    if (next) {
      // On the way to the next string before its note begins, in the air if there is time.
      const gap = next.start - now.end, k = smooth((t - next.start + Math.max(Math.min(0.1, long * 0.4), Math.min(gap, 0.6))) / Math.max(Math.min(0.1, long * 0.4), Math.min(gap, 0.6)));
      string = mix(string, on(next), k); near = mix(near, lane(next, 0), k); lift = mix(lift, away(next), k);
      if (gap >= LIFTED && t > now.end) {
        const w = (t - now.end) / gap;
        draw = mix(now.to, next.from, smooth(w)); lift += Math.min(7, gap * 7) * Math.sin(Math.PI * w) ** 0.8;
      }
    } else if (t > now.end) lift += 8 * smooth((t - now.end - 0.15) / 0.9);
    return { draw, string, near, lift };
  }

  /** How the whole of the player goes with it: a little toward where the bow is, a beat behind. From -1 to 1. */
  sway(t: number): number {
    let sum = 0;
    for (let k = 0; k < 6; k++) sum += this.at(t - 0.12 * k).draw;
    return sum / 6;
  }
}

// -----------------------------------------------------------------------------
// The slide of a trombone
// -----------------------------------------------------------------------------

/** From when on a slide is somewhere (cm). */
export interface Reach { start: number; at: number }
/** An arm takes this long for no way at all (seconds), and for each centimetre more. */
const ARM = 0.07, ARM_CM = 0.0024;
/** Where a slide is: at its note's place when that begins, and on its way there no longer than an arm needs, or than half of the note before. `calm`: it is there without a way. */
export function slideAt(reaches: readonly Reach[], t: number, calm = false): number {
  const i = lastBy(reaches, t), now = reaches[i], next = reaches[i + 1];
  if (!now || !next || calm) return (now ?? next)?.at ?? 0;
  const way = Math.min(ARM + ARM_CM * Math.abs(next.at - now.at), (next.start - now.start) / 2);
  return mix(now.at, next.at, smooth((t - next.start) / way + 1));
}

// -----------------------------------------------------------------------------
// A plectrum
// -----------------------------------------------------------------------------

/** It strikes from string `from` to string `to`, and they sound. */
export interface Strike { start: number; from: number; to: number }
/** Seconds it takes back over the strings and through the next; or less, if that is soon. */
const BACK = 0.24;
/** Past which string a plectrum is, and how far off: 0 where it has struck, 1 where it falls from. It stays where it fell until the next is near. */
export function plectrumAt(strikes: readonly Strike[], t: number, calm = false): { string: number; off: number } {
  const i = lastBy(strikes, t), now = strikes[i], next = strikes[i + 1];
  if (!next || calm) return { string: (now ?? strikes[0])?.to ?? 0, off: 0 };
  const way = Math.min(BACK, now ? (next.start - now.start) * 0.8 : BACK), u = between((t - next.start) / way + 1, 0, 1), falls = Math.max(0, u - 0.7) / 0.3;
  return falls ? { string: mix(next.from, next.to, falls), off: 1 - falls ** 2 } : { string: mix(now?.to ?? next.to, next.from, smooth(u / 0.7)), off: smooth(u / 0.7) };
}

// -----------------------------------------------------------------------------
// What sounds
// -----------------------------------------------------------------------------

/** How a part that is played looks at a moment: how much it sounds, how much of that is yours to play, how far it is down, how far it swings. */
export interface Struck { sounds: number; hand: number; down: number; swings: number; /** How much of a string rings: from the bridge to the finger. */ stop?: number; /** Under a hand now. */ held?: number; /** It sounds or is held now, and does not only glow on. */ on?: boolean }

/** Seconds: a key is on its way before the sound, and what is let go goes on glowing for a moment. */
const EARLY = 0.055, GLOW = 0.28, UP = 0.1;

/** The notes that matter at `t`: sounding, just let go, or about to begin. */
export function around(player: Player, t: number, before = LASTS, after = 0.1): StageNote[] {
  const out: StageNote[] = [], { notes } = player;
  for (let i = lastBy(notes, t + after); i >= 0 && notes[i]!.start > t - player.longest - before; i--) if (notes[i]!.end > t - before) out.push(notes[i]!);
  return out;
}

/** Seconds: so long after its end there is still something to be seen of a note. */
export const LASTS = 0.8;
/** Seconds: so little before its beginning a note is there already. */
const AT_ONCE = 0.004;
/** Lit from the beginning of the note, and going out softly. */
export const glow = (n: StageNote, t: number) => (t < n.start - AT_ONCE ? 0 : t <= n.end ? 1 : (1 - smooth((t - n.end) / GLOW)));
/** Between its beginning and its end: of two that follow each other it is always one. */
export const isOn = (n: StageNote, t: number) => t >= n.start - AT_ONCE && t < n.end - AT_ONCE;
/** Down by the time it sounds. */
export const pressed = (n: StageNote, t: number) => smooth((t - n.start + EARLY) / EARLY) * (1 - smooth((t - Math.max(n.end, n.start + 0.07)) / UP));
/** Something springy that is bent before it sounds and let go when it does: how far it is bent, from 1 to a little below zero. */
export const sprung = (n: StageNote, t: number) => (t < n.start ? smooth((t - n.start) / 0.1 + 1) : Math.exp((n.start - t) / 0.09) * Math.cos((t - n.start) * 75));
/** A bowed string swings as long as it is bowed; one that was struck or plucked dies away. */
export function swing(n: StageNote, t: number, bowed: boolean): number {
  if (t < n.start) return 0;
  const past = t - n.start, loud = Math.min(1.5, 0.35 + 0.8 * (bowed ? mix(n.loud, n.fades, between(past / (n.end - n.start || 1), 0, 1)) : n.loud));
  const held = bowed ? smooth(past / 0.07) : Math.exp(-past / 0.75);
  return loud * held * (t <= n.end ? 1 : Math.exp(-(t - n.end) / 0.12));
}

/** On which strings a figure plays these pitches, and at which stop: from the names its `light` gives. */
export function stopsOf(figure: Figure, pitches: readonly number[], taken?: readonly number[]): { string: number; stop: number }[] {
  return figure.light(pitches, { taken }).flatMap((key) => { const m = /^s(\d+)f(\d+)$/.exec(key); return m ? [{ string: Number(m[1]), stop: Number(m[2]) }] : []; });
}
