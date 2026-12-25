/** @file Stage figures: necks (split from src/stage/figures.ts; see its header for conventions). */
import { add, decal, norm, part, sub, thinned, type Box3, type Part, type Vec3 } from "../solids";
import { FLOAT, cell, crVal, fold, mirrorX, type Figure, type FigureKind } from "./common";

// -----------------------------------------------------------------------------
// Strings: guitar, bass guitar, violin family
// -----------------------------------------------------------------------------

/** Where a string is stopped to sound `pitch` — or folded by octaves into reach. */
export interface Stop { string: number; fret: number }

/**
 * Choose a string and fret for each pitch, at most one note per string: the
 * hand position a teacher would show first (low frets, a narrow span, open
 * strings welcome). Brute force — a chord has at most as many notes as the
 * instrument has strings. A note no free string can reach is left out (the
 * most notes placed wins): low on a cello's neck G7 at G3 B3 D4 F4 needs the A
 * string twice, and must still show the other three, not go dark.
 *
 * `long`: how long the strings of an instrument without frets are, in centimetres. High up a hand
 * reaches over more semitones, so its stretch is measured; and it goes up there only for a note it
 * finds nowhere lower: D4 A4 D5 on a violin is 7 7 5, not two open strings and the G string's 19.
 * How far up the hand is counts too: D4 G4 is 7 5, and not the open D string and the G string's 12.
 * `hand`: how far it reaches, in centimetres then, otherwise in frets.
 * `bows`: a bow takes neighbours, those that are held among them. A3 A4 is the G string's 2 and the D string's 7, not the open A.
 * `taken`: strings that still ring with another note, which are only used if no other has this one.
 * `from`: at which fret a string begins, if not at the nut. A short string is a drone: it is stopped only if no other can take the note.
 */
export function assignStops(pitches: readonly number[], tuning: readonly number[], maxFret: number, { long = 0, hand = long ? 14 : 4, bows = false, taken = [], from = [] }: { long?: number; hand?: number; bows?: boolean; taken?: readonly number[]; from?: readonly number[] } = {}): Stop[] {
  const start = (s: number) => from[s] ?? 0, lowest = Math.min(...tuning), highest = Math.max(...tuning.map((open, s) => open + maxFret - start(s)));
  const wanted = [...new Set(pitches.map((p) => fold(p, lowest, highest)))].sort((a, b) => a - b).slice(0, tuning.length);
  let best: Stop[] = [];
  let bestCost = Infinity;
  const used = new Array<boolean>(tuning.length).fill(false);
  const chosen: Stop[] = [];
  const SKIPPED = 1000, TAKEN = 500;
  let skipped = 0, reach = maxFret, within = true;
  const walk = (i: number) => {
    if (i === wanted.length) {
      const fretted = chosen.filter((s) => s.fret > 0).map((s) => s.fret + start(s.string)), on = chosen.map((s) => s.string), under = [...new Set([...on, ...taken])];
      const [low, highest] = fretted.length ? [Math.min(...fretted), Math.max(...fretted)] : [0, 0], span = long ? long * (2 ** (-low / 12) - 2 ** (-highest / 12)) : highest - low;
      // Beside an open string nobody goes far up a neck with frets: x x 5 4 3 x for a G, not x x 12 0 0 x. A banjo's fifth is no such string.
      const apart = !on.length ? 0 : bows ? Number(Math.max(...under) - Math.min(...under) >= under.length) * 100 : chosen.some((s) => !s.fret && !start(s.string)) ? Math.max(0, highest - 4) * 4 : 0;
      const cost = skipped * SKIPPED + on.filter((s) => taken.includes(s)).length * TAKEN + chosen.reduce((sum, s) => sum + s.fret + (s.fret && start(s.string) * 4), 0) + (long ? 3 * highest + span + (span > hand ? 100 : 0) : 3 * span + (span > hand ? 40 : 0)) + apart;
      if (cost < bestCost) { bestCost = cost; within = span <= hand; best = chosen.map((s) => ({ ...s })); }
      return;
    }
    // Leave this note out (only worth it when nothing better places it).
    skipped++;
    if (skipped * SKIPPED < bestCost) walk(i + 1);
    skipped--;
    for (let s = 0; s < tuning.length; s++) {
      const fret = wanted[i] - tuning[s];
      if (used[s] || fret < 0 || fret > reach - start(s)) continue;
      used[s] = true;
      chosen.push({ string: s, fret });
      walk(i + 1);
      chosen.pop();
      used[s] = false;
    }
  };
  walk(0);
  if (!long) return best;
  // As far up as every note has a place within the hand. Where none is, as far as each has one.
  const most = best.length;
  let first: Stop[] | undefined;
  for (reach = 14; reach <= maxFret; reach++) {
    bestCost = Infinity;
    walk(0);
    if (best.length < most) continue;
    first ??= best;
    if (within) return best;
  }
  return first ?? best;
}

