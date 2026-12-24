/**
 * @file What a pattern plays, in a few lines: for the answer to play-live-pattern, the player's
 * report and update-session. The same notes and the same names as the lanes on the page.
 */
import { Reading as Lanes } from "../lanes/lanes.js";
import type { Trace } from "../lanes/parts.js";
import type { Piece } from "../strudel/engine.js";
import { beatsSaid } from "../strudel/count.js";
import { drawnBy } from "../strudel/run.js";
import { hear } from "./hear.js";
import { lostSteps } from "./steps.js";
import { describe, type Reading } from "./words.js";

export interface ReadOptions {
  /** What the lanes' listener heard while this code ran. */
  trace: Trace;
  /** Cycles a second: `fixed` whatever the pattern says, `going` if it says nothing. */
  tempo?: { fixed?: number; going?: number };
  /** Stop reading after this many milliseconds, and say so. */
  ms: number;
}

export type { Reading };

export function readPattern(piece: Piece, { trace, tempo, ms }: ReadOptions): Reading {
  const heard = hear(new Lanes(piece, trace), { cps: tempo?.fixed ?? piece.tempo(0, 1, tempo?.going)[0]!.cps, ms, beats: tempo?.fixed === undefined ? beatsSaid(piece.code) : null });
  return describe(heard, lostSteps(piece.code, drawnBy(piece).miniLocations, heard.parts.flatMap((p) => p.notes), heard.bars));
}
