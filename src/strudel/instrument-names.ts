/**
 * @file What the recorded instruments are called in a pattern: `.s("violin")`.
 *
 * A name that Strudel already has keeps the sound it has there; ours is behind the bank then,
 * where all of them are: `.s("piano").bank("studio")`. Names only, for whoever wants to know
 * what a sound is without playing it.
 */
import { GM_PROGRAM_SOUNDS } from "../shared/gm-sounds.js";

export interface InstrumentName {
  name: string;
  program: number;
  /** With the finger, on a bowed instrument. */
  plucked?: true;
  /** Strudel has a sound of this name. */
  taken?: true;
  /** Where the player sits, from -1 on the left to 1, for as long as the code says nothing of `.pan()`. */
  seat?: number;
}

export const STUDIO_BANK = "studio";

/**
 * Roughly an orchestra as one sees it from the hall, with those who often share a tune across from each other. Whoever
 * has no seat holds the middle: a bass, a piano, a guitar, a drum. The seats are fixed: nobody moves over because a
 * line is added while they play.
 */
export const INSTRUMENTS: readonly InstrumentName[] = [
  { name: "violin", program: 40, seat: -.42 }, { name: "viola", program: 41, seat: .15 }, { name: "cello", program: 42, seat: .42 }, { name: "contrabass", program: 43, seat: .5 },
  { name: "violin_pizz", program: 40, plucked: true, seat: -.42 }, { name: "viola_pizz", program: 41, plucked: true, seat: .15 }, { name: "cello_pizz", program: 42, plucked: true, seat: .42 },
  { name: "contrabass_pizz", program: 32 }, { name: "upright_bass", program: 32 },
  { name: "strings", program: 48 }, { name: "pizzicato", program: 45 },
  { name: "flute", program: 73, seat: .22 }, { name: "oboe", program: 68, seat: -.15 }, { name: "clarinet", program: 71, seat: -.25 }, { name: "bassoon", program: 70, seat: .3 },
  { name: "soprano_sax", program: 64, seat: -.25 }, { name: "alto_sax", program: 65, seat: .25 },
  { name: "trumpet", program: 56, seat: .25 }, { name: "horn", program: 60, seat: -.35 }, { name: "trombone", program: 57, seat: .4 }, { name: "tuba", program: 58, seat: .45 },
  { name: "piano", program: 0, taken: true }, { name: "guitar", program: 24 }, { name: "harp", program: 46, taken: true, seat: -.35 },
  { name: "marimba", program: 12, taken: true }, { name: "xylophone", program: 13 }, { name: "glockenspiel", program: 9, taken: true }, { name: "timpani", program: 47, taken: true },
];
export const RECORDED_INSTRUMENTS = INSTRUMENTS;

/** Every name that one of them answers to, in small letters, as Strudel looks sounds up. */
const BY_NAME = new Map(INSTRUMENTS.flatMap((it) => [[`${STUDIO_BANK}_${it.name}`, it] as const, ...(it.taken ? [] : [[it.name, it] as const])]));
export const INSTRUMENT_SOUNDS: readonly string[] = [...BY_NAME.keys()];

/** Where a sound is, from -1 on the left to 1: where the code puts it, or else where its player sits. */
export const seatOf = (sound: string, { pan }: Readonly<Record<string, unknown>>): number =>
  (typeof pan === "number" ? Math.max(-1, Math.min(1, 2 * pan - 1)) : instrumentNamed(sound)?.seat ?? 0);

export const instrumentNamed = (sound: string): InstrumentName | null => BY_NAME.get(sound.toLowerCase()) ?? null;

/** What the recorded instrument of a General MIDI program is called: `violin`, `studio_piano`. */
export function recordedName(program: number, plucked = false): string | null {
  const it = INSTRUMENTS.find((it) => it.program === program && Boolean(it.plucked) === plucked) ?? INSTRUMENTS.find((it) => it.program === program);
  return it ? (it.taken ? `${STUDIO_BANK}_${it.name}` : it.name) : null;
}

/** How code asks for the recorded instrument of a General MIDI program, if there is one: `.s("violin")`, `.s("piano").bank("studio")`. */
export function asRecorded(program: number): string | null {
  const it = INSTRUMENTS.find((it) => it.program === program && !it.plucked);
  return it ? `.s("${it.name}")${it.taken ? `.bank("${STUDIO_BANK}")` : ""}` : null;
}

/** Strudel's General MIDI sound for the same instrument, for the notes nobody recorded. */
export const twinOf = ({ program, plucked }: InstrumentName): string => (plucked ? "gm_pizzicato_strings" : GM_PROGRAM_SOUNDS[program]!);
