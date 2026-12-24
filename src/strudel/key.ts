/** @file Which key a tune is in, and so how its notes are spelled. */

export interface Name {
  letter: string;
  /** Semitones up from the letter; a half for a quarter-tone. */
  alter: number;
  /** Of the letter: 4 has middle C. */
  octave: number;
}
export interface Key {
  /** As ABC writes it: `Gm`, `Ddor`. */
  name: string;
  /** What the signature does to a letter. */
  signature: ReadonlyMap<string, number>;
  /** The key note, counted in fifths from C. */
  tonic: number;
}

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** In fifths: F is -1, C is 0, B flat is -2. */
const LETTERS = "FCGDAEB";
const letterAt = (fifth: number) => LETTERS[(((fifth + 1) % 7) + 7) % 7]!;
const alterAt = (fifth: number) => Math.floor((fifth + 1) / 7);
const fifthOf = (letter: string, alter: number) => LETTERS.indexOf(letter) - 1 + 7 * alter;
const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** Which step of the major scale each begins on, in fifths. */
const MODES: Record<string, [suffix: string, fifth: number]> = { major: ["", 0], mixolydian: ["mix", 1], dorian: ["dor", 2], minor: ["m", 3], phrygian: ["phr", 4], locrian: ["loc", 5], lydian: ["lyd", -1] };
const ALSO: Record<string, string> = { ionian: "major", aeolian: "minor", "major pentatonic": "major", pentatonic: "major", "minor pentatonic": "minor", "harmonic minor": "minor", "melodic minor": "minor", "harmonic major": "major", bebop: "mixolydian", blues: "minor", "minor blues": "minor", "major blues": "major", "major scale": "major" };

const MOST_SHARPS = 6;
function key(mode: string, tonic: number): Key | null {
  const [suffix, fifth] = MODES[mode]!, sharps = tonic - fifth;
  if (Math.abs(sharps) > MOST_SHARPS + 1) return null;
  const signature = new Map([...LETTERS].map((letter, i) => [letter, Math.floor((sharps + 6 - i) / 7)]));
  return { name: `${letterAt(tonic)}${["b", "", "#"][alterAt(tonic) + 1] ?? ""}${suffix}`, signature, tonic };
}

/** `C:minor`, `Eb4:dorian`: what the author gave to `.scale()`. */
export function keySaid(scale: string): Key | null {
  const [, letter, accidental, , name] = /^\s*([A-Ga-g])(#|b|s|f)?(-?\d+)?[\s:]+(.+?)\s*$/.exec(scale) ?? [];
  if (!letter || !name) return null;
  const plain = name.toLowerCase().replaceAll(":", " "), mode = MODES[plain] ? plain : ALSO[plain];
  return mode ? key(mode, fifthOf(letter.toUpperCase(), !accidental ? 0 : /[#s]/.test(accidental) ? 1 : -1)) : null;
}

/** `weight` is how long a note is heard. `ground` are the notes at the bottom, where the harmony changes. */
export function keyOf(notes: readonly { pitch: number; weight: number; ground?: boolean }[]): Key {
  const heard = Array<number>(12).fill(0), below = Array<number>(12).fill(0);
  for (const { pitch, weight, ground } of notes) {
    heard[mod12(Math.round(pitch))]! += weight;
    if (ground) below[mod12(Math.round(pitch))]! += weight;
  }
  const all = heard.reduce((a, b) => a + b, 0) || 1, ground = below.reduce((a, b) => a + b, 0) || 1;
  // What a tune in that mode is as likely as; a church mode is only believed when its key note is.
  const likely: Record<string, number> = { major: 0.03, minor: 0.03, dorian: 0, mixolydian: 0 };
  let best = key("major", 0)!, most = -Infinity;
  for (const [mode, more] of Object.entries(likely)) for (let tonic = -7; tonic <= 11; tonic++) {
    const it = key(mode, tonic);
    if (!it || Math.abs(tonic - MODES[mode]![1]) > MOST_SHARPS) continue;
    const at = mod12(7 * tonic), scale = new Set([...it.signature].map(([letter, alter]) => mod12(NATURAL[letter]! + alter)));
    const inside = heard.reduce((sum, w, pc) => sum + (scale.has(pc) ? w : mode === "minor" && pc === mod12(at + 11) ? 0.7 * w : 0), 0) / all;
    const home = 0.15 * (heard[at]! / all) + 0.12 * (heard[mod12(at + 7)]! / all) + 0.25 * (below[at]! / ground);
    // Fewer signs are easier to read.
    const score = inside + home + more - 0.004 * Math.abs(tonic - MODES[mode]![1]);
    if (score > most + 1e-9) [best, most] = [it, score];
  }
  return best;
}

/** The author's own name for a note, `eb4`, or else the one it has in the key. */
export function nameOf(pitch: number, { tonic }: Key, written?: unknown): Name {
  const near = Math.round(pitch), quarter = pitch - near;
  const [, letter, signs] = (typeof written === "string" && /^([a-gA-G])([#bsf]*)(-?\d*)$/.exec(written)) || [];
  if (letter && !quarter) {
    const own = NATURAL[letter.toUpperCase()]!, alter = [...signs!].reduce((sum, sign) => sum + (/[#s]/.test(sign) ? 1 : -1), 0);
    if (Math.abs(alter) <= 2 && mod12(own + alter) === mod12(near)) return { letter: letter.toUpperCase(), alter, octave: Math.round((near - alter - own) / 12) - 1 };
  }
  const whole = Math.floor(pitch + 1e-9), half = pitch - whole;
  // From five fifths below the key note to six above: the flat seventh and the raised fourth, each by its usual name.
  const from = tonic - 5, fifth = from + mod12(7 * whole - from);
  const [name, alter] = [letterAt(fifth), alterAt(fifth)];
  return { letter: name, alter: alter + half, octave: Math.round((whole - alter - NATURAL[name]!) / 12) - 1 };
}

const SIGNS: Record<string, string> = { "-2": "__", "-1.5": "_3/2", "-1": "_", "-0.5": "_/", 0: "=", 0.5: "^/", 1: "^", 1.5: "^3/2", 2: "^^" };

/** Writes the notes of a bar, with a sign where the signature or an earlier note would have it otherwise. */
export class Speller {
  private readonly now = new Map<string, number>();
  constructor(private readonly key: Key, private readonly seen = new Map<string, Set<number>>()) {}

  /** For another line in the same bar. Whether a sign holds for that one too is not agreed on, so it has its own. */
  beside(): Speller { return new Speller(this.key, this.seen); }

  /** `held` is tied to the one before, and has its sign from there. */
  write({ letter, alter, octave }: Name, held = false): string {
    const place = `${letter}${octave}`, before = this.now.get(place), others = this.seen.get(letter) ?? new Set();
    // The last sign on this very line holds. Without one, the signature does, unless the letter was altered elsewhere in the bar.
    const known = held || (before === undefined ? (this.key.signature.get(letter) ?? 0) === alter && [...others].every((other) => other === alter) : before === alter);
    const sign = known ? "" : SIGNS[alter] ?? "";
    if (!held) {
      this.now.set(place, alter);
      this.seen.set(letter, others.add(alter));
    }
    return sign + (octave > 4 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ",".repeat(4 - octave));
  }
}
