/**
 * @file Score → what a string player would do: when the bow moves, how it
 *       starts and stops, where it sits, how loud each moment is.
 *
 * Plain data, no audio. The player (player.ts) turns it into sound, the checks
 * read it, and nothing here knows which instrument recordings exist. A marking
 * is either realised here or listed in `unplayed`; it is never dropped quietly.
 */
import { add, compare, equal, mul, ratio, sub, toNumber, type Ratio } from "./ratio.js";
import { isChord } from "./band.js";
import { beatOf } from "./metre.js";
import type { Score, ScoreNote, ScoreVoice } from "./read.js";
import { countWhile } from "./search.js";
import { lostJumps, played, signIn, type Played } from "./unroll.js";
import { DRUMS } from "../sound/gm.js";

/** Decibels for each dynamic: wide enough to hear, narrow enough for a laptop. */
const LEVEL: Record<string, number> = {
  pppp: -27, ppp: -24, pp: -20, p: -16, mp: -12, mf: -9, f: -6, ff: -3, fff: -1, ffff: 1,
};
/** Music with no dynamics in it is played at mf. */
export const UNMARKED = LEVEL.mf!;
/** The last note of a voice is held this much longer; anywhere else everyone waits, up to this long. */
const FERMATA_SECONDS = 2.2;
const FERMATA_STRETCH = 1.7;
const NIENTE = -55;

export type Place = "ord" | "pont" | "tasto" | "flaut" | "legno";
type Style = "plain" | "mart" | "air" | "pesante";

export interface PlannedNote {
  /** Offset of the note in the ABC, as in ScoreNote. */
  id: number;
  start: number;
  written: number;
  pitches: number[];
  /** General MIDI program; 128 is the drum kit. */
  program: number;
  /** 0 to 127: the accent the metre gives it, or what the band asked for. */
  volume: number;
  grace: number[];
  /** A turn, mordent, trill or roll, and its notes as semitones from this one. */
  ornament: { kind: "before" | "trill" | "roll"; steps: number[] } | null;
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
  id: string;
  name: string;
  /** For a second line, the voice it belongs to. */
  over: number | null;
  /** Shared by the voices whose staves are in one `{ }`. */
  brace?: number;
  band?: ScoreVoice["band"];
  notes: PlannedNote[];
  /** [seconds, decibels], ascending; straight lines between points. */
  loudness: [number, number][];
}

/** A written note, each time it comes round, and how long it is held: what a finger on the page would follow. */
export interface Head {
  id: number;
  from: number;
  to: number;
  /** Nothing sounds, and time passes. */
  rest?: true;
}

export interface Performance {
  voices: PlannedVoice[];
  /** In the order they come. */
  heads: Head[];
  /** When the first sound is: 0, or earlier if bars are counted in. */
  begins: number;
  seconds: number;
  /** For whoever counts in beats: where each tempo starts, in seconds and in whole notes. */
  tempo: { seconds: number; whole: number; secondsPerWhole: number }[];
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
    const change = changes[Math.max(0, countWhile(changes, (c) => c.at <= x) - 1)]!;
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
  "fermata", "roll", "gmark", "turn", "turnx", "invertedturn", "mordent", "lowermordent", "uppermordent", "pralltriller",
  "emphasis", "wedge", "upbow", "downbow", "~(", "~)", "crescendo(", "crescendo)", "<(", "<)", "diminuendo(", "diminuendo)", ">(", ">)",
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
  /** The hairpin that is closed on the note that begins at `start` ends at `until`. */
  const end = ({ rising, niente }: NonNullable<typeof ramp>, start: number, until: number) => {
    const goal: [number, number] = niente
      ? [until, NIENTE]
      : marks.find(([t, level]) => t > start - 1e-6 && t <= until + 0.95 && level !== now && level > now === rising) ??
        [until, Math.min(2, Math.max(-40, now + (rising ? 6 : -6)))];
    const next = marks.find(([t]) => t > start)?.[0];
    const at = next !== undefined && goal[0] > start ? Math.min(goal[0], next - 2e-3) : goal[0];
    points.push([Math.max(at, last() + 1e-3), goal[1]]);
    now = goal[1];
    ramp = null;
  };

