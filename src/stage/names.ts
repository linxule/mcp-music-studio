/** @file Where the names under the picture stand, at rest and while the camera moves. */

/** A name whose instrument is `at` pixels from the picture's middle. `half`: half as wide as it is, with its room. `stood`: where it was a moment ago, if it was there. */
export interface NameAt { at: number; half: number; stood: number | null }

/** A name stands no further than this from the middle of its instrument, or from the edge that keeps it from there. */
const ASIDE = 28;
/** Whoever comes back needs this much more room, or two that brush each other would take turns. */
const SPARE = 8;

/**
 * In this order, side by side and inside the picture, each as near its own place as the others let
 * it (least squares: neighbours who would touch share the way). Null: there is no room for so many.
 */
export function sideBySide(names: readonly Pick<NameAt, "at" | "half">[], edge: number): number[] | null {
  // Pushed together to the left each has its place in the row; how far it is from there may only grow.
  const inRow: number[] = [], groups: { sum: number; n: number }[] = [];
  let row = 0;
  for (const { at, half } of names) {
    inRow.push(row + half); row += 2 * half;
    let last = { sum: at - inRow.at(-1)!, n: 1 };
    for (let before; (before = groups.at(-1)) && before.sum / before.n > last.sum / last.n; ) { groups.pop(); last = { sum: before.sum + last.sum, n: before.n + last.n }; }
    groups.push(last);
  }
  if (row > 2 * edge) return null;
  const moved = groups.flatMap(({ sum, n }) => Array<number>(n).fill(Math.min(edge - row, Math.max(-edge, sum / n))));
  return inRow.map((x, i) => x + moved[i]!);
}

/** A name's own place: under its instrument, or as near to that as the edge lets it. */
const own = <T extends Pick<NameAt, "at" | "half">>(name: T, edge: number): T => ({ ...name, at: Math.min(edge - name.half, Math.max(name.half - edge, name.at)) });

/** All of them side by side, if nobody has to go too far aside for it. */
export function near(names: readonly Pick<NameAt, "at" | "half">[], edge: number, aside = ASIDE): number[] | null {
  const places = names.map((name) => own(name, edge)), x = sideBySide(places, edge);
  return x?.every((x, i) => Math.abs(x - places[i]!.at) <= aside) ? x : null;
}

/**
 * While the camera moves: where each name stands, or null where it cannot, because its instrument is
 * out of the picture or there is no room. Whoever stood there stays, in the same order, as long as it can.
 */
export function standing(names: readonly NameAt[], edge: number): (number | null)[] {
  const seen = names.map((name, i) => ({ ...name, i })).filter(({ at, half }) => Math.abs(at) <= edge - half * 0.4).map((name) => own(name, edge));
  const on = seen.filter((n) => n.stood !== null).sort((a, b) => a.stood! - b.stood! || a.i - b.i);
  let x: number[] | null;
  while (!(x = near(on, edge))) {
    const free = sideBySide(on, edge), far = on.map((n, k) => Math.abs((free ? free[k]! : 0) - n.at));
    on.splice(far.indexOf(Math.max(...far)), 1);
  }
  for (const name of seen.filter((n) => n.stood === null).sort((a, b) => Math.abs(a.at) - Math.abs(b.at) || a.i - b.i)) {
    const k = x.filter((x) => x < name.at).length, roomy = [...on.slice(0, k), { ...name, half: name.half + SPARE / 2 }, ...on.slice(k)];
    if (!near(roomy, edge, ASIDE - SPARE / 2)) continue;
    const all = [...on.slice(0, k), name, ...on.slice(k)], placed = near(all, edge);
    if (placed) { on.splice(k, 0, name); x = placed; }
  }
  const out: (number | null)[] = names.map(() => null);
  on.forEach(({ i }, k) => { out[i] = x[k]!; });
  return out;
}
