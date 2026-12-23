/**
 * @file Score → what a string player would do: when the bow moves, how it
 *       starts and stops, where it sits, how loud each moment is.
 *
 * Plain data, no audio. The player (player.ts) turns it into sound, the checks
 * read it, and nothing here knows which instrument recordings exist. A marking
 * is either realised here or listed in `unplayed`; it is never dropped quietly.
 */
import { add, toNumber, type Ratio } from "./ratio.js";
import type { Score, ScoreNote } from "./read.js";
import { played, type Played } from "./unroll.js";

/** Decibels for each dynamic: wide enough to hear, narrow enough for a laptop. */
const LEVEL: Record<string, number> = {
  pppp: -27, ppp: -24, pp: -20, p: -16, mp: -12, mf: -9, f: -6, ff: -3, fff: -1, ffff: 1,
};
const UNMARKED = -14;
const FERMATA_SECONDS = 2.2;
const NIENTE = -55;

export type Place = "ord" | "pont" | "tasto" | "flaut" | "legno";
type Style = "plain" | "mart" | "air" | "pesante";

export interface PlannedNote {
  /** Offset of the note in the ABC, as in ScoreNote. */
  id: number;
  start: number;
  written: number;
  pitches: number[];
  grace: number[];
  place: Place;
  plucked: boolean;
  snap: boolean;
  harmonic: boolean;
  tremolo: boolean;
  trill: boolean;
  /** Seconds the bow stays on the string. */
  hold: number;
  attack: number;
  release: number;
  /** Extra decibels at the front of the note, gone within a tenth of a second. */
  accent: number;
  short: boolean;
  /** The pitch this note slides to, and whether it was itself slid into. */
  slideTo: number | null;
  slidInto: boolean;
  vibrato: "non" | "molto" | null;
}

export interface PlannedVoice {
  name: string;
  notes: PlannedNote[];
  /** [seconds, decibels], ascending; straight lines between points. */
  loudness: [number, number][];
}

export interface Performance {
  voices: PlannedVoice[];
  seconds: number;
  /** Words and marks in the score that this performer does not play. */
  unplayed: string[];
}

/** Seconds from the first sound to a point in the music as played. */
export function clock(score: Pick<Played, "tempo">): (at: Ratio) => number {
  const changes = score.tempo.map((t) => ({ at: toNumber(t.at), pace: t.secondsPerWhole, seconds: 0 }));
  for (let i = 1; i < changes.length; i++) {
    const before = changes[i - 1]!;
    changes[i]!.seconds = before.seconds + (changes[i]!.at - before.at) * before.pace;
  }
  return (at) => {
    const x = toNumber(at);
    const change = changes.findLast((c) => c.at <= x) ?? changes[0]!;
    return change.seconds + (x - change.at) * change.pace;
  };
}

const PLACES: [string, Place][] = [
  ["sul pont", "pont"], ["sul tasto", "tasto"], ["flaut", "flaut"], ["col legno", "legno"], ["ord", "ord"], ["arco", "ord"],
];
const STYLES: [string, Style][] = [
  ["mart", "mart"], ["slow air", "air"], ["pesante", "pesante"], ["giusto", "plain"], ["flaut", "air"], ["legato", "air"],
];
const PLAYED_MARKS = new Set([
  ...Object.keys(LEVEL), "sfz", "dot", "tenuto", ">", "accent", "marcato", "^", "open", "snap", "//", "///", "trill",
  "fermata", "~(", "~)", "crescendo(", "crescendo)", "<(", "<)", "diminuendo(", "diminuendo)", ">(", ">)",
]);
const opens = (mark: string) => /^(crescendo|diminuendo|<|>)\($/.test(mark);
const closes = (mark: string) => /^(crescendo|diminuendo|<|>)\)$/.test(mark);
const rises = (mark: string) => /^(crescendo|<)/.test(mark);

/** Dynamics are steps; hairpins and "cresc." are ramps toward the next mark. */
function loudness(events: { note: ScoreNote; start: number; written: number }[]): [number, number][] {
  const marks = events.flatMap((e) =>
    e.note.marks.filter((m) => m in LEVEL).map((m): [number, number] => [e.start, LEVEL[m]!]));
  const points: [number, number][] = [];
  const last = () => points.at(-1)?.[0] ?? -Infinity;
  let now = UNMARKED;
  let ramp: { rising: boolean; niente: boolean } | null = null;

  for (const { note, start, written } of events) {
    const words = note.text.join(" ").toLowerCase();
    if (ramp && note.marks.some(closes)) {
      const until = start + written;
      const goal: [number, number] = ramp.niente
        ? [until, NIENTE]
        : marks.find(([t, level]) =>
            t > start - 1e-6 && t <= until + 0.95 && level !== now && level > now === ramp!.rising) ??
          [until, Math.min(2, Math.max(-40, now + (ramp.rising ? 6 : -6)))];
      const next = marks.find(([t]) => t > start)?.[0];
      const at = next !== undefined && goal[0] > start ? Math.min(goal[0], next - 2e-3) : goal[0];
      points.push([Math.max(at, last() + 1e-3), goal[1]]);
      now = goal[1];
      ramp = null;
    }
    for (const mark of note.marks) {
      if (!(mark in LEVEL)) continue;
      if (last() < start - 1e-3) points.push([start - 1e-3, now], [start, LEVEL[mark]!]);
      else if (last() < start) points.push([start, LEVEL[mark]!]);
      now = LEVEL[mark]!;
    }
    if (words.includes("cresc") && !ramp) {
      const next = marks.find(([t]) => t > start);
      if (next) {
        points.push([start, now], next);
        now = next[1];
      }
    }
    const opening = note.marks.find(opens);
    if (opening) {
      points.push([Math.max(start, last() + 1e-3), now]);
      ramp = { rising: rises(opening), niente: words.includes("niente") };
    }
  }
  return (points.length ? points : [[0, now] as [number, number]]).sort((a, b) => a[0] - b[0]);
}

