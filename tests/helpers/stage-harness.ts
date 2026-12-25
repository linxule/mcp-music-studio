/** Shared geometry and scene-lighting helpers for Stage tests. */
import type { Figure } from "../../src/stage/figures";
import type { Renderer } from "../../src/stage/ink/ink";
import type { Scene } from "../../src/stage/scene";
import type { Box3, Part, Vec3 } from "../../src/stage/solids";

/** Inclusive integer range `lo..hi`. */
export const range = (lo: number, hi: number): number[] =>
  Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

/** Center of a keyed part on a figure, a part's bounding box, a box, or a point cloud. */
export function middle(figure: Figure, key: string): Vec3;
export function middle(of: Part | Box3 | readonly Vec3[]): Vec3;
export function middle(of: Figure | Part | Box3 | readonly Vec3[], key?: string): Vec3 {
  if (key !== undefined) {
    const part = (of as Figure).parts.find((p) => p.key === key);
    if (!part) throw new Error(`missing part ${key}`);
    return middle(part.box);
  }
  if (Array.isArray(of)) {
    const pts = of as readonly Vec3[];
    return [
      pts.reduce((sum, p) => sum + p[0], 0) / pts.length,
      pts.reduce((sum, p) => sum + p[1], 0) / pts.length,
      pts.reduce((sum, p) => sum + p[2], 0) / pts.length,
    ];
  }
  const { min, max } = "box" in of ? of.box : (of as Box3);
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/** Silent no-op renderer for advancing `Scene.show` without drawing pixels. */
export const nobody: Renderer = {
  dpr: 1,
  foot: 0,
  show() {},
  pose() {},
  light() {},
  draw() {},
  free() {},
};

/** Keys currently lit on `scene` at time `t` (for `seat`, default 0). */
export function lit(
  scene: Scene,
  t: number,
  {
    seat: index = 0,
    least = 0,
    hand = false,
    pressable = false,
    yours = null,
  }: {
    seat?: number;
    least?: number;
    hand?: boolean;
    pressable?: boolean;
    yours?: string | null;
  } = {},
): string[] {
  scene.show(nobody, t, false, undefined, false, yours);
  const seat = scene.seats[index]!;
  return [...seat.struck]
    .filter(([key, by]) => by.sounds + (hand ? by.hand : 0) > least && (!pressable || seat.byKey.has(key)))
    .map(([key]) => key);
}
