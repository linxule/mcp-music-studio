/** @file What the players leave on the stage when they are not drawn: chairs, stands. In the figures' own frame: y toward the viewer. */
import { box, cylinder, part, rod, rotate, type Part, type Vec3 } from "./solids";

/** A chair for musicians, its middle at the origin. Whoever sits on it looks toward +y. */
export function chair(): Part[] {
  const s = 46, w = 20.5, d = 20, b = -d - 1, parts: Part[] = [part("cushion", box(-w, -d, s - 3.5, w, d, s))];
  for (const sx of [-1, 1]) {
    const x = sx * (w - 1.6);
    parts.push(
      part("steel", rod([x, d - 2.5, s - 3.5], [x * 1.07, d - 0.5, 0], 1.1, 0.9)),
      part("steel", rod([x, b, 83], [x, b + 3.5, s - 2], 1.1, 1.1)), part("steel", rod([x, b + 3.5, s - 2], [x * 1.07, b - 5.5, 0], 1.1, 0.9)),
      part("steel", rod([x * 1.03, d - 1.8, 20], [x * 1.03, b - 1.2, 20], 0.7, 0.7)),
    );
  }
  parts.push(part("cushion", rotate(box(-w + 0.6, b - 1.4, 66, w - 0.6, b + 0.4, 84), "x", 5, [0, b, 66])));
  return parts;
}

/** A music stand with two pages open on it, for somebody who looks toward -y at it from +y. */
export function stand(height: number, tilt: number): Part[] {
  const parts: Part[] = [part("steel", cylinder("z", [0, 0], 0.7, 0.7, 13, height)), part("steel", cylinder("z", [0, 0], 1.1, 1.1, 12, height * 0.55))];
  for (const a of [90, 210, 330]) parts.push(part("steel", rod([0, 0, 14], [Math.cos((a * Math.PI) / 180) * 22, Math.sin((a * Math.PI) / 180) * 22, 0.7], 0.6, 0.6)));
  const foot: Vec3 = [0, 0, height], lean = (f: ReturnType<typeof box>) => rotate(f, "x", tilt, foot);
  parts.push(part("steel", lean(box(-20, -0.8, height - 5, 20, 0, height - 4))), part("steel", lean(box(-20, 0, height - 5, 20, 3.4, height - 4.4))));
  for (const [x0, x1] of [[-22, -0.2], [0.2, 22]] as const) parts.push(part("page", lean(box(x0, 0, height - 4.4, x1, 0.35, height + 25))));
  return parts;
}
