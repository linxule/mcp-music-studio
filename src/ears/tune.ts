/**
 * @file The key a pattern seems to be in, and the names of its chords. A key is a guess and is told
 * as one: the scale that leaves the fewest notes out, on the note that the bass comes home to.
 */
import { chordOf } from "../strudel/chord-names.js";
import { Chord, Note as Tone, Scale } from "tonal";
import { friendlyChordSymbol } from "../shared/harmony.js";
import { loopOf, type Heard, type Part, type PartNote } from "./hear.js";

const MODES = [
  { name: "major", scale: "major", cost: 0 },
  { name: "minor", scale: "minor", cost: 0 },
  { name: "harmonic minor", scale: "harmonic minor", cost: 0.05 },
  { name: "dorian", scale: "dorian", cost: 0.1 },
  { name: "mixolydian", scale: "mixolydian", cost: 0.12 },
  { name: "phrygian", scale: "phrygian", cost: 0.3 },
  { name: "lydian", scale: "lydian", cost: 0.3 },
] as const;
const TONICS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_TONICS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
const MAJORISH = new Set(["major", "mixolydian", "lydian"]);

export interface Key {
  name: string;
  /** Another that these notes fit as well. */
  or: string | null;
  /** The key's own notes, spelled as it spells them. */
  spelled: Map<number, string>;
  /** The key's own notes, as steps from C. */
  inside: ReadonlySet<number>;
  /** Which notes are not in it. */
  outside: PartNote[];
}

const chroma = (n: PartNote) => ((Math.round(n.pitch!) % 12) + 12) % 12;
/** How much a note counts: long ones more, but a drone is not a whole tune. */
const weight = (n: PartNote) => Math.min(1, Math.max(0.06, n.to - n.from));

/**
 * One player who is wrong all through does not decide what the others are in: a bass on C# under a tune
 * in C is outside of C, and not the tune outside of C#.
 */
export function keyOf(parts: readonly Part[]): Key | null {
  const tuneful = parts.filter((p) => p.tuned).map((p) => p.notes.filter((n) => n.pitch !== null)), all = tuneful.flat(), key = keyOfNotes(all);
  if (tuneful.length < 2 || (key && !key.outside.length)) return key;
  for (const wrong of tuneful) {
    const others = tuneful.filter((x) => x !== wrong).flat(), theirs = keyOfNotes(others);
    if (!theirs || theirs.outside.length) continue;
    const outside = all.filter((n) => !theirs.inside.has(chroma(n)));
    if (outside.length > wrong.length * 0.6) return { ...theirs, outside };
  }
  return key;
}

/** Null for fewer than five different notes: that is a riff, and may be in many keys. */
export function keyOfNotes(notes: readonly PartNote[]): Key | null {
  if (!notes.length) return null;
  const all = Array<number>(12).fill(0), low = Array<number>(12).fill(0);
  const lowest = Math.min(...notes.map((n) => n.pitch!));
  for (const n of notes) {
    all[chroma(n)]! += weight(n);
    if (n.pitch! < Math.max(52, lowest + 7)) low[chroma(n)]! += weight(n);
  }
  if (all.filter(Boolean).length < 5) return null;
  const total = all.reduce((a, b) => a + b), bass = low.reduce((a, b) => a + b) || 1;
  const first = notes.filter((n) => n.from < 1).reduce<PartNote | null>((a, b) => (!a || b.from < a.from || (b.from === a.from && b.pitch! < a.pitch!) ? b : a), null);
  const ranked = MODES.flatMap(({ name, scale, cost }) => TONICS.map((flat, tonic) => {
    const root = MAJORISH.has(name) ? flat : MINOR_TONICS[tonic]!;
    const own = Scale.get(`${root} ${scale}`).notes, inside = new Set(own.map((x) => Tone.chroma(x)!));
    const out = all.reduce((sum, w, c) => (inside.has(c) ? sum : sum + w), 0) / total;
    const home = (all[tonic]! + 0.5 * all[(tonic + 7) % 12]!) / total + low[tonic]! / bass + (first && chroma(first) === tonic ? 0.25 : 0);
    return { name: `${root} ${name}`, own, inside, score: 0.35 * home - 3 * out - cost, out };
  })).sort((a, b) => b.score - a.score);
  const best = ranked[0]!;
  // Mostly outside of any key: atonal, chromatic, or drums at a pitch.
  if (best.out > 0.2) return null;
  const next = ranked.find((k) => / (major|minor)$/.test(k.name) && k.name.split(" ")[0] !== best.name.split(" ")[0] && k.out <= best.out + 0.03 && best.score - k.score < 0.12);
  return {
    name: best.name, or: next?.name ?? null,
    spelled: new Map(best.own.map((x) => [Tone.chroma(x)!, x])), inside: best.inside,
    outside: notes.filter((n) => !best.inside.has(chroma(n))),
  };
}

export interface Stretch { key: Key; from: number; to: number }
/**
 * A piece that goes from one key to another is in neither as a whole. Its stretches, where each is in one key
 * without a note outside of it, and there are at least two keys and at most four stretches; or null.
 */
