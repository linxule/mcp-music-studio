/**
 * @file What comes out of the sealed reader: text, and here it is made into data again. The code in
 * there was written by others and can say anything, also in our name. So nothing is taken for what
 * it should be: every field is asked for its kind and cut to a length, and what is left is numbers
 * and names, which our words outside put in quotes (src/shared/theirs.ts).
 */
import type { Part as LanePart } from "../lanes/lanes.js";
import { withChord } from "../strudel/chord-names.js";
import type { Note } from "../strudel/notes.js";

/** What goes in: the code, how many cycles are looked at for mistakes, and the tempo there is, for code that names none. */
export interface Asked { code: string; cycles: number; going?: number }
/** Bars, and where to stop. */
export interface Ask { from: number; to: number; most: number; ms: number }

/** What went wrong, in the words of whoever threw it. `message` is empty where not even an error could be made of it: then the memory was full. */
export interface Thrown { name: string; message: string; line: number | null; column: number | null }

/** Something went wrong and the music plays on: where, and what was said. */
export interface Warning { from: "onFrame" | "onEvent" | "remember" | "score"; said: string; /** Which score. */ of?: string }

/** What the code did when it ran, and what its pattern plays in the first cycles. */
export interface Ran {
  /** It came to no pattern. */
  error: Thrown | null;
  /** It did, and that threw when it was asked for its notes. */
  lost: Thrown | null;
  /** It was stopped: it wanted so many cycles at once. */
  expands: number | null;
  /** What it has put something else in the place of, in the language itself: `Array.prototype.map`. */
  changed: string | null;
  /** What it looked for that a browser has, and the reader has not: `Intl`. */
  missed: string | null;
  /** The tempo that the code sets, in cycles a second, and the one it goes at. */
  cps: number | null;
  pace: number;
  onsets: number;
  usesNotes: boolean;
  sounds: { s: string; bank: string | null }[];
  /** Sounds that this code has made itself, with score(). */
  own: string[];
  /** The words of its mini-notation, where they stand. */
  words: [from: number, to: number][];
  layers: number;
  usesHydra: boolean;
  visuals: string[];
  sampleUrls: string[];
  warnings: Warning[];
  logs: string[];
}

/** What it plays from one bar to another. */
export interface Stretch {
  until: number;
  /** What it threw there. */
  problem: string | null;
  parts: (Pick<LanePart, "id" | "notes"> & { named: string | null; from: number; to: number })[];
  /** Where in the code the notes were written that it plays. */
  struck: number[];
  /** What Strudel said meanwhile. */
  logs: string[];
  changed: string | null;
}

/** `work`: it has done more than any piece does. `time`: only the clock ran out, and that may be this computer's doing. */
export type Why = "work" | "time" | "memory" | "waits" | "deep" | "broken";
/** Why there is no answer. Known from how it ended, and never from what was said. */
export class Stopped extends Error {
  constructor(readonly why: Why, detail = "") { super(`${why}${detail && `: ${detail}`}`); }
}

export const MOST_SOUNDS = 64, MOST_NOTES = 20_000, MOST_CONTROLS = 80, MOST_LINES = 64;
/** Characters, and brackets, of one answer. Of all the pieces we know, the longest takes half of the one and a quarter of the other. */
export const LONGEST = 2_000_000;
const MOST_BRACKETS = 100_000;
const LONGEST_LINE = 400, MOST_PARTS = 400, MOST_PLACES = 20_000;

const CALLS = ["onFrame", "onEvent", "remember", "score"] as const;

type Bag = Record<string, unknown>;
const bag = (x: unknown): Bag => (x && typeof x === "object" && !Array.isArray(x) ? (x as Bag) : {});
const text = (x: unknown, most = LONGEST_LINE): string => (typeof x === "string" ? x.slice(0, most) : "");
const textOrNull = (x: unknown, most?: number) => (typeof x === "string" ? text(x, most) : null);
const number = (x: unknown, otherwise: number): number => (typeof x === "number" && Number.isFinite(x) ? x : otherwise);
const numberOrNull = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const list = <T>(x: unknown, most: number, each: (x: unknown) => T): T[] => (Array.isArray(x) ? x.slice(0, most).map(each) : []);
const lines = (x: unknown) => list(x, MOST_LINES, (line) => text(line));
const thrown = (x: unknown): Thrown | null => {
  if (!x || typeof x !== "object") return null;
  const it = bag(x);
  return { name: text(it.name, 60), message: text(it.message, 2000), line: numberOrNull(it.line), column: numberOrNull(it.column) };
};

