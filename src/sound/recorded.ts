/**
 * @file Notes recorded one by one on real instruments, where somebody gave them away.
 *
 * Each was played at one, two or three loudnesses. The one nearest in pitch and then in
 * loudness is used, bent to the pitch. Where there is none, the General MIDI bank plays.
 * The recordings and where they come from: THIRD_PARTY_NOTICES.md.
 */
import { DEFAULT_SHARE_ORIGIN } from "../shared/share-url.js";
import index from "./recordings.json" with { type: "json" };

/** Served by the Worker from `worker/static`. The number goes up when a file changes: browsers keep them for a year. */
export const RECORDINGS_URL = `${DEFAULT_SHARE_ORIGIN}/recordings/1/`;

type Entry = { inst: string; how: string; to?: number };
/**
 * Pitch as measured, seconds until the tone is there, and the file's own loudness. For a held note, `then` is where it
 * can begin to go round, and `round` how long that is, in samples at 44,100 (scripts/recordings/loops.py looked for it;
 * without one it cannot). For the others, `then` is when it has gone.
 */
type Row = [pitch: number, speaks: number, then: number, level: number, round?: number];

const PROGRAMS = index.programs as Record<string, Entry[]>;
const SETS = index.sets as unknown as Record<string, Row[]>;

/** How a note is played, as far as it decides which recording is right. */
export interface Manner {
  /** 1 is an ordinary note. */
  gain?: number;
  /** With the finger, on a bowed instrument. */
  plucked?: boolean;
}

/** A bowed or blown tone: when it is there, and the stretch of it that can go round. */
export interface Held { speaks: number; from: number; to: number }

export interface Recorded {
  file: string;
  pitch: number;
  /** How loud the file is, beside the others. */
  level: number;
  /** By how much its General MIDI twin is quieter than others of theirs. */
  quieter: number;
  /** Decibels by which it was played louder than the note is written. */
  louder: number;
  held?: Held;
}

/**
 * Decibels each is turned down by, to stand where its General MIDI twin stood. The band's
 * volumes and everybody's scores were balanced on those. Measured where most music is written:
 * the loudest tenth of a second of a note, the median over the middle of the range.
 */
const QUIETER: Record<string, number> = {
  piano: 7, glockenspiel: 5, marimba: 3, xylophone: 16, guitar: 3, harp: 4, timpani: 10,
  "strings-violins": 4, "strings-violas": 4, "strings-cellos": 4,
};

/** The loudness each was played at, in decibels from an ordinary note. */
const LAYERS = { pp: -11, mf: 0, ff: 7 } as const;
/** Bent further than this, a note begins to sound like another instrument. */
const FURTHEST = 3;
/** Seconds in which the end of a round is faded into what came before its beginning. */
const FADE = 0.1;
/** Decibels by which a tone may have changed on the way round, and is brought back. */
const DRIFT = 6;

const decibels = ({ gain = 1 }: Manner) => Math.round(20 * Math.log10(Math.max(gain, 1e-3)));
/** The same for two notes that are played on the same recording. */
export const likeness = (program: number, pitch: number, manner: Manner = {}): string =>
  `${program} ${pitch} ${decibels(manner)} ${manner.plucked ?? false}`;

const found = new Map<string, Recorded | null>();

export function recorded(program: number, pitch: number, manner: Manner = {}): Recorded | null {
  const key = likeness(program, pitch, manner);
  let note = found.get(key);
  if (note === undefined) found.set(key, (note = choose(program, pitch, decibels(manner), manner.plucked)));
  return note;
}

function choose(program: number, pitch: number, loudness: number, plucked = false): Recorded | null {
  const entry = PROGRAMS[program]?.find(({ to }) => to === undefined || pitch <= to);
  if (!entry) return null;
  const how = plucked && SETS[`${entry.inst}-pizz-mf`] ? "pizz" : entry.how;
  let best: Recorded | null = null;
  let least = Infinity;
  for (const [dyn, layer] of Object.entries(LAYERS)) {
    const name = `${entry.inst}-${how}-${dyn}`;
    for (const [at, speaks, from, level, round] of SETS[name] ?? []) {
      const off = Math.abs(at - pitch);
      const cost = 2 * off + Math.abs(layer - loudness) / 3;
      if (off > FURTHEST || cost >= least) continue;
      const lasts = how === "arco" || how === "sus";
      if (lasts && !round) continue;
      least = cost;
      best = { file: `${name}-${Math.round(at)}`, pitch: at, level, quieter: 10 ** ((QUIETER[entry.inst] ?? 0) / 20), louder: Math.max(0, layer - loudness), ...(lasts ? { held: { speaks, from, to: from + round! / 44_100 } } : {}) };
    }
  }
  return best;
}

/** The lowest and the highest note there is of an instrument. */
export function rangeOf(program: number): [low: number, high: number] | null {
  const sets = (PROGRAMS[program] ?? []).flatMap(({ inst, how, to = Infinity }) =>
    Object.keys(LAYERS).flatMap((dyn) => SETS[`${inst}-${how}-${dyn}`] ?? []).map(([at]) => at).filter((at) => at <= to));
  return sets.length ? [Math.min(...sets), Math.max(...sets)] : null;
}

/**
 * Joins the end of a round to its beginning, in place. The two are in step, for they were chosen so; what the tone
 * lost in strength on the way is made up for. Gives back where that is in this buffer, to the sample.
 */
export function goRound(buffer: AudioBuffer, held: Held): Held {
  const { sampleRate, numberOfChannels } = buffer, [from, length, fade] = [held.from, held.to - held.from, FADE].map((s) => Math.round(s * sampleRate)) as [number, number, number];
  const to = from + length, channels = Array.from({ length: numberOfChannels }, (_, c) => buffer.getChannelData(c)), [first] = channels;
  if (!first) return held;
  const most = 10 ** (DRIFT / 20), change = Math.sqrt(shared(first, from, from, fade) / shared(first, to, to, fade));
  const step = Math.min(most, Math.max(1 / most, change)) ** (1 / length);
  for (const data of channels) for (let i = from, gain = 1; i < to; i++, gain *= step) data[i]! *= gain;
  const alike = Math.max(0, (2 * shared(first, from, to, fade)) / (shared(first, from, from, fade) + shared(first, to, to, fade)));
  for (const data of channels) for (let i = 0; i < fade; i++) {
    const x = i / fade, last = to - fade + i;
    // Two stretches that are the same add up as they are; two that have nothing in common, by their energies.
    data[last] = (data[last]! * (1 - x) + data[from - fade + i]! * x) / Math.sqrt((1 - x) ** 2 + x ** 2 + 2 * alike * x * (1 - x));
  }
  // Between the last sample and the first, Safari looks at the one behind the last. There it is to find the first, or it ticks.
  for (const data of channels) for (let i = 0; i < 4 && to + i < data.length; i++) data[to + i] = data[from + i]!;
  return { ...held, from: from / sampleRate, to: to / sampleRate };
}

/** What the `length` samples before one place and those before another have in common; of one place, their energy. */
function shared(data: Float32Array, a: number, b: number, length: number): number {
  let sum = 1e-12;
  for (let i = 1; i <= length; i++) sum += (data[a - i] ?? 0) * (data[b - i] ?? 0);
  return sum;
}
