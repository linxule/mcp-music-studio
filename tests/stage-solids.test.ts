/** The solids that the Stage's figures are made of (src/stage/solids.ts). */
import { describe, expect, it } from "vitest";
import { box, cylinder, decal, dot, lathe, madeWithin, part, prism, rod, type Vec3 } from "../src/stage/solids";

const centre = (pts: readonly Vec3[]): Vec3 => [0, 1, 2].map((k) => pts.reduce((sum, p) => sum + p[k]!, 0) / pts.length) as unknown as Vec3;

describe("solids", () => {
  const outward = (faces: ReturnType<typeof box>) => {
    const c = centre(faces.flatMap((f) => f.pts));
    for (const f of faces) expect(dot(f.n, [centre(f.pts)[0] - c[0], centre(f.pts)[1] - c[1], centre(f.pts)[2] - c[2]])).toBeGreaterThan(0);
  };
  it("gives a box, a cylinder and a convex prism outward normals", () => {
    outward(box(0, 0, 0, 2, 3, 4));
    outward(cylinder("z", [1, 1], 2, 2, 0, 3));
    outward(cylinder("x", [0, 5], 1, 0.5, 0, 6));
    outward(prism([[0, 0], [4, 0], [4, 3], [0, 3]], "y", -1, 1));
    // The same outline wound the other way still points outward.
    outward(prism([[0, 3], [4, 3], [4, 0], [0, 0]], "z", 0, 2));
  });

  it("gives a lathe and a rod outward normals, and inks a lathe only at its ends and creases", () => {
    outward(lathe("z", [0, 0], [[2, 0], [3, 2], [3, 6], [1.5, 9]], 16)); // convex: the centroid test only holds for convex shapes
    outward(rod([0, 0, 0], [5, 3, 4], 1, 0.6));
    const bell = lathe("z", [0, 0], [[1, 0], [1, 5], [3, 8]], 12, [1]);
    const rims = bell.filter((f) => f.strip).map((f) => f.strip![3]);
    expect(new Set(rims)).toEqual(new Set([3]));
    const smooth = lathe("z", [0, 0], [[1, 0], [1.2, 1], [1.4, 2]], 12).filter((f) => f.strip).map((f) => f.strip![3]);
    expect(new Set(smooth)).toEqual(new Set([1, 2]));
  });

  it("marks curved strips (inked along rims, not strip by strip)", () => {
    expect(cylinder("z", [0, 0], 1, 1, 0, 1, 12).filter((f) => f.strip).length).toBeGreaterThanOrEqual(12);
    expect(prism([[0, 0], [1, 0], [0, 1]], "z", 0, 1).some((f) => f.strip)).toBe(false);
    expect(prism([[0, 0], [1, 0], [0, 1]], "z", 0, 1, true).filter((f) => f.strip)).toHaveLength(3);
  });

  it("bounds a decal-only part by its decal's rect, not its origin", () => {
    const dotPart = part("cell", [], { decals: [decal([10, 5, 20], [1, 0, 0], [0, 0, -1], "<circle r='1'/>", [-1, -1, 1, 1])] });
    expect(dotPart.box.min).toEqual([9, 5, 19]);
    expect(dotPart.box.max).toEqual([11, 5, 21]);
  });

  it("are rounder for whoever comes closer, and never further from round than asked", () => {
    for (const r of [0.3, 2, 20]) {
      const [far, near] = [0.1, 0.02].map((cm) => madeWithin(cm, () => cylinder("z", [0, 0], r, r, 0, 1).filter((f) => f.strip)));
      expect(near!.length).toBeGreaterThanOrEqual(far!.length);
      for (const [faces, cm] of [[far!, 0.1], [near!, 0.02]] as const) if (faces.length < 72) for (const f of faces) {
        const m = centre(f.pts); // The middle of a side is where it is furthest from the circle.
        expect(r - Math.hypot(m[0], m[1])).toBeLessThan(cm + 1e-6);
      }
    }
  });
});