/** Text becomes data only when it is short enough: a megabyte of brackets makes a hundred of lists. */
export function dataFrom(said: string): Bag {
  let brackets = 0;
  if (said.length <= LONGEST) for (let i = 0; i < said.length && brackets <= MOST_BRACKETS; i++) { const c = said.charCodeAt(i); if (c === 91 || c === 123) brackets++; }
  if (said.length > LONGEST || brackets > MOST_BRACKETS) throw new Stopped("broken", "too long an answer");
  return bag(JSON.parse(said));
}
const above = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);
/** Characters of the code, each stretch of them once. */
function placesIn(x: unknown, length: number): [number, number][] {
  const seen = new Set<string>();
  return list(x, MOST_PLACES, (it) => (Array.isArray(it) ? [it[0], it[1]] : [])).filter((it): it is [number, number] => {
    const [from, to] = it, key = `${from} ${to}`;
    return Number.isInteger(from) && Number.isInteger(to) && (from as number) >= 0 && (from as number) <= (to as number) && (to as number) <= length && !seen.has(key) && !!seen.add(key);
  });
}

/** `length`: that of the code. */
export function ranFrom(said: string, length: number): Ran {
  const it = dataFrom(said);
  return {
    error: thrown(it.error), lost: thrown(it.lost), expands: above(it.expands), changed: textOrNull(it.changed, 80), missed: textOrNull(it.missed, 80),
    cps: above(it.cps), pace: above(it.pace) ?? 0.5,
    onsets: Math.max(0, number(it.onsets, 0)), usesNotes: it.usesNotes === true,
    sounds: list(it.sounds, 4 * MOST_SOUNDS, (x) => { const { s, bank } = bag(x); return { s: text(s), bank: textOrNull(bank) }; }), own: list(it.own, 4 * MOST_SOUNDS, (x) => text(x)),
    words: placesIn(it.words, length),
    layers: number(it.layers, 0), usesHydra: it.usesHydra === true,
    visuals: lines(it.visuals), sampleUrls: lines(it.sampleUrls), warnings: list(it.warnings, MOST_LINES, (x) => { const { from, said, of } = bag(x); return { from: CALLS.find((name) => name === from) ?? "onFrame", said: text(said), of: text(of, 60) }; }), logs: lines(it.logs),
  };
}

/** A control as it comes out: what is neither number, word nor switch only says that it is there. */
function control(x: unknown): unknown {
  if (typeof x === "string") return text(x);
  if (typeof x === "number" || typeof x === "boolean" || x === null) return x;
  return Array.isArray(x) ? x.slice(0, 16).map((y) => (typeof y === "number" || typeof y === "boolean" ? y : text(y))) : {};
}
function noteFrom(x: unknown): Note {
  const [from, to, pitch, sound, variant, gain, controls, chord] = Array.isArray(x) ? x : [], begins = number(from, 0);
  return {
    from: begins, to: Math.max(begins, number(to, begins)), pitch: numberOrNull(pitch), sound: text(sound), variant: number(variant, 0), gain: Math.max(0, number(gain, 0)),
    controls: Object.fromEntries(Object.entries(bag(controls)).slice(0, MOST_CONTROLS).map(([key, value]) => [text(key), control(value)])),
    part: null, muted: false, places: [], context: Array.isArray(chord) ? withChord([text(chord[0], 40), typeof chord[1] === "number" ? chord[1] : text(chord[1], 12)]) : {},
  };
}
/** `asked`: what it was asked for. Nothing before that and nothing after it is taken. `length`: that of the code. */
export function stretchFrom(said: string, asked: { from: number; to: number }, length: number): Stretch {
  const it = dataFrom(said), until = Math.min(asked.to, Math.max(asked.from, number(it.until, asked.from)));
  let left = MOST_NOTES;
  return {
    until, problem: textOrNull(it.problem),
    parts: list(it.parts, MOST_PARTS, (x) => {
      const { id, named, from, to, notes } = bag(x), its = list(notes, left, noteFrom).filter((n) => n.from >= asked.from && n.from < until);
      left -= its.length;
      return { id: text(id), named: textOrNull(named), from: number(from, 0), to: number(to, 0), notes: its };
    }),
    struck: [...new Set(list(it.struck, MOST_PLACES, (at) => number(at, -1)))].filter((at) => Number.isInteger(at) && at >= 0 && at <= length),
    logs: lines(it.logs), changed: textOrNull(it.changed, 80),
  };
}