/** How long the bow stays on, how it starts, how it stops. */
function bow(marks: Set<string>, style: Style, written: number, slidInto: boolean) {
  let [hold, attack, release, accent] = [written, 0.035, 0.06, 0];
  if (style === "mart") [hold, attack, release, accent] = [written * 0.66, 0.007, 0.03, 3];
  else if (style === "air") [attack, release] = [0.07, 0.1];
  else if (style === "pesante") [attack, accent] = [0.02, 1.5];
  if (marks.has("dot")) [hold, release] = [Math.min(written * 0.45, 0.14), 0.03];
  if (marks.has("tenuto")) hold = written;
  if (marks.has(">") || marks.has("accent")) [accent, attack] = [accent + 4, Math.min(attack, 0.012)];
  if (marks.has("marcato") || marks.has("^")) [accent, attack, hold] = [accent + 6, 0.006, Math.min(hold, written * 0.8)];
  if (marks.has("sfz")) [accent, attack] = [accent + 5, 0.004];
  if (slidInto) attack = Math.max(attack, 0.03);
  if (marks.has("open")) [attack, release, accent] = [0.09, 0.15, 0];
  return { hold, attack, release, accent: Math.min(accent, 8) };
}

/**
 * Who sounds when note `i` is reached: its pitches, less any still ringing from a
 * tie, grouped by how long their own ties hold them. In `[CE-] [EG]` the C stops,
 * the E rings on, and the G is new. A tie to a different pitch is no tie.
 */
function strokes(events: { note: ScoreNote; written: number }[], i: number) {
  const tiedInto = (k: number, pitch: number) => {
    const next = events[k + 1]?.note;
    return events[k]!.note.pitches.some((p, n) => p === pitch && events[k]!.note.tied[n]) && Boolean(next?.pitches.includes(pitch));
  };
  const groups = new Map<number, number[]>(); // last event the pitch rings through → pitches
  for (const pitch of events[i]!.note.pitches) {
    if (i > 0 && tiedInto(i - 1, pitch)) continue;
    let until = i;
    while (tiedInto(until, pitch)) until++;
    groups.set(until, [...(groups.get(until) ?? []), pitch]);
  }
  return [...groups].map(([until, pitches]) => {
    const through = events.slice(i, until + 1);
    return { pitches, written: through.reduce((sum, e) => sum + e.written, 0), marks: new Set(through.flatMap((e) => e.note.marks)) };
  });
}

export function perform(written: Score): Performance {
  const score = played(written);
  const seconds = clock(score);
  const unplayed = new Set(written.voices.flatMap((v) => v.bars.flatMap((bar) => bar.marks ?? [])).map((m) => `!${m}!`));
  const voices = score.voices.map((voice): PlannedVoice => {
    const events = voice.notes.map((note) => {
      const start = seconds(note.at);
      const held = note.marks.includes("fermata") ? FERMATA_SECONDS : 0;
      return { note, start, written: seconds(add(note.at, note.dur)) - start + held };
    });
    let place: Place = "ord";
    let style: Style = "plain";
    let vibrato: PlannedNote["vibrato"] = null;
    let plucked = false;
    const notes: PlannedNote[] = [];
    const marksOf: Set<string>[] = [];

    for (let i = 0; i < events.length; i++) {
      const { note, start } = events[i]!;
      for (const words of note.text.map((t) => t.toLowerCase())) {
        const where = PLACES.filter(([key]) => words.includes(key)).at(-1);
        const how = STYLES.filter(([key]) => words.includes(key)).at(-1);
        if (where) place = where[1];
        if (how) style = how[1];
        if (words.includes("pizz")) plucked = true;
        else if (words.includes("arco")) plucked = false;
        if (words.includes("non vib")) vibrato = "non";
        else if (words.includes("molto vib")) vibrato = "molto";
        else if (where && !words.includes("vib") && words.search(/ord|sul |col legno|arco/) >= 0) vibrato = null;
        if (!where && !how && !/cresc|niente|pizz|subito|vib/.test(words)) unplayed.add(words);
      }
      for (const mark of note.marks) if (!PLAYED_MARKS.has(mark)) unplayed.add(`!${mark}!`);
      if (!note.pitches.length) continue;

      const arriving = notes.at(-1);
      const slides = Boolean(arriving && marksOf.at(-1)!.has("~("));
      for (const { pitches, written, marks } of strokes(events, i)) {
        const slidInto = slides && marks.has("~)");
        if (slidInto) arriving!.slideTo = pitches[0]!;
        const stroke = bow(marks, style, written, slidInto);
        const harmonic = marks.has("open");
        const tremolo = marks.has("//") || marks.has("///");
        marksOf.push(marks);
        notes.push({
          id: note.id, start, written, pitches, grace: note.grace, place, plucked,
          snap: marks.has("snap"), harmonic, tremolo, trill: marks.has("trill"), ...stroke,
          short: !harmonic && !tremolo && (stroke.hold < 0.16 || marks.has("dot") || (style === "mart" && stroke.hold < 0.33)),
          slideTo: null, slidInto, vibrato,
        });
      }
    }
    return { name: voice.name || voice.id, notes, loudness: loudness(events) };
  });
  const end = Math.max(0, ...voices.flatMap((v) => v.notes.map((n) => n.start + n.written)));
  return { voices, seconds: end, unplayed: [...unplayed].sort() };
}
