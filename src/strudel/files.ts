/**
 * @file What one can keep of a pattern: as sound, as MIDI, and as sheet music.
 *
 * A track, a staff and a lane have the same name and the same notes, for all of them come from the
 * one reading of the pattern (src/lanes). What the code silences is in none of them.
 */
import type { Reading } from "../lanes/index.js";
import { stripNonCode } from "../shared/viz-detect.js";
import { keptLow } from "../sound/ceiling.js";
import { channelsOf, giveBack } from "../sound/give-back.js";
import { midiFile, noRoom, TICKS, type MidiNote } from "../sound/midi.js";
import { cutOut } from "../sound/offline.js";
import { audioBufferToWavBytesAsync } from "../wav-encoder.js";
import { notesOf, tempoReader } from "./ahead.js";
import { beatsPerMinute, countOf, quartersOf } from "./count.js";
import type { Engine, Piece, RenderOptions, Tempo } from "./engine.js";
import { DEFAULT_CPS } from "./piece.js";
import { timing } from "./render.js";
import { toAbc, type Sheet } from "./to-abc.js";
import { leftOut, played } from "./tracks.js";

export type { Sheet };

/** Which cycles to keep: up to `to`, where the last bar ends. */
export interface Stretch {
  from: number;
  to: number;
  /** The tempo that plays, for a piece that names none. */
  cps?: number;
  title?: string;
  /** It begins again after it. */
  loops?: boolean;
}
export interface Kept {
  file: Uint8Array<ArrayBuffer>;
  /** What the pattern has and the file does not, each in a few words. */
  left: string[];
}

async function read(reading: Reading, { from, to, cps }: Stretch) {
  const tempo = await tempoReader()(reading.piece, from, to, cps), { parts } = reading.parts(from, to, {}, await notesOf(reading.piece, from, to, [{ at: from, cps: reading.piece.cps ?? DEFAULT_CPS }]));
  return { parts, tempo, count: countOf(reading.piece.code, parts.flatMap((part) => (part.silent ? [] : part.notes))) };
}

export async function toSheet(reading: Reading, stretch: Stretch): Promise<Sheet> {
  const { from, to, title, loops = false } = stretch, { parts, count, tempo } = await read(reading, stretch);
  return toAbc({ tracks: parts, from, to, tempo, count, repeats: loops, ...(title ? { title } : {}) });
}

/** General MIDI's plucked strings: it has no plucked violin. */
const PIZZICATO = 45;

/** A track to a part. What is late on purpose stays late; what bends or slides on its way does not. */
export async function toMidiFile(reading: Reading, stretch: Stretch): Promise<Kept> {
  const { from, to, title = "" } = stretch, { parts, count, tempo: tempi } = await read(reading, stretch), cycle = quartersOf(count) * TICKS;
  const tick = (at: number) => Math.round((at - from) * cycle);
  const silent = new Set<string>(), effects = new Set<string>();
  const tracks = parts.flatMap((track) => {
    const part = played([track], from, to);
    for (const it of part.silent) silent.add(it);
    for (const it of part.effects) effects.add(it);
    const all = part.voices.flatMap(({ program, plucked, notes }) => notes.map((n): MidiNote => ({
      tick: tick(n.from), end: tick(Math.min(n.until, to)), program: plucked ? PIZZICATO : program, pitch: n.pitch,
      velocity: Math.min(127, Math.max(1, Math.round(96 * 10 ** (n.decibels / 20)))),
    })));
    return all.length ? [{ name: track.name, notes: all }] : [];
  });
  const tempo = tempi.map((t: Tempo) => ({ tick: tick(t.at), secondsPerQuarter: 60 / beatsPerMinute(count, t) }));
  const made = midiFile({ title, tempo, metre: [count.top, count.bottom], tracks, end: tick(to) });
  return { file: made.file, left: [...leftOut({ silent: [...silent], effects: [...effects] }), ...noRoom(made)] };
}

// ------------------------------------------------------------------- sound

