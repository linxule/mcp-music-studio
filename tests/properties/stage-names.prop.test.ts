// The names under the picture. Found in "Borrowed Strings" at 420 px: while the camera went up to the drums, two stood on each other at the edge.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sideBySide, standing, type NameAt } from "../../src/stage/names";

const pixels = (most: number) => fc.double({ min: -most, max: most, noNaN: true });
const names = fc.array(fc.record({ at: pixels(700), half: fc.integer({ min: 12, max: 70 }), stood: fc.option(pixels(400), { nil: null }) }), { maxLength: 20 });
const edges = fc.integer({ min: 150, max: 420 });
/** The last digits of a sum. */
const HAIR = 1e-6;
const again = (all: readonly NameAt[], edge: number) => { const x = standing(all, edge); return all.map((n, i) => ({ ...n, stood: x[i]! })); };

describe("the names while the camera moves", () => {
  it("two at the edge share what room there is, or one of them goes", () => {
    const x = standing([{ at: 0, half: 24, stood: 0 }, { at: 196, half: 32, stood: 150 }, { at: 192, half: 28, stood: 90 }], 206);
    expect(x[0]).toBe(0);
    expect(x.filter((x) => x !== null)).toHaveLength(2);
  });
  it("one that passes in front of another takes nobody's name", () => {
    expect(standing([{ at: 100, half: 22, stood: 60 }, { at: 104, half: 26, stood: 140 }], 206)).toEqual([78, 126]);
  });
  it("no two touch, none is cut by the edge, and each is by its instrument", () => {
    fc.assert(fc.property(names, edges, (all, edge) => {
      const on = again(all, edge).filter((n) => n.stood !== null) as (NameAt & { stood: number })[];
      on.forEach((a, i) => {
        expect(Math.abs(a.stood) + a.half).toBeLessThanOrEqual(edge + HAIR);
        expect(Math.abs(a.stood - Math.min(edge - a.half, Math.max(a.half - edge, a.at)))).toBeLessThanOrEqual(28);
        for (const b of on.slice(i + 1)) expect(Math.abs(a.stood - b.stood)).toBeGreaterThanOrEqual(a.half + b.half - HAIR);
      });
    }));
  });
  it("whoever stands there stays while nothing moves, and at last everything is still", () => {
    fc.assert(fc.property(names, edges, (all, edge) => {
      let now = again(all, edge);
      for (let k = 0; k <= all.length; k++) {
        const next = again(now, edge);
        now.forEach((n, i) => { if (n.stood !== null) expect(next[i]!.stood).not.toBeNull(); });
        now = next;
      }
      again(now, edge).forEach((n, i) => (n.stood === null ? expect(now[i]!.stood).toBeNull() : expect(n.stood).toBeCloseTo(now[i]!.stood!, 6)));
    }));
  });
  it("somebody alone, and in the picture, always has a name", () => {
    fc.assert(fc.property(pixels(400), fc.integer({ min: 12, max: 100 }), edges, (at, half, edge) => {
      expect(standing([{ at, half, stood: null }], edge)[0] !== null).toBe(Math.abs(at) <= edge - half * 0.4);
    }));
  });
  it("side by side nobody could be nearer to their place: no push to one, or to several together, makes it better", () => {
    fc.assert(fc.property(fc.array(fc.record({ at: pixels(300), half: fc.integer({ min: 10, max: 30 }) }), { minLength: 1, maxLength: 7 }), fc.nat(), fc.nat(), pixels(3), (all, first, more, by) => {
      const x = sideBySide(all, 420)!, cost = (x: number[]) => x.reduce((s, x, i) => s + (x - all[i]!.at) ** 2, 0), i = first % all.length, j = i + (more % (all.length - i));
      const other = x.map((x, k) => (k >= i && k <= j ? x + by : x)), fits = other.every((x, k) => Math.abs(x) + all[k]!.half <= 420 && (!k || x - other[k - 1]! >= all[k]!.half + all[k - 1]!.half));
      if (fits) expect(cost(other)).toBeGreaterThanOrEqual(cost(x) - 1e-3);
    }));
  });
});