export interface NeckSpec {
  tuning: number[];
  frets: number;
  /** At which fret string i begins, if not at the nut: the fifth of a banjo at the fifth. Its stops are counted from there. */
  from?: readonly number[];
  /** Nut and bridge heights, and string spread (half-width) at each. */
  nutZ: number;
  bridgeZ: number;
  nutHalf: number;
  bridgeHalf: number;
  /** The front plane the strings lie on. */
  y: number;
  /** The radius of the arch they lie on, over a bridge that a bow can take one by one. Flat without. */
  camber?: number;
  fretted: boolean;
  /** Fretless: so far (cm) the hand reaches along a string. */
  hand?: number;
  /** Its chords are bowed. (A bass player plucks them, also across a string.) */
  bows?: boolean;
  /** Fretless: the finger a beginner uses for stop k ("0" = open string). */
  finger?: (k: number) => string;
  /**
   * Where string i is anchored past the bridge (tailpiece, bridge pins) and
   * past the nut (its peg). A string runs anchor → over the bridge → along
   * the neck → over the nut → peg, touching each; without these it floated
   * between bridge and nut with both ends loose.
   */
  tail: (i: number) => Vec3;
  head: (i: number) => Vec3;
  /**
   * Points string i touches between the nut and its peg (a string tree that
   * pulls it down onto the headstock). Optional; none by default.
   */
  via?: (i: number) => Vec3[];
  /** How much of `nutZ` and `bridgeZ` is the lift its place has too. */
  lifted?: number;
  /** An extra class on every string: its gauge and its ink, as `ink/mesh.ts` has them. */
  wire?: string;
}

/** Height of fret/position k between nut and bridge (equal temperament). */
export const stopZ = (n: NeckSpec, k: number) => n.nutZ - (n.nutZ - n.bridgeZ) * (1 - 2 ** (-k / 12));
export const stringX = (n: NeckSpec, i: number, z: number) => {
  const t = (n.nutZ - z) / (n.nutZ - n.bridgeZ);
  const half = n.nutHalf + (n.bridgeHalf - n.nutHalf) * t;
  return -half + (2 * half * i) / (n.tuning.length - 1);
};

/**
 * The playable surface of a neck: one string part each (it rings) and a cell
 * per string and stop (press it to play that note; it shows a dot when the
 * music stops the string there).
 */
export function neckParts(n: NeckSpec): Part[] {
  const parts: Part[] = [];
  const strings = n.tuning.length;
  for (let i = 0; i < strings; i++) {
    const from = n.from?.[i] ?? 0, stop = (k: number) => stopZ(n, k + from), nut = stop(0);
    const over = (z: number): Vec3 => { const x = stringX(n, i, z); return [x, frontAt(n, x), z]; };
    parts.push(
      part("metal", [], {
        key: `s${i}`,
        
        strokes: [{
          pts: [n.tail(i), over(n.bridgeZ), over(nut), ...(n.via?.(i) ?? []), n.head(i)],
          cls: `wire w${from ? 3 : i}${n.wire ? " " + n.wire : ""}`,
        }],
      }),
    );
    let last = nut;
    for (let k = 0; k <= n.frets - from; k++) {
      // The open string's cell sits just above the nut, like a chord chart's ○. A
      // fretted stop is the cell behind its fret; a fretless one (the violin
      // family) is the exact place the pitch sounds, its cell halfway to each
      // neighbour.
      const fretless = !n.fretted && k > 0;
      const top = k === 0 ? nut + 3.2 : fretless ? (stop(k - 1) + stop(k)) / 2 : stop(k - 1);
      const bottom = k === 0 ? nut + 0.4 : fretless ? (stop(k) + stop(k + 1)) / 2 : stop(k);
      const zc = k === 0 ? nut + 1.8 : fretless ? stop(k) : bottom + (top - bottom) * 0.42;
      last = bottom;
      const xc = stringX(n, i, zc);
      const spacing = (2 * Math.abs(stringX(n, 0, zc))) / (strings - 1);
      const w = spacing;
      const r = Math.min(1.6, spacing * 0.42, (top - bottom) * 0.38);
      parts.push(
        cell(`s${i}f${k}`, "cell", [
          decal([xc, frontAt(n, xc) + 0.1, zc], [1, 0, 0], [0, 0, -1],
            `<circle class="dot${k === 0 ? " open" : ""}" r="${r}"/>` +
            (n.finger ? `<text class="fing" y="${r * 0.42}" font-size="${r * 1.25}">${n.finger(k)}</text>` : ""),
            [-w / 2, -(top - zc), w / 2, zc - bottom]),
        ]),
      );
    }
    // From there to the bridge, where it is bowed or plucked, one presses the string itself. It gives the note that it sounds, or its own.
    const a = over(last), b = over(n.bridgeZ), along = norm(sub(b, a)), long = Math.hypot(...sub(b, a)), room = Math.abs(stringX(n, 0, (last + n.bridgeZ) / 2)) / (strings - 1);
    parts.push(cell(`s${i}`, "cell", [decal(add(a, [0, 0.1, 0]), [-along[2], 0, along[0]], along, "", [-room, 0, room, long])]));
  }
  return parts;
}