/** What a pattern may listen to while it plays. Rendered, nobody would be there. */
const LIVE: readonly (readonly [is: RegExp, what: string])[] = [
  [/(?<![\w$.])onTap\s*\(/, "taps"], [/(?<![\w$.])mic\s*\(/, "the microphone"], [/(?<![\w$.])tilt\s*\(/, "how the phone is held"],
  [/(?<![\w$.])(?:midin|midikeys)\s*\(/, "a MIDI keyboard"], [/(?<![\w$.])mouse[xXyY]\b/, "the mouse"], [/\b(?:whenKey|keyDown)\s*\(/, "the keyboard"],
];
/** What this code listens to. If there is anything, only a recording has it. A fader is not among them: it is rendered where it stands. */
export const listensTo = (code: string): string[] => LIVE.flatMap(([is, what]) => (is.test(stripNonCode(code)) ? [what] : []));

/** The longest that anything is waited for to ring out, and what is no longer heard. */
const TAIL_SECONDS = 12;
const SILENCE = 10 ** (-66 / 20);
/** If it still rings then, it is let go in this time. */
const FADE_SECONDS = 1;
/** Notes that begin a little before their time belong to the round that they are in time for. */
const EARLY_SECONDS = 0.1;

export interface Wanted extends Pick<RenderOptions, "cps" | "onProgress" | "signal" | "tempoOf"> {
  from: number;
  to: number;
  /** Cut so that it can go round by itself: what rings on at its end is there at its beginning. Only for a stretch that is a loop. */
  round?: boolean;
}
export interface SoundFile {
  file: Uint8Array;
  seconds: number;
  /** How loud it gets, of 1. */
  peak: number;
  /** What the pattern has and the file does not, each in a few words. */
  left: string[];
}

/** The same sound as is heard, limiter and all, much faster than it plays, while whatever plays goes on. */
export async function toWav(engine: Pick<Engine, "render">, piece: Piece, { from, to, cps, round = false, onProgress, signal, tempoOf = tempoReader() }: Wanted): Promise<SoundFile> {
  const silent = new Set<string>(), elsewhere = new Set<string>();
  const onLeftOut: RenderOptions["onLeftOut"] = ({ sound, part }, why) => void (why === "no sound" ? silent.add(sound) : elsewhere.add(part && !part.startsWith("$") ? part : ""));
  const left = () => { const parts = [...elsewhere].filter(Boolean).join(", "); return [...silent, ...(elsewhere.size ? [`what the code plays by itself${parts && ` (${parts})`}`] : [])]; };
  const more = { onLeftOut, tempoOf, ...(cps === undefined ? {} : { cps }), ...(onProgress ? { onProgress } : {}), ...(signal ? { signal } : {}) };
  if (round) {
    // The second time round, with the end of the first in it and the beginning of the third.
    const time = timing(await tempoOf(piece, from, 2 * to - from, cps, signal)), first = time.seconds(to), last = time.seconds(2 * to - from);
    const early = EARLY_SECONDS * time.cpsAt(2 * to - from);
    const all = await engine.render(piece, { from, to: 2 * to - from + early, tailSeconds: 0, ...more });
    return { ...(await written(part(all, first, last), signal)), left: left() };
  }
  const all = await engine.render(piece, { from, to, tailSeconds: TAIL_SECONDS, ...more });
  return { ...(await written(part(all, 0, ringsUntil(all, timing(await tempoOf(piece, from, to, cps)).seconds(to))), signal)), left: left() };
}

/** When nothing is heard any more, but not before the music is over. In place, what does not stop is faded out. */
function ringsUntil(buffer: AudioBuffer, music: number): number {
  const channels = channelsOf(buffer), rate = buffer.sampleRate, over = Math.min(buffer.length, Math.round(music * rate));
  let last = buffer.length - 1;
  while (last >= over && channels.every((data) => Math.abs(data[last]!) < SILENCE)) last--;
  if (last === buffer.length - 1) {
    const fade = Math.min(Math.round(FADE_SECONDS * rate), buffer.length - over);
    for (const data of channels) for (let i = 0; i < fade; i++) data[buffer.length - 1 - i]! *= i / fade;
  }
  return Math.max(over, last + 1) / rate;
}

const part = (buffer: AudioBuffer, from: number, to: number): AudioBuffer => cutOut(buffer, Math.round(from * buffer.sampleRate), Math.max(1, Math.round((to - from) * buffer.sampleRate)));

/** A limiter lets the first moment of a blow through. Rather than cut it off, all of it is a little softer. */
async function written(whole: AudioBuffer, signal?: AbortSignal): Promise<Omit<SoundFile, "left">> {
  const { buffer, peak } = await keptLow(whole), seconds = buffer.duration;
  const file = await audioBufferToWavBytesAsync(buffer);
  giveBack(channelsOf(buffer));
  signal?.throwIfAborted();
  return { file, seconds, peak };
}
