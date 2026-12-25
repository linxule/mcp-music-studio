/**
 * @file Stage figures: blown bottles, each with as much water in it as its note wants, the low ones at the left as on a keyboard.
 *
 * From G3 up they are longneck beer bottles, 23.1 cm high and 6.1 wide, below that wine bottles, 30 and 7.5 (dimensions.com). None
 * goes lower than when it is empty: the first was measured at 191 and 192 Hz (J. D. Cook; D. Russell, Penn State), the second at 114
 * (Cook). How high the water stands is worked out from the drawn bottle, 3 mm thick (Webster's horn equation, in the test too); from C6
 * up it is in the neck. Not settled: how they stand, for which there is no custom. The sharps are on a step behind, as in Peterson's bottle organ.
 */
import { part, type Part } from "../solids";
import type { Instrument } from "../instruments";
import { atTheKeys } from "../hold";
import { fold, isBlack, keyRange, lerpTable, pBox, rev, ring3d, type Figure, type P2 } from "./common";

/** Its outside, radius and height, from the foot up; and for some notes, how high the water stands. */
interface Bottle { shape: readonly P2[]; water: readonly P2[] }
export const BEER: Bottle = {
  shape: [[2.7, 0], [3.05, 0.5], [3.05, 12.2], [2.85, 13.6], [2.3, 15.2], [1.75, 16.8], [1.5, 18.4], [1.3, 21.9], [1.42, 22], [1.42, 22.8], [1.3, 23.1], [0, 23.1]],
  water: [[55, 1.2], [57, 4], [60, 7.2], [64, 10.2], [68, 12.2], [72, 13.6], [84, 16.8], [96, 19.9]],
};
export const WINE: Bottle = {
  shape: [[3.3, 0], [3.75, 0.6], [3.75, 19], [3.4, 20.6], [2.4, 22], [1.6, 22.9], [1.35, 24], [1.3, 28.9], [1.45, 29], [1.45, 29.6], [1.3, 30], [0, 30]],
  water: [[46, 2.3], [48, 6.1], [51, 10.5], [54, 13.7]],
};
/** The lowest that a wine bottle gives, and the highest that anybody would fill one for. */
const LOWEST = 46, HIGHEST = 96, TABLE = 76, STEP = 11;

/** As many as the part needs, an octave at least and three at most. */
export function bottles(low = 60, high = 72): Figure {
  const [from, to] = high - low > 36 ? keyRange(low, high, 3) : [low, high], lo = Math.max(LOWEST, Math.min(from, HIGHEST - 12)), hi = Math.min(HIGHEST, Math.max(to, lo + 12)), parts: Part[] = [];
  let x = 3;
  for (let p = lo; p <= hi; p++) {
    const { shape, water } = p < 55 ? WINE : BEER, r = shape[1]![0], black = isBlack(p), foot = TABLE + (black ? STEP : 0), full = lerpTable(p, water), key = `b${p}`;
    // A sharp stands behind the gap between its neighbours.
    const at: P2 = black ? [x, 6.5] : [(x += r + 0.4), 18.5];
    if (!black) x += r + 0.4;
    const up = (q: readonly P2[]) => rev("z", at, q.map(([r, z]): P2 => [r, foot + z])), wall: P2 = [lerpTable(full, shape.map(([r, z]) => [z, r])), full];
    parts.push(
      part("glass", up([[0, full], wall, ...shape.filter(([, z]) => z > full)]), { key }),
      // Water has the tone of wood: all that is neither paper nor dark.
      part("maple", up([[0, 0], ...shape.filter(([, z]) => z < full), wall, [0, full]]), { key }),
      part("hollow", [{ n: [0, 0, 1], pts: ring3d([...at, foot + shape.at(-1)![1] + 0.02], [1, 0, 0], [0, 1, 0], 0.95, 20) }], { key: `${key}o` }),
    );
  }
  const wide = x + 3, deep = 26, wood = (...at: [number, number, number, number, number, number]) => parts.push(pBox("maple", ...at));
  wood(0, 0, TABLE - 3.5, wide, deep, TABLE); wood(0, 1, TABLE, wide, 12, TABLE + STEP);
  // A trestle at each end, and a board between them.
  for (const x of [4, wide - 7.4]) { wood(x, 1, 0, x + 3.4, 4.4, TABLE - 3.5); wood(x, deep - 4.4, 0, x + 3.4, deep - 1, TABLE - 3.5); wood(x + 0.7, 4.4, 16, x + 2.7, deep - 4.4, 21); }
  wood(6.7, deep / 2 - 1, 16, wide - 6.7, deep / 2 + 1, 21);
  return {
    kind: "bottles", parts, size: [wide, deep, TABLE + STEP + 23.1], focus: { min: [0, 0, TABLE], max: [wide, deep, TABLE + STEP + 23.1] },
    light: (pitches) => pitches.map((p) => `b${fold(p, lo, hi)}`),
    pitchOf: (key) => { const p = /^b(\d+)o?$/.exec(key)?.[1]; return p ? Number(p) : null; },
  };
}

export const blownBottles: Instrument = { kind: "bottles", programs: { 76: [60, 77] }, build: bottles, from: (p) => [p.low, p.high], hold: atTheKeys(-0.95), large: 30, stands: -2.1, alone: -18, turns: (u) => (u <= 0 ? -44 : 40) };