/** Across a neck at `z`: flat under its board at `y`, round behind, `deep` in the middle. */
export const throat = (z: number, from: number, to: number, y: number, deep: number): Vec3[] =>
  Array.from({ length: 10 }, (_, k): Vec3 => { const a = (Math.PI * k) / 9; return [(from + to) / 2 + ((to - from) / 2) * Math.cos(a), y - deep * Math.sin(a), z]; });

/** The same neck raised by FLOAT (the spec's heights are before the lift). */
export const liftNeck = (n: NeckSpec): NeckSpec => ({ ...n, nutZ: n.nutZ + FLOAT, bridgeZ: n.bridgeZ + FLOAT, lifted: FLOAT });

/** A neck's close-up: the nut down to the ninth stop — first position and a little past it — or to another. */
export const neckFocus = (n: NeckSpec, at: Vec3, to = 9): Box3 => ({
  min: [at[0] - n.bridgeHalf - 2, at[1], stopZ(n, to)],
  max: [at[0] + n.bridgeHalf + 2, at[1] + n.y + 2, n.nutZ + 4],
});

export function neckFigure(kind: FigureKind, parts: Part[], size: Vec3, n: NeckSpec, at: Vec3, extra: string[] = []): Figure {
  return {
    kind,
    parts,
    size,
    focus: neckFocus(n, at),
    neck: { nut: n.nutZ + at[2] - (n.lifted ?? 0), bridge: n.bridgeZ + at[2] - (n.lifted ?? 0) },
    light(pitches, { taken } = {}) {
      const keys: string[] = [];
      for (const s of assignStops(pitches, n.tuning, n.frets, { long: n.fretted ? 0 : n.nutZ - n.bridgeZ, hand: n.hand, bows: n.bows, taken, from: n.from })) keys.push(`s${s.string}`, `s${s.string}f${s.fret}`);
      return keys.length ? keys.concat(extra) : keys;
    },
    pitchOf(key) {
      const m = /^s(\d+)(?:f(\d+))?$/.exec(key);
      if (!m) return null;
      const open = n.tuning[Number(m[1])];
      return open === undefined ? null : open + Number(m[2] ?? 0);
    },
  };
}

/** How far out of the front plane a string at `x` is. */
export const frontAt = (n: NeckSpec, x: number) => n.y + 0.4 - (n.camber ? n.camber - Math.sqrt(n.camber * n.camber - x * x) : 0);

/** A body outline in the (x, z) plane from half-widths at heights, smoothed. */
export function bodyOutline(ctrl: readonly (readonly [number, number])[], z0: number): [number, number][] {
  const right: [number, number][] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const [za, wa] = ctrl[i], [zb, wb] = ctrl[i + 1];
    // Catmull-Rom through the control points: smooth across them. (Cosine easing between
    // pairs flattened the edge at every control point, and a cello's sides rippled.)
    const [zp, wp] = ctrl[Math.max(0, i - 1)], [zn, wn] = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let s = 0; s < 8; s++) right.push([Math.max(0, crVal(wp, wa, wb, wn, s / 8)), z0 + crVal(zp, za, zb, zn, s / 8)]);
  }
  right.push([ctrl[ctrl.length - 1][1], z0 + ctrl[ctrl.length - 1][0]]);
  return mirrorX(thinned(right)) as [number, number][];
}
