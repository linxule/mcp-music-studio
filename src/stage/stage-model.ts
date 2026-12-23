/**
 * @file What the Stage shows, as data: who plays (one player per instrument in the
 * piece, the band included), which figure draws them, and which of their notes
 * sound at a moment. No DOM, so the timing rules are tested directly.
 */
import { INSTRUMENTS } from "../music-logic";
import type { Sound } from "../score/sounds";
import { GM_FOLDERS } from "../sound/gm";
import type { FigureKind } from "./figures";

export interface StageNote {
  pitch: number;
  /** Seconds from the start of the audio. */
  start: number;
  end: number;
  /** 0 = a muted (practice) voice. */
  volume: number;
}

export interface Player {
  /** The instrument's name in the sound banks: the same whatever is arranged around it. */
  id: string;
  /** GM program, 128 for the drum kit. */
  program: number;
  label: string;
  figure: FigureKind;
  /** Sorted by start. */
  notes: StageNote[];
  low: number;
  high: number;
  /** The longest note, which bounds how far back a sounding note can have started. */
  longest: number;
  /** The parts of the performance this player's notes come from. */
  tracks?: number[];
}

export const DRUMS = 128;

/** GM program → the figure that draws it. Anything without its own figure plays on a keyboard with its name on the screen. */
export function figureFor(program: number): FigureKind {
  if (program === DRUMS) return "drums";
  if (program <= 3 || program === 6) return "grand";
  if (program >= 9 && program <= 15) return "mallets";
  if (program === 24 || program === 25 || (program >= 104 && program <= 107)) return "guitar";
  if (program >= 26 && program <= 31) return "guitar";
  if (program >= 33 && program <= 39) return "ebass";
  if (program === 32 || (program >= 40 && program <= 45) || (program >= 48 && program <= 51) || program === 110) return "bowed";
  if (program === 108 || program === 112 || program === 114) return "mallets";
  if (program === 72 || program === 73) return "flute";
  if (program === 78) return "whistle";
  if (program === 71) return "clarinet";
  if (program === 113 || (program >= 115 && program <= 119)) return "drums";
  return "keys";
}

/** Which member of the violin family a bowed program draws. */
export function bowedKind(program: number): "violin" | "viola" | "cello" | "bass" {
  if (program === 40 || program === 110) return "violin";
  if (program === 41) return "viola";
  if (program === 43 || program === 32) return "bass";
  return "cello";
}

/** Is it an electric guitar (a solid body) rather than an acoustic one? */
export const isElectric = (program: number) => program >= 26 && program <= 31;

const LABELS = new Map<number, string>();
for (const [name, program] of Object.entries(INSTRUMENTS)) if (!LABELS.has(program)) LABELS.set(program, name);

/**
 * A name tag's word: the instrument, not its variety ("Acoustic Grand Piano"
 * → "Piano", "Electric Bass (finger)" → "Bass").
 */
export function shortName(label: string): string {
  const base = label.replace(/\s*\(.*\)$/, "").trim();
  if (/ensemble|strings/i.test(base)) return "Strings";
  if (/choir|voice/i.test(base)) return "Voices";
  const words = base.split(/\s+/);
  const last = words[words.length - 1];
  return /^\d+$/.test(last) && words.length > 1 ? words[words.length - 2] : last;
}

export const labelOf = (program: number) => (program === DRUMS ? "Drums" : LABELS.get(program) ?? `Program ${program}`);

/**
 * One player per instrument, in order of first appearance (so the melody, the
 * score's first voice, comes first). A part that is `silent` keeps its notes,
 * marked as yours to play.
 */
export function playersFrom(sounds: readonly Sound[], silent: (voice: number) => boolean = () => false): Player[] {
  const players = new Map<number, Player>();
  for (const s of [...sounds].sort((a, b) => a.voice - b.voice || a.at - b.at)) {
    let p = players.get(s.program);
    if (!p) {
      p = {
        id: GM_FOLDERS[s.program] ?? String(s.program), program: s.program, label: labelOf(s.program), figure: figureFor(s.program),
        notes: [], low: Infinity, high: -Infinity, longest: 0, tracks: [],
      };
      players.set(s.program, p);
    }
    if (!p.tracks!.includes(s.voice)) p.tracks!.push(s.voice);
    const pitch = Math.floor(s.pitch);
    p.notes.push({ pitch, start: s.at, end: s.at + s.hold, volume: silent(s.voice) ? 0 : s.gain });
    p.low = Math.min(p.low, pitch);
    p.high = Math.max(p.high, pitch);
    p.longest = Math.max(p.longest, s.hold);
  }
  for (const p of players.values()) p.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return [...players.values()];
}

/** A note lights for at least this long, so a staccato drum hit is seen. */
export const MIN_LIT_SECONDS = 0.09;

export interface Moment {
  /** Pitches sounding now. */
  on: number[];
  /** Pitches a muted voice would be playing now — the part you play. */
  yours: number[];
  /** Pitches starting within the lookahead. */
  next: number[];
  /** How many notes have started by now: its parity turns a bow round with each new note. */
  started: number;
}

/** First index whose note starts after `t`. */
function upperBound(notes: readonly StageNote[], t: number): number {
  let lo = 0, hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** What `player` is doing at `t` seconds, and what starts within `lookahead`. */
export function momentAt(player: Player, t: number, lookahead = 0): Moment {
  const notes = player.notes;
  const i = upperBound(notes, t);
  const on: number[] = [], yours: number[] = [], next: number[] = [];
  const reach = Math.max(player.longest, MIN_LIT_SECONDS);
  for (let j = i - 1; j >= 0 && notes[j].start > t - reach; j--) {
    const n = notes[j];
    if (t < Math.max(n.end, n.start + MIN_LIT_SECONDS)) (n.volume > 0 ? on : yours).push(n.pitch);
  }
  if (lookahead > 0) {
    for (let j = i; j < notes.length && notes[j].start <= t + lookahead; j++) next.push(notes[j].pitch);
  }
  return { on, yours, next, started: i };
}
