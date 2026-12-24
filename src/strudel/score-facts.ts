/** @file What a score is asked for with, and what is said about it. */
import type { Wishes } from "../score/arrange.js";
import type { Sound } from "../score/sounds.js";

export interface ScoreWishes extends Pick<Wishes, "style" | "swing"> {
  /** Semitones. */
  transpose?: number;
}

export interface Part {
  /** As it is written: "Violin I". */
  name: string;
  voices: number[];
}

export interface Plan {
  /** What comes before the first bar line is at the end of the round, before that bar line comes again. */
  sounds: Sound[];
  /** Seconds, at the score's own tempo, of its first bar line and of the end of the round. */
  begins: number;
  seconds: number;
  bars: number;
  /** How long all the bars are, at the score's own tempo. */
  round: number;
  parts: Part[];
  /** What the notation has wrong, in the words of play-sheet-music. */
  problems: string[];
}

export interface ScoreOptions extends ScoreWishes {
  /** Play it at this tempo, in bars a second, whatever the pattern's is. */
  cps?: number;
  /** The room that sheet music is played in. It is there unless this is false. */
  room?: boolean;
}
/** What `await score()` gives back. */
export interface ScoreFacts {
  bars: number;
  /** Its own tempo, as the notation has it: `setcps((await score(…)).cps)`. */
  cps: number;
  /** The sounds of its players, to be used alone: `quartet_cello`. */
  parts: string[];
  /** What the notation has wrong. */
  problems: string[];
}

/** What stands in the brackets of `score( )`, or an error that says what should. `taken`: there is a sound of that name. */
export function askedOf(name: unknown, abc: unknown, { style, swing, transpose, cps, room = true }: ScoreOptions = {}, taken: (id: string) => boolean): { id: string; abc: string; wishes: ScoreWishes; cps?: number; room: boolean } {
  const id = String(name).toLowerCase();
  if (!/^[a-z]\w*$/.test(id)) throw new Error(`score(): "${String(name)}" cannot be the name of a sound. Letters, digits and _ can.`);
  if (typeof abc !== "string") throw new Error(`score("${id}"): what follows the name is the tune, as text in ABC notation.`);
  if (taken(id)) throw new Error(`score(): "${id}" is a sound already. Give the score a name of its own.`);
  if (cps !== undefined && !(cps > 0)) throw new Error(`score("${id}"): cps is a tempo in bars a second, above 0.`);
  return { id, abc, wishes: { ...(style ? { style } : {}), ...(swing ? { swing } : {}), ...(transpose ? { transpose } : {}) }, ...(cps ? { cps } : {}), room };
}

export const factsOf = (id: string, { bars, round, parts, problems }: Plan): ScoreFacts => ({ bars, cps: bars / round, parts: parts.length > 1 ? namesOf(id, parts) : [], problems });

/** `quartet_violin_i`, for the part that is written "Violin I". */
export function namesOf(name: string, parts: readonly Part[]): string[] {
  const taken = new Set<string>();
  return parts.map((part, i) => {
    const word = part.name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || String(i + 1);
    let it = `${name}_${word}`;
    for (let n = 2; taken.has(it); n++) it = `${name}_${word}_${n}`;
    taken.add(it);
    return it;
  });
}
