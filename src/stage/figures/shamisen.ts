/**
 * @file Stage figures: the shamisen with a thin neck (hosozao), as for nagauta, made upright like the guitars. In centimetres:
 * the body 19.7 by 17.9 and 9.4 deep (the makers' 6 sun 5 bu by 5 sun 9 bu), its sides bent out by another 0.9, 64 from there
 * to the nut, the bridge 3.5 from the body's end (M. Iwasaki, Kunitachi College of Music, 2021); the neck 2.5 wide, here 1.2
 * times as wide, as the guitars are. The rest is measured on photographs of the Metropolitan Museum's 69.271.2, which it was
 * laid over, and of Senzoku Gakuen's three; how it and the plectrum are held is from the drawings of a jiuta lesson.
 *
 * Tuned in honchoshi, C F C. No frets: a stop is where the pitch is, the highest where the neck begins to bend down to the body.
 * The lowest string lies beside the nut, on the wood, against which it rattles (sawari). The broad edge of the plectrum is across
 * the strings; one corner strikes them and the skin together, where a second piece of skin protects it. Not settled: that it is C3
 * and not C4 (no silk of that length would bear the octave), and how far from the neck each school strikes.
 */
import type { Instrument } from "../instruments";
import { gripped, inSpace, seat, toward, type Hold } from "../hold";
import { aimed, placed } from "../ink/space";
import { add, cross, dot, norm, part, prism, rotate, scale, sub, translate, type Face, type Part, type Vec3 } from "../solids";
import { FLOAT, lerpTable, loftRings, loftY, nextSurfId, onFront, pBox, pRod, ring3d, smooth2, svgPath, type Figure, type P2 } from "./common";
import { wires } from "./keywork";
import { liftNeck, neckFigure, neckParts, stringX, throat, type NeckSpec } from "./necks";

/** Where the body begins and ends, and the nut and the bridge are. */
const LOW = 1.2, HIGH = LOW + 19.7, NUT = HIGH + 64.9, BRIDGE = LOW + 3.5, MIDDLE = (LOW + HIGH) / 2;
/** How high the plectrum strikes. */
const STRIKE = HIGH - 2.8;
/** One of the body's four sides, `out` further out than its rim: they are bent a little, and meet in corners. */
const side = (k: number, out: number): P2[] => Array.from({ length: 9 }, (_, i): P2 => {
  const u = i / 4 - 1, [x, z] = k % 2 ? [8.94 - 0.94 * u * u + out, u * (8.85 + out)] : [-u * (8 + out), 9.85 - u * u + out];
  return k < 2 ? [x, MIDDLE + z] : [-x, MIDDLE - z];
});
const RIM = [1, 0, 3, 2].flatMap((k) => side(k, 0).slice(0, -1));

/** A curved wall through rows of points. `inside`: what it is seen from outside of. */
function wall(rows: Vec3[][], inside: (p: Vec3) => Vec3): Face[] {
  const id = nextSurfId();
  return rows.slice(1).flatMap((row, k) => row.slice(1).map((p, i): Face => {
    const pts = [rows[k]![i]!, rows[k]![i + 1]!, p, row[i]!], n = norm(cross(sub(pts[1]!, pts[0]!), sub(pts[3]!, pts[0]!)));
    return { pts, n: dot(n, sub(p, inside(p))) < 0 ? scale(n, -1) : n, strip: [id, i, row.length, 0] };
  }));
}

