/** @file What scripts/build-home.ts makes of the twelve sketches for the pages that let people hear them. */
import type { Lane } from "../lanes/lanes.js";
import type { Note } from "../strudel/engine.js";

/** The one that is shown with its code and what each line of it plays: few parts, and all of it in four cycles. */
export const LARGE = "hang";

export interface SoundPiece {
  id: string;
  title: string;
  say: string;
  /** Where the sound is, how long it lasts, and how loud it is from beginning to end, 0 to 100. */
  file: string;
  seconds: number;
  strokes: number[];
  /** Its own player. */
  href: string;
  /** Who made the sounds in it, a line for each. */
  made: string[];
  code?: string;
  /** Cycles in a second. */
  cps?: number;
  lanes?: (Pick<Lane, "name" | "to" | "silent" | "rows" | "range"> & { notes: Pick<Note, "from" | "to" | "pitch" | "sound" | "gain">[] })[];
}