export function keysInTurn(parts: readonly Part[], bars: number): Stretch[] | null {
  const notes = parts.filter((p) => p.tuned).flatMap((p) => p.notes.filter((n) => n.pitch !== null && n.from < bars));
  for (const size of [16, 8, 4]) {
    if (bars < 2 * size || bars % size) continue;
    const stretches: Stretch[] = [];
    for (let from = 0; from < bars; from += size) {
      const here = notes.filter((n) => n.from >= from - 1e-6 && n.from < from + size - 1e-6).map((n) => ({ ...n, from: n.from - from, to: n.to - from })), last = stretches.at(-1);
      // Few notes that fit where we are say nothing of another key.
      if (last && here.every((n) => last.key.inside.has(chroma(n)))) { last.to = from + size; continue; }
      const key = keyOfNotes(here);
      if (!key || key.outside.length) { stretches.length = 0; break; }
      stretches.push({ key, from, to: from + size });
    }
    if (stretches.length > 1 && stretches.length <= 4) return stretches;
  }
  return null;
}

const SHARPS = ["c", "c#", "d", "eb", "e", "f", "f#", "g", "ab", "a", "bb", "b"];
/** From 8 to 20,000 Hz. */
export const isHeard = (pitch: number): boolean => pitch >= 0 && pitch <= 136;
/** As Strudel writes it: `eb4`. A pitch between two keys is the nearest one, and one that nobody hears has no name. */
export function pitchName(pitch: number, key: Key | null): string {
  if (!isHeard(pitch)) return pitch < 60 ? "far too low" : "far too high";
  const p = Math.round(pitch), c = ((p % 12) + 12) % 12, name = (key?.spelled.get(c) ?? SHARPS[c]!).toLowerCase();
  // b# and cb are written with the octave of the letter.
  const octave = Math.floor(p / 12) - 1 + (name === "cb" ? 1 : name === "b#" ? -1 : 0);
  return `${name}${octave}`;
}

export interface Harmony { names: string[]; /** Bars from one chord to the next, if it is always the same. */ every: number | null; /** After how many chords they come back. */ loop: number | null }

const PLAIN = /^[A-G][#b]?(m|maj7|7|m7|m7b5|dim7|dim|aug|6|m6|sus4|sus2|7sus4|9|maj9|m9|add9|madd9|6add9|11|m11|13|m13|7b9|7#9|7#11|7b13|mMaj7)?$/;

/** The name for these notes, the lowest first: as few letters as there are for it, and none that nobody writes. */
function named(notes: readonly string[]): string | null {
  const names = Chord.detect([...notes]).map(friendlyChordSymbol);
  const plain = names.find((x) => PLAIN.test(x)) ?? names.find((x) => PLAIN.test(x.split("/")[0]!));
  return plain ?? null;
}

/** A fifth that is left out is still meant: G B F is a G7. */
const withFifth = (notes: readonly string[]) => { const fifth = Tone.transpose(notes[0]!, "5P"); return notes.some((n) => Tone.chroma(n) === Tone.chroma(fifth)) ? notes : [...notes, fifth]; };

/** The chords that are struck as chords, by name, in order, each over the bass that sounds with it; null where there are none, or most have no name. */
export function chordsOf({ parts }: Heard, key: Key | null): Harmony | null {
  const struck = new Map<number, PartNote[]>(), basses: PartNote[] = [];
  for (const part of parts) {
    if (!part.tuned) continue;
    const at = new Map<number, PartNote[]>();
    for (const n of part.notes) if (n.pitch !== null) { const t = Math.round(n.from * 48) / 48; at.get(t)?.push(n) ?? at.set(t, [n]); if (n.pitch < 50) basses.push(n); }
    for (const [t, notes] of at) if (new Set(notes.map(chroma)).size >= 3) struck.get(t)?.push(...notes) ?? struck.set(t, [...notes]);
  }
  basses.sort((a, b) => a.from - b.from);
  const row: { at: number; name: string }[] = [];
  let same = "";
  let unknown = 0, from = 0;
  for (const [at, notes] of [...struck].sort((a, b) => a[0] - b[0])) {
    // The same chord struck again is the same chord, whatever the bass does under it.
    const written = chordOf(notes, (at) => key?.spelled.get(at)?.replace(/^./, (x) => x.toUpperCase()));
    const its = written ?? [...new Set(notes.map(chroma))].sort((a, b) => a - b).join();
    if (its === same) continue;
    same = its;
    if (written) { if (row.at(-1)?.name !== written) row.push({ at, name: written }); continue; }
    while (from < basses.length && basses[from]!.from < at - 1) from++;
    const under: PartNote[] = [];
    for (let i = from; i < basses.length && basses[i]!.from < at + 0.03; i++) if (basses[i]!.to > at + 0.03) under.push(basses[i]!);
    const spell = (list: readonly PartNote[]) => [...new Set([...list].sort((a, b) => a.pitch! - b.pitch!).map((n) => key?.spelled.get(chroma(n)) ?? SHARPS[chroma(n)]!.replace(/^./, (x) => x.toUpperCase())))];
    const alone = named(spell(notes)), over = under.length ? named(spell([...under, ...notes])) ?? named(withFifth(spell([...under, ...notes]))) : null;
    // With its bass if that makes it plainer: E G B D over a C is Cmaj9.
    const name = over && (!alone || !over.includes("/")) ? over : alone;
    if (!name) unknown++;
    const called = name ?? "?";
    if (row.at(-1)?.name !== called) row.push({ at, name: called });
  }
  if (!row.length || unknown > struck.size / 4) return null;
  const names = row.map((c) => c.name), loop = loopOf(names);
  const steps = new Set(row.slice(1).map((c, i) => Math.round((c.at - row[i]!.at) * 24) / 24));
  return { names: loop ? names.slice(0, loop) : names, every: steps.size === 1 ? [...steps][0]! : null, loop };
}