export function shamisen(): Figure {
  // y = 0 is the skin.
  const parts: Part[] = [], front = 1.1, top = 0.5;
  const put = (mat: string, faces: Face[], more = {}) => parts.push(part(mat, faces, more));
  /** The three pegs: how high over the nut, how far behind it, to which side, and how far their ends are higher. */
  const PEGS = [[5.2, -2.4, 1, 1.2], [3.3, -1.7, -1, 0], [1.4, -1.1, 1, -1.1]] as const;
  const neck: NeckSpec = {
    tuning: [48, 53, 60], frets: 23, nutZ: NUT, bridgeZ: BRIDGE, nutHalf: 0.95, bridgeHalf: 1.4, y: front - 0.4, fretted: false, wire: "silk",
    tail: (i) => [(i - 1) * 0.9, 0.6, LOW + 1.6], head: (i) => { const [z, y] = PEGS[i]!; return [(i - 1) * 0.5, y + 0.4, NUT + z]; },
  };

  // The body: four bowed boards, a skin before and one behind, and a cover where the arm lies.
  const bowed = [[-0.4, 0], [-2.4, 0.65], [-4.7, 0.9], [-7, 0.65], [-9, 0]] as const, at = (y: number) => ([x, z]: P2): Vec3 => [x, y, z];
  put("wood", [0, 1, 2, 3].flatMap((k) => wall(bowed.map(([y, out]) => side(k, out).map(at(y))), () => [0, -4.7, MIDDLE])));
  const patch = Array.from({ length: 17 }, (_, i): P2 => [4.3 * Math.cos((Math.PI * i) / 16), HIGH - 0.3 - 4.3 * Math.sin((Math.PI * i) / 16)]);
  put("skin", loftY(RIM, [-0.4, 0], RIM, [0, 0], { smooth: true, backCap: false }), { decals: [onFront(0, `<path class="purfling" d="${svgPath(patch, false, true)}"/>`)] });
  put("skin", loftY(RIM, [-9.4, 0], RIM, [-9, 0], { smooth: true, frontCap: false }));
  put("felt", loftRings(bowed.map(([y, out]) => [...side(3, out + 0.45).slice(1, -1).map(at(y)), ...side(3, out - 0.2).slice(1, -1).reverse().map(at(y))]), { caps: true }));

  // What goes through it comes out below, and holds the cords that the strings are tied to.
  put("wood", pRod("", [0, -4.7, 1.6], [0, -4.7, 0], 0.9).faces);
  for (const x of [-0.9, 0, 0.9]) put("cord", wires([[x, 0.5, LOW + 1.8], [x, 0.55, LOW + 0.1], [x * 0.9, -1.6, LOW - 0.6], [x * 0.5, -4.6, 0.6]], 0.42));
  put("ivory", prism([[-3.7, 0], [-3.7, 0.35], [-2.2, 0.4], [-1.8, front], [1.8, front], [2.2, 0.4], [3.7, 0.35], [3.7, 0]].map(([x, y]): P2 => [x!, y!]), "z", BRIDGE - 0.45, BRIDGE + 0.45));

  // The neck: it bends down to the body, and under the nut it swells.
  const rings = [[HIGH - 3, -2.4, 5, 1.75], [HIGH + 1, -1.1, 4.9, 1.6], [HIGH + 2.2, -0.35, 4.3, 1.5], [HIGH + 5, top, 3, 1.5], [HIGH + 8, top, 2.6, 1.5], [NUT, top, 2.5, 1.5]]
    .map(([z, y, deep, half]) => throat(z!, -half!, half!, y!, deep!)), core = ([, , z]: Vec3): Vec3 => [0, z < HIGH + 2 ? -3 : -1, z];
  put("wood", [...wall(rings, core), ...wall(rings.map((r) => [r[0]!, r[9]!]), core)], { strokes: [{ cls: "g-edge", pts: throat(HIGH, -1.75, 1.75, -1.7, 5.3).map(([x, y, z]): Vec3 => [x, y, z + 0.95 - 0.05 * (y + 4.7) ** 2]) }] });
  const swell = smooth2([[1.5, -3.6], [2.2, -3], [2.65, -1.9], [2.6, -0.8], [2, 0]]), bulb = [...swell, ...swell.map(([x, z]): P2 => [-x, z]).reverse()];
  put("wood", loftRings([[top, 1], [-0.9, 0.97], [-2.1, 0.7]].map(([y, k]) => bulb.map(([x, z]): Vec3 => [x * k!, y!, NUT + z])), { caps: true }));
  parts.push(pBox("metal", -0.5, top, NUT, 1.4, front, NUT + 0.3), pBox("rosewood", -1.4, top, NUT, -0.55, front, NUT + 0.3));

  // The head bends back: two cheeks, between them the strings on their pegs, and the broad end.
  const head = (pts: readonly P2[], from: number, to: number) => put("wood", prism(pts.map(([y, z]): P2 => [y, NUT + z]), "x", from, to, true));
  const cheek = [...smooth2([[top, 0], [0.3, 1.8], [-0.3, 3.4], [-1.4, 5.2], [-2.2, 6.3]]), ...smooth2([[-4.6, 5.2], [-3.4, 3.4], [-2.6, 1.7], [-2.1, 0]])];
  head(cheek, -2, -1.15); head(cheek, 1.15, 2);
  const broad = prism([...smooth2([[-1.5, 6], [-2.2, 8], [-3.6, 9.8], [-5.4, 10.9], [-7.2, 11.3]]), ...smooth2([[-7.6, 9.7], [-6.6, 9], [-5.4, 7.9], [-4.6, 6.6], [-4.3, 5.3]])].map(([y, z]): P2 => [y, NUT + z]), "x", -1, 1, true), wide = [[5, 2.5], [6.5, 2.9], [9.5, 3.1], [10.8, 2.8], [11.4, 2.3]] as const;
  put("wood", broad.map((f) => ({ ...f, pts: f.pts.map(([x, y, z]): Vec3 => [x * lerpTable(z - NUT, wide), y, z]) })));
  for (const [z, y, to, up] of PEGS) {
    const from: Vec3 = [to * 2.1, y, NUT + z], end: Vec3 = [to * 10.6, y - 0.3, NUT + z + up], hex = (c: Vec3, r: number) => ring3d(c, [0, 1, 0], [0, 0, 1], r, 6);
    parts.push(pRod("ebony", [-to * 1.2, y, NUT + z], from, 0.42));
    put("ebony", loftRings([hex(from, 0.5), hex(add(from, scale(sub(end, from), 0.12)), 0.62), hex(end, 1)], { caps: true }));
  }

  // The plectrum, 19 long. Its corner lies on the skin.
  const half = smooth2([[1.25, -19], [1.2, -13], [1.5, -10], [2.3, -6.8], [3.5, -3.6], [4.75, 0]]), fan = [...half, ...half.map(([x, z]): P2 => [-x, z]).reverse()].map(([x, z]): P2 => [x + 4.75, z]);
  put("ivory", translate([part("", rotate(loftY(fan, [-0.12, 0.045], fan, [0.12, -0.045], { smooth: true }), "z", 35, [0, 0, 0]))], [0, 0.2, STRIKE])[0]!.faces, { limb: "plectrum" });

  const lift: Vec3 = [20, 12, FLOAT];
  return {
    held: add(lift, [0, -4.7, MIDDLE]),
    ...neckFigure("shamisen", translate([...parts, ...neckParts(neck)], lift), [40, 20, Math.ceil(NUT + 13 + FLOAT)], liftNeck(neck), lift),
    plectrum: { past: (i) => [stringX(neck, i, STRIKE) + 0.4, 0, 0], lift: [-1, 2.4, 0] },
  };
}

/** The body on the right thigh, its skin a little up, the neck to the left as high as the eyes. */
const onTheRightThigh: Hold = (figure) => {
  const pose = gripped(figure, [-15, -20, 73], toward(80, 38), toward(-6, 20)), { nut, bridge } = figure.neck!, at = (x: number, z: number) => placed(pose, inSpace([20 + x, 14, z]));
  return { pose, things: seat(), heart: at(0, HIGH + FLOAT), near: { points: [bridge - 5, nut + 3].flatMap((z) => [at(-9, z), at(9, z)]), ahead: scale(norm(add(aimed(pose, [0, -1, 0]), [-0.16, 0, 0.3])), -1) } };
};

export const shamisens: Instrument = { kind: "shamisen", programs: { 106: [48, 83] }, build: shamisen, hold: onTheRightThigh, sits: true, alone: 6, swing: 0.45 };
