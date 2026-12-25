/** All corners of somebody's instrument where it is held, of every part it has: a mesh keeps only the outermost. */
import { inSpace } from "../../src/stage/hold";
import { placed } from "../../src/stage/ink/space";
import type { Seat } from "../../src/stage/scene";
import type { Vec3 } from "../../src/stage/solids";

export const cornersOf = ({ body, figure }: Seat): Vec3[] =>
  figure.parts.filter((p) => p.mat !== "cell").flatMap(({ box: { min, max } }) => [min[0], max[0]].flatMap((x) => [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z) => placed(body, inSpace([x, y, z]))))));