  for (const { note, start, written } of events) {
    const words = note.text.join(" ").toLowerCase(), closing = note.marks.filter(closes).length, open = ramp;
    // With this note, unless the note has one of its own.
    if (open && closing) end(open, start, closing > 1 ? start : start + written);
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
      // One that begins and ends on this note: a long note that swells, a last one that fades.
      if (closing > (open ? 1 : 0)) end(ramp, start, start + written);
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

/** How a voice first spells each letter: C in a tune in D is C sharp. */
function spellingIn(notes: readonly ScoreNote[]): Map<string, number> {
  const spelt = new Map<string, number>();
  for (const note of notes) note.letters.forEach((letter, i) => { if (!spelt.has(letter)) spelt.set(letter, note.pitches[i]!); });
  return spelt;
}

/** The nearest step above or below, spelled as this voice spells that letter. */
function neighbour(note: ScoreNote, spelt: ReadonlyMap<string, number>, step: 1 | -1): number {
  const letter = note.letters[0];
  if (!letter) return 2 * step;
  const next = "CDEFGAB"["CDEFGAB".indexOf(letter) + step] ?? (step > 0 ? "C" : "B");
  const pitch = spelt.get(next) ?? { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[next]!;
  const distance = (((pitch - note.pitches[0]!) % 12) + 12) % 12;
  const interval = step > 0 ? distance : distance - 12;
  return Math.abs(interval) >= 1 && Math.abs(interval) <= 3 ? interval : 2 * step;
}

const ORNAMENTS: Record<string, (up: number, down: number) => NonNullable<PlannedNote["ornament"]>> = {
  trill: (up) => ({ kind: "trill", steps: [up] }),
  roll: (up, down) => ({ kind: "roll", steps: [up, down] }),
  gmark: (up, down) => ({ kind: "roll", steps: [up, down] }),
  uppermordent: (up) => ({ kind: "before", steps: [0, up] }),
  pralltriller: (up) => ({ kind: "before", steps: [0, up] }),
  mordent: (_, down) => ({ kind: "before", steps: [0, down] }),
  lowermordent: (_, down) => ({ kind: "before", steps: [0, down] }),
  turn: (up, down) => ({ kind: "before", steps: [up, 0, down] }),
  turnx: (up, down) => ({ kind: "before", steps: [up, 0, down] }),
  invertedturn: (up, down) => ({ kind: "before", steps: [down, 0, up] }),
};

/** The kit, timpani, agogô, woodblocks, taiko, toms and the synthetic ones. */
const STRUCK: ReadonlySet<number> = new Set([DRUMS, 47, 113, 115, 116, 117, 118]);
const ROLLS = ["trill", "roll", "gmark"];

function ornamentOf(marks: ReadonlySet<string>, note: ScoreNote, spelt: ReadonlyMap<string, number>): PlannedNote["ornament"] {
  const mark = Object.keys(ORNAMENTS).find((m) => marks.has(m));
  return mark ? ORNAMENTS[mark]!(neighbour(note, spelt, 1), neighbour(note, spelt, -1)) : null;
}

/** A held note in the middle of the music holds everybody: the time it takes is stretched. */
function waitAtFermatas(score: Played): Score["tempo"] {
  const spans = score.voices.flatMap((v) => v.notes.slice(0, -1).filter((n) => n.marks.includes("fermata")).map((n) => ({ from: n.at, to: add(n.at, n.dur) })))
    .sort((a, b) => compare(a.from, b.from));
  const written = score.tempo;
  const tempo: Score["tempo"] = [];
  let [next, pace, done] = [0, written[0]!, ratio(-1)];
  /** The changes up to `t`, at this many times their length. */
  const upTo = (t: Ratio, stretch: number) => {
    for (; next < written.length && compare(written[next]!.at, t) < 0; next++) {
      pace = written[next]!;
      tempo.push({ ...pace, secondsPerWhole: pace.secondsPerWhole * stretch });
    }
    // One exactly here is the pace from here on.
    for (; next < written.length && equal(written[next]!.at, t); next++) pace = written[next]!;
  };
  for (const { from, to } of spans) {
    if (compare(from, done) < 0) continue; // two voices, one fermata
    if (tempo.length && equal(tempo.at(-1)!.at, from)) tempo.pop(); // straight after another
    done = to;
    upTo(from, 1);
    const stretch = Math.min(FERMATA_STRETCH, 1 + FERMATA_SECONDS / (toNumber(sub(to, from)) * pace.secondsPerWhole));
    tempo.push({ ...pace, at: from, secondsPerWhole: pace.secondsPerWhole * stretch });
    upTo(to, stretch);
    tempo.push({ ...pace, at: to });
  }
  tempo.push(...written.slice(next));
  return tempo;
}

/**
 * What the page does not show and the ear should hear: `%%MIDI transpose`, a
 * percussion channel, and the metre's accents (`%%MIDI beat`). Done on the written
 * score, where a note still knows its place in the bar.
 */
function sounding(score: Score): Score {
  const voices = score.voices.map((voice): ScoreVoice => {
    if (voice.band) return voice;
    const { id } = voice.over === null ? voice : score.voices[voice.over]!;
    /** The latest of these commands before a note, in the order they are written. */
    const listen = (...commands: string[]) => {
      const mine = score.directives.filter((d) => (d.voice === null || d.voice === id) && commands.includes(d.command));
      return (note: ScoreNote) => mine[countWhile(mine, (d) => d.offset < note.id) - 1];
    };
    const [accents, even, moved] = [listen("beat"), listen("beataccents", "nobeataccents"), listen("transpose")];
    if (!score.directives.length && !voice.bars.length) return voice;
    return { ...voice, notes: voice.notes.map((note) => {
      const bar = voice.bars[note.bar]!;
      const beat = beatOf(bar.signature);
      const early = bar.index === 0 && bar.meter && compare(bar.length, bar.meter) < 0 ? sub(bar.meter, bar.length) : ratio(0);
      const place = mul(add(sub(note.at, bar.at), early), ratio(beat.d, beat.n));
      const [first, strong, weak] = (accents(note)?.params ?? ["105", "95", "85"]).map(Number);
      const shift = Number(moved(note)?.params.at(-1) ?? 0) || 0;
      return {
        ...note,
        pitches: shift && note.program !== DRUMS ? note.pitches.map((p) => p + shift) : note.pitches,
        volume: even(note)?.command === "nobeataccents" ? strong! : place.n === 0n ? first! : place.d === 1n ? strong! : weak!,
      };
    }) };
  });
  return { ...score, voices };
}

export function perform(written: Score): Performance {
  const score = played(sounding(written));
  const tempo = waitAtFermatas(score);
  const seconds = clock({ tempo });
  const unplayed = new Set([
    ...lostJumps(written),
    ...written.voices.flatMap((v) => v.bars.flatMap((bar) => bar.marks ?? [])).filter((m) => !signIn(m)).map((m) => `!${m}!`),
  ]);
  const heads: Head[] = [];
  let end = 0;
  const voices = [...score.voices, ...(score.countIn ? [score.countIn] : [])].map((voice): PlannedVoice => {
    const events = voice.notes.map((note, i) => {
      const start = seconds(note.at);
      const held = i === voice.notes.length - 1 && note.marks.includes("fermata") ? FERMATA_SECONDS : 0;
      return { note, start, written: seconds(add(note.at, note.dur)) - start + held };
    });
    for (const { note, start, written } of events) {
      end = Math.max(end, start + written);
      if (note.id >= 0) heads.push({ id: note.id, from: start, to: start + written, ...(note.pitches.length ? {} : { rest: true }) });
    }
    const spelt = spellingIn(voice.notes);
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
        if (!where && !how && !signIn(words) && !/cresc|niente|pizz|subito|vib/.test(words)) unplayed.add(words);
      }
      for (const mark of note.marks) if (!PLAYED_MARKS.has(mark) && !signIn(mark)) unplayed.add(`!${mark}!`);
      if (note.chord && !isChord(note.chord)) unplayed.add(`"${note.chord}"`);
      if (!note.pitches.length) continue;

      const arriving = notes.at(-1);
      const slides = Boolean(arriving && marksOf.at(-1)!.has("~("));
      for (const { pitches, written, marks } of strokes(events, i)) {
        const slidInto = slides && marks.has("~)");
        if (slidInto) arriving!.slideTo = pitches[0]!;
        const stroke = bow(marks, style, written, slidInto);
        const harmonic = marks.has("open");
        // On a drum the note beside it is another drum: whatever shakes or rolls is a roll on this one.
        const drum = STRUCK.has(note.program), tremolo = marks.has("//") || marks.has("///") || (drum && ROLLS.some((mark) => marks.has(mark)));
        marksOf.push(marks);
        notes.push({
          id: note.id, start, written, pitches, program: note.program, volume: note.volume ?? 95,
          grace: note.grace, ornament: drum ? null : ornamentOf(marks, note, spelt), place, plucked,
          snap: marks.has("snap"), harmonic, tremolo, trill: !drum && marks.has("trill"), ...stroke,
          short: !harmonic && !tremolo && (stroke.hold < 0.16 || marks.has("dot") || (style === "mart" && stroke.hold < 0.33)),
          slideTo: null, slidInto, vibrato,
        });
      }
    }
    const { name, id } = voice.over === null ? voice : score.voices[voice.over]!;
    return { id, name: name || id, over: voice.over, ...(voice.brace ? { brace: voice.brace } : {}), ...(voice.band ? { band: voice.band } : {}), notes, loudness: loudness(events) };
  });
  return {
    voices, heads: heads.sort((a, b) => a.from - b.from), begins: Math.min(0, seconds(score.countIn?.bars[0]?.at ?? ratio(0))), seconds: end, unplayed: [...unplayed].sort(),
    tempo: tempo.map((t) => ({ seconds: seconds(t.at), whole: toNumber(t.at), secondsPerWhole: t.secondsPerWhole })),
  };
}
