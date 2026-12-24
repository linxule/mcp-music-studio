/**
 * @file What can be known about a sound by listening to it: the shapes in which it is told.
 *
 * Seconds count from the beginning of the sound. Decibels are relative, except LUFS and dBTP, which
 * are those of ITU-R BS.1770 and count from full scale. Where there was nothing to measure a value
 * is null, never a very small number. All of it survives JSON.
 */

/** Plain samples: one or two channels. One is heard from both sides, as a browser plays it, and so is 3 LU louder than a meter says that takes it for one loudspeaker. */
export interface Audio {
  channels: readonly Float32Array[];
  rate: number;
}

/** A note as it was written, in seconds of the sound that is listened to. */
export interface Written {
  at: number;
  /** When it is let go. */
  until: number;
  /** Seconds that it rings on, if that is known: 0.4. */
  rings?: number;
  /** A MIDI number, with a fraction if need be; null for a drum or a noise. */
  pitch: number | null;
  /** Who plays it: the same name as the part's sound has. */
  part: string;
  /** How loud beside the others; 1 is ordinary, and 0 is not to be heard. */
  gain: number;
  /** What it is played on, where one part has several: each has overtones of its own, and notes are held against those of the same sound. */
  sound?: number | string;
  /** Its sound begins once and at its time, as a string or a drum does. Without this it may wait, or begin again, as a loop or an echo does, and nobody calls that a fault. */
  once?: boolean;
  /** Something bends or filters it, so that its overtones do not tell its pitch. Then it is only asked whether anything is there. */
  bent?: boolean;
  /** Whatever the asker knows it by. It comes back with what is said about the note. */
  id?: number | string;
}

/** The bars in the order in which they are heard. */
export interface Bars {
  /** Seconds at which each begins, and at the end of the list where the last one ends. */
  at: readonly number[];
  /** What each is called where the music is written: a bar that is repeated comes twice with one number. */
  numbers: readonly number[];
}

/** Where in the sound something is: the seconds, and the numbers of the bars it touches, each once and in order. None without bars. */
export interface Place { from: number; to: number; bars: number[] }

// ------------------------------------------------------------------ the whole

export interface Loudness {
  /** LUFS, of all of it, with the pauses left out. */
  integrated: number | null;
  /** The loudest 400 ms and the loudest three seconds, LUFS. */
  momentary: number | null;
  shortTerm: number | null;
  /** LU between the soft and the loud passages (EBU Tech 3342). Says little under a minute. */
  range: number | null;
  /** dBTP: the peak of the wave between the samples too. Above 0 a loudspeaker's converter clips. */
  truePeak: number | null;
}

/** The regions people talk about, from the lowest up. */
export const REGIONS = [
  { name: "sub", from: 20, to: 60 },
  { name: "bass", from: 60, to: 150 },
  { name: "low mids", from: 150, to: 400 },
  { name: "mids", from: 400, to: 2000 },
  { name: "presence", from: 2000, to: 6000 },
  { name: "air", from: 6000, to: 16000 },
] as const;
export type Region = (typeof REGIONS)[number]["name"];

export interface Balance {
  /** How much of what is heard sits in each region, from 0 to 1 and 1 together: shares of loudness, not of power. */
  shares: Record<Region, number>;
  /** The middle of what is heard, in hertz: as much below it as above. Darker is lower. */
  centre: number | null;
}

export interface Image {
  /** 0 is one point in the middle, 1 is all sides and no middle. */
  width: number;
  /** -1 is all left, 1 is all right. */
  leans: number;
  /** LU that are lost when one loudspeaker plays both channels: 0 for what is in the middle, 3 for two sides that have nothing in common, more when they cancel each other. */
  lostInMono: number | null;
}

export type FaultKind =
  /** The wave goes past full scale for long enough to be heard, and is cut off there; or its tops were cut off before it came here. */
  | "clipping"
  /** The limiter holds it down: what is written louder there comes out no louder, only denser. Told when it is known what went into the limiter. */
  | "squeezed"
  /** A jump in the wave where no note begins. */
  | "click"
  /** The sound breaks off in the middle of the music and comes back. */
  | "hole"
  /** It ends while something still sounds. */
  | "cut off"
  /** Nothing is heard at all. */
  | "silence"
  /** Samples that are no numbers: whatever made them has failed. Silence is heard in their place. */
  | "broken"
  /** The wave stands off its middle: it costs loudness, and clicks where it starts and stops. */
  | "offset";

