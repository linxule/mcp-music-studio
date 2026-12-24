/**
 * @file A performance as single sounds: one pitch, one start, one length.
 *
 * Grace notes, rolls, turns and trills are written out here, for instruments that
 * strike each note. Whatever plays, draws or exports the music reads this list, so
 * what lights up is what sounds.
 */
import { countWhile } from "./search.js";
import { UNMARKED, type Performance, type PlannedNote, type PlannedVoice } from "./perform.js";

export interface Sound {
  /** Offset of its note in the ABC, or -1 for the band. */
  id: number;
  voice: number;
  /** For a second line in a voice, that voice: the same player plays both. */
  over?: number;
  program: number;
  pitch: number;
  /** Seconds from the start of the music; below zero while counting in. */
  at: number;
  hold: number;
  /** Seconds to die away after that. */
  release: number;
  /** Loudness when it starts and when it is let go; 1 is an ordinary note. */
  gain: number;
  fades: number;
  /** Pitch it slides to before it is let go. */
  slideTo?: number;
  /** With the finger, on a bowed instrument. */
  plucked?: true;
}

/** General MIDI volume that counts as an ordinary note. */
const ORDINARY = 96;
const RELEASE = 0.5;
/** Quick notes are damped, or they smear into the one they decorate. */
const QUICK_RELEASE = 0.08;
const GRACE = 0.08;
const TURN = 0.09;
const TRILL = 0.075;
const CUT = 0.05;
/** Seconds of trilling or bowing after which anyone would stop. */
const TIRED = 60;
/** After this many sounds in one voice, trills and tremolos are played as plain notes. */
const MOST_SOUNDS = 100_000;

interface Stroke {
  at: number;
  hold: number;
  step: number;
  /** Set for a grace note, which has a pitch of its own. */
  pitch?: number;
}

/** One planned note as the strokes that play it. Times are from the note's start. */
export function strokesOf(note: PlannedNote): Stroke[] {
  const strokes: Stroke[] = [];
  let at = 0;
  const quick = (hold: number, step: number, pitch?: number) => {
    strokes.push({ at, hold, step, ...(pitch === undefined ? {} : { pitch }) });
    at += hold;
  };
  const each = Math.min(GRACE, note.written / 2 / (note.grace.length || 1));
  for (const pitch of note.grace) quick(each, 0, pitch);

  const left = note.written - at;
  const { kind, steps } = note.ornament ?? { kind: "plain", steps: [] as number[] };
  if (note.tremolo && left > 2 * TRILL) {
    const busy = Math.min(left, TIRED);
    const times = Math.floor(busy / TRILL);
    for (let i = 0; i < times; i++) quick(busy / times, 0);
    if (busy < left) strokes.push({ at, hold: left - busy, step: 0 });
  } else if (kind === "trill" && left > 3 * TRILL) {
    // It ends on the note itself.
    const busy = Math.min(left, TIRED);
    const times = Math.floor((busy / TRILL - 1) / 2) * 2 + 1;
    for (let i = 0; i < times; i++) quick(busy / times, i % 2 ? steps[0]! : 0);
    if (busy < left) strokes.push({ at, hold: left - busy, step: 0 });
  } else if (kind === "roll" && left > 6 * CUT) {
    // The note three times, cut from above and struck from below.
    const third = left / 3;
    quick(third, 0);
    for (const step of steps) {
      quick(CUT, step);
      quick(third - CUT, 0);
    }
  } else {
    if (kind === "before") for (const step of steps) quick(Math.min(TURN, left / (steps.length + 1)), step);
    strokes.push({ at, hold: Math.max(0.03, note.hold - at), step: 0 });
  }
  return strokes;
}

const amplitude = (decibels: number) => 10 ** (decibels / 20);

export function levelAt(points: PlannedVoice["loudness"], t: number): number {
  const i = countWhile(points, ([x]) => x <= t);
  if (i === 0) return points[0]![1];
  if (i === points.length) return points.at(-1)![1];
  const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
  return y0 + ((y1 - y0) * (t - x0)) / (x1 - x0 || 1);
}

export function soundsOf(performance: Performance): Sound[] {
  const sounds = performance.voices.flatMap((voice, v) => {
    const level = (t: number) => amplitude(levelAt(voice.loudness, t) - UNMARKED);
    let count = 0;
    return voice.notes.flatMap((note) => {
      const strokes = strokesOf(count < MOST_SOUNDS ? note : { ...note, tremolo: false, ornament: null });
      count += strokes.length * note.pitches.length;
      return strokes.flatMap((stroke, i) => {
        const at = note.start + stroke.at;
        const base = (note.volume / ORDINARY) * amplitude(note.accent);
        const last = i === strokes.length - 1;
        return (stroke.pitch === undefined ? note.pitches.map((p) => p + stroke.step) : [stroke.pitch]).map((pitch, p): Sound => ({
          id: note.id, voice: v, program: note.program, pitch, at, hold: stroke.hold, release: last ? RELEASE : QUICK_RELEASE,
          gain: base * level(at), fades: base * level(at + stroke.hold),
          ...(last && note.slideTo !== null && p === 0 ? { slideTo: note.slideTo } : {}),
          ...(note.plucked ? { plucked: true } : {}),
          ...(voice.over === null ? {} : { over: voice.over }),
        }));
      });
    });
  });
  return sounds.sort((a, b) => a.at - b.at || a.voice - b.voice || a.pitch - b.pitch);
}
