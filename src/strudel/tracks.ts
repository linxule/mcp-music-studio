/**
 * @file The parts of a pattern as players would have them: who plays, which notes, how loud.
 * Both the MIDI file and the sheet music are written from this.
 */
import { wordFor } from "../lanes/words.js";
import { GM_PROGRAM_SOUNDS } from "../shared/gm-sounds.js";
import { DRUMS, KIT } from "../sound/gm.js";
import { chordOf } from "./chord-names.js";
import type { Note } from "./engine.js";
import { instrumentNamed } from "./instrument-names.js";

/** A part, by the name it has beside the code (src/lanes). */
export interface Track {
  name: string;
  /** The code silences it: then it is in no file either. */
  silent: boolean;
  notes: readonly TrackNote[];
}
type TrackNote = Pick<Note, "from" | "to" | "pitch" | "sound" | "controls" | "context">;

export interface PlayedNote {
  /** In cycles. `to` is as it is written: a note that is clipped is a short one of its full length. */
  from: number;
  to: number;
  /** Until when it sounds. */
  until: number;
  /** For a drum, its General MIDI key. */
  pitch: number;
  /** From an ordinary note. */
  decibels: number;
  short: boolean;
  /** The name that the author gave it. */
  written?: unknown;
  /** The scale it was taken from. */
  scale?: string;
  /** The chord it belongs to, by name. */
  chord?: string;
}
export interface PlayedVoice {
  name: string;
  /** General MIDI's; 128 for the kit. */
  program: number;
  plucked: boolean;
  notes: PlayedNote[];
}
export interface Played {
  voices: PlayedVoice[];
  /** Sounds that neither have a pitch nor are drums. */
  silent: string[];
  /** What the code does to the sound, in a word each. */
  effects: string[];
}

const EFFECTS: readonly (readonly [is: RegExp, word: string])[] = [
  [/^(cutoff|hcutoff|bandf|vowel|djf)$/, "filters"], [/^(room|ir)$/, "room"], [/^delay$/, "echo"], [/^(distort|shape|crush|coarse)$/, "distortion"],
  [/^pan$/, "left and right"], [/^(phaserrate|tremolo|tremolosync|leslie)$/, "phaser and tremolo"], [/^vib$/, "vibrato"], [/^(penv|pattack|pdecay)$/, "slides"],
  [/^(fmi|fmh)\d*$/, "FM"], [/^(attack|decay|sustain|release)$/, "envelopes"], [/^duckorbit$/, "ducking"], [/^(speed|begin|end|chop|loop)$/, "cut and stretched samples"],
];

/** Strudel's gain when the code names none. */
const ORDINARY = 0.8;
const number = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);

const loudness = ({ gain, velocity, postgain }: Note["controls"]) => (number(gain) ?? ORDINARY) * (number(velocity) ?? 1) * (number(postgain) ?? 1);
/** What Strudel plays when the code names a sound and no note. */
const unsaid = (sound: string) => (instrumentNamed(sound) ? 60 : sound.startsWith("gm_") ? 48 : 36);

export function played(tracks: readonly Track[], from: number, to: number): Played {
  const silent = new Set<string>(), effects = new Set<string>();
  const voices = tracks.flatMap(({ name, silent: off, notes }) => {
    if (off) return [];
    const own = new Map<string, PlayedVoice>();
    for (const note of notes) {
      const { sound, controls, context } = note, loud = loudness(controls), chord = chordOf([note]);
      if (note.from < from - 1e-9 || note.from >= to - 1e-9 || !(loud > 0)) continue;
      const ours = instrumentNamed(sound), word = ours ? null : wordFor(sound, note.pitch !== null);
      const program = ours?.program ?? word!.program;
      for (const [is, effect] of EFFECTS) if (Object.entries(controls).some(([key, value]) => value && is.test(key))) effects.add(effect);
      const key = program === DRUMS ? word!.key ?? null : note.pitch ?? unsaid(sound);
      if (program === null || key === null) { silent.add(word!.word); continue; }
      if (program === DRUMS && (key < KIT[0] || key > KIT[1])) { silent.add(word!.word); continue; }
      const plucked = !!ours?.plucked, id = `${program} ${plucked}`;
      let voice = own.get(id);
      if (!voice) own.set(id, (voice = { name, program, plucked, notes: [] }));
      const clip = number(controls.clip) ?? 1, length = note.to - note.from;
      voice.notes.push({
        from: note.from, to: note.from + (clip > 0 ? length / clip : length), until: note.to,
        pitch: key, decibels: 20 * Math.log10(loud / ORDINARY), short: clip > 0 && clip <= 0.5,
        ...(typeof controls.note === "string" ? { written: controls.note } : {}), ...(typeof context.scale === "string" ? { scale: context.scale } : {}),
        ...(chord ? { chord } : {}),
      });
    }
    for (const voice of own.values()) voice.program = suited(voice);
    // One part with two players in it: each says which it is. If the part has no name but one of theirs, that is enough.
    const all = [...own.values()], unnamed = all.some((v) => wordOf(v) === name);
    return all.map((v) => (all.length > 1 ? { ...v, name: unnamed ? wordOf(v) : `${name} (${wordOf(v)})` } : v));
  });
  return { voices, silent: [...silent], effects: [...effects] };
}

/** General MIDI's synthesizers are a lead, a pad or a bass. A sawtooth can be any of them: by how it is played. */
function suited({ program, notes }: PlayedVoice): number {
  if (program < 80 || program > 82) return program;
  const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1]!;
  if (middle(notes.map((n) => n.pitch)) < 48) return SYNTH_BASS;
  return middle(notes.map((n) => n.to - n.from)) >= 0.5 && notes.some((n, i) => notes[i + 1]?.from === n.from) ? WARM_PAD : program;
}
const [SYNTH_BASS, WARM_PAD] = [38, 89];

const wordOf = ({ program, plucked }: PlayedVoice) => (program === DRUMS ? "drums" : plucked ? "pizzicato" : wordFor(GM_PROGRAM_SOUNDS[program]!, true).word);

export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** What there is no place for, neither in a score nor in a MIDI file. */
export const leftOut = ({ silent, effects }: Pick<Played, "silent" | "effects">): string[] => [
  ...(silent.length ? [`sounds that are neither notes nor drums (${silent.join(", ")})`] : []),
  ...(effects.length ? [`what is done to the sound (${effects.join(", ")})`] : []),
];