export interface Fault extends Place {
  kind: FaultKind;
  /** How many of them there are in this place. */
  times: number;
  /** broken: 0. clipping: of the highest sample, over full scale; 0 or less where it is cut off already. squeezed: how much is taken away at most. click: how far the wave jumps, beside the loudness of the piece. hole: how loud it is around it, beside the piece. cut off: under the loudness of the piece. offset: of the offset, from full scale. */
  decibels: number;
}

/** One bar as it is heard. */
export interface BarHeard {
  bar: number;
  at: number;
  /** LUFS, or null when it is silent. */
  loudness: number | null;
  balance: Balance;
  /** Where most is heard, in hertz, and how much of all: some 0.15 to 0.2. Where it moves the music moves; the same place bar after bar is a tone that stands. */
  most: { hertz: number; share: number } | null;
}

// --------------------------------------------------------------- part by part

export interface PartHeard {
  name: string;
  loudness: Loudness;
  balance: Balance;
  image: Image;
  /** `silence`: it had notes to play and nothing of them is heard. Then nothing is said of its notes one by one. What is found here is not found again in the whole. */
  faults: Fault[];
  /** Of all that is heard while it sounds, how much is this part, from 0 to 1. This is what a mix is. */
  share: number;
  /** How much of its loudness is left when the others play too, from 0 to 1. Of two equal parts each keeps some 0.4, of four 0.2. */
  left: number;
  /** The same on a small loudspeaker, a phone's, which has nothing below some 300 Hz. Beside 0 while `left` is high, it is not there on a phone. */
  leftOnPhone: number;
  /** Null when nobody said what it was to play. */
  notes: NotesHeard | null;
  /** In each bar, in the order they are heard: LUFS by itself, null where it rests, and how much is left of it. */
  course: { loudness: number | null; left: number | null }[];
}

/** A part that is hardly there for a listener, though it plays. */
export interface Covered extends Place {
  part: string;
  /** Who covers it, the one that takes most first. Nobody when it is too soft by itself. */
  by: string[];
  /** Of all that is heard there while it sounds, how much is this part, from 0 to 1. */
  share: number;
  /** How much is left there of its own loudness, from 0 to 1. */
  left: number;
  /** Hertz between which most of it is lost, and by how many decibels it lies under the others there. */
  low: number;
  high: number;
  under: number;
}

export type NoteFault =
  /** It is not there. */
  | "missing"
  /** It begins this many milliseconds after its time, or before it. */
  | "late" | "early"
  /** It is there, so many semitones too high. */
  | "wrong pitch"
  /** It is struck again so many milliseconds later, and nobody wrote that. */
  | "doubled"
  /** It still sounds, so many milliseconds after it should have died away. */
  | "hangs";

export interface NoteHeard {
  id?: number | string;
  at: number;
  pitch: number | null;
  bar: number | null;
  fault: NoteFault;
  /** Milliseconds or semitones, as above; for a missing one, decibels under the others of its part. */
  by: number;
}

/** What one part played, against what was written for it. */
export interface NotesHeard {
  /** Notes that were looked for, and those of them that could be told from the rest: nothing is said about the others. */
  written: number;
  told: number;
  /** Milliseconds from a note's written time until it is half there, in the middle of them: next to nothing for a drum, more for a slow bow. */
  speaks: number | null;
  /** Semitones that the whole part is too high, as when a sample is taken for another note than it is; 0 when it is right, or cannot be told. Nobody notices an octave too low: it has all the overtones that are looked for. */
  off: number;
  faults: NoteHeard[];
}

export interface Heard {
  seconds: number;
  /** Seconds that the piece has, where there was only time for its beginning: nothing is known of the rest. */
  of?: number;
  loudness: Loudness;
  balance: Balance;
  image: Image;
  faults: Fault[];
  /** Empty without bars. */
  course: BarHeard[];
  /** Empty when only the whole was given. */
  parts: PartHeard[];
  covered: Covered[];
}

// ---------------------------------------------------------------- one sound

/** A single sound: a sample, or one note of an instrument. */
export interface Tone {
  seconds: number;
  loudness: Loudness;
  balance: Balance;
  /** Seconds of nothing before it speaks. */
  waits: number;
  /** Seconds from there until it is within 3 dB of its loudest. */
  rises: number;
  /** Decibels it falls in a second once it is up; about 0 while it is held, null when it is over at once. */
  falls: number | null;
  /** Seconds from when it speaks until it is 30 dB under its loudest. */
  lasts: number;
  /** A MIDI number with a fraction; null when it has none, like a snare. */
  pitch: number | null;
  /** 0 is a tone, 1 is noise. */
  noise: number;
  faults: Fault[];
}
