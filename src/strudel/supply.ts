/** @file Sends for what a piece is going to play while it plays: an instrument that comes in later is here by then. */
import type { Clock, Piece } from "./engine.js";

/** So far ahead, in seconds: a song with a form has other instruments in its next section, and a piano can be 40 MB. */
const AHEAD_SECONDS = 40;
/** A cycle at a time, the next one first. One that takes longer than this does not hold up those behind it. */
const PATIENCE_MS = 2000;
/** To ask a piece for its notes takes a moment each time, and the music has just begun. */
const BREATH_MS = 60, IDLE_MS = 1000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `heard` settles when there is somebody to hear it: a piece that may not sound yet has what `play` has loaded. */
export function supply(load: (piece: Piece, from: number, to: number) => Promise<unknown>, clock: Pick<Clock, "asked"> & { cps: number }, heard: () => Promise<void>) {
  let turn = 0;
  return {
    /** From this cycle on it is this piece that needs its sounds. */
    async follow(piece: Piece, from: number): Promise<void> {
      const mine = ++turn;
      await heard();
      for (let next = Math.floor(from); mine === turn; ) {
        const now = clock.asked() ?? from;
        next = Math.max(next, Math.floor(now));
        if (next >= Math.max(now, from) + AHEAD_SECONDS * clock.cps) {
          await wait(IDLE_MS);
          continue;
        }
        await Promise.race([load(piece, next, ++next).catch(() => {}), wait(PATIENCE_MS)]);
        await wait(BREATH_MS);
      }
    },
    stop(): void { turn++; },
  };
}
