/** @file `.duck()`: an orbit steps back when another one plays, and comes up again. */

/** The least there is: an exponential never gets to nothing. */
const LEAST = 0.01, QUICKEST_SECONDS = 0.002;

interface Dip { at: number; from: number; low: number; bottom: number; up: number }

/** Where the level is at a moment, on the way down or up. */
function levelAt(dip: Dip | null, t: number): number {
  if (!dip || t >= dip.up) return 1;
  const between = (a: number, b: number, from: number, to: number) => a * (b / a) ** ((t - from) / (to - from));
  return t < dip.bottom ? between(dip.from, dip.low, dip.at, dip.bottom) : between(dip.low, 1, dip.bottom, dip.up);
}

/** For the gain of one orbit. Ducks are told ahead of their time, in order. */
export function ducker(gain: Pick<AudioParam, "cancelScheduledValues" | "setValueAtTime" | "exponentialRampToValueAtTime">) {
  let dip: Dip | null = null;
  return (at: number, onset = 0, attack = 0.1, depth = 1): void => {
    const from = levelAt(dip, at), moving = dip !== null && at < dip.up && at > dip.at;
    const low = Math.min(from, Math.max(LEAST, 1 - Math.sqrt(depth)));
    gain.cancelScheduledValues(at);
    // Half of an exponential is the same curve, so what was going on goes on as far as here.
    if (moving) gain.exponentialRampToValueAtTime(from, at);
    else gain.setValueAtTime(from, at);
    // A second that is taken at once has no curve.
    const bottom = at + Math.max(onset, 1e-4);
    dip = { at, from, low, bottom, up: bottom + Math.max(attack, QUICKEST_SECONDS) };
    gain.exponentialRampToValueAtTime(low, dip.bottom);
    gain.exponentialRampToValueAtTime(1, dip.up);
  };
}
