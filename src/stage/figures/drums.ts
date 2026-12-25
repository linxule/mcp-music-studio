/**
 * @file Stage figures: the drum kit (GM channel 10), and what else is struck with two sticks and
 * stands in a row: toms, woodblocks, agogo bells.
 *
 * A standard five-piece kit as a drummer sets it up, built the way it is made
 * (1 unit = 1 cm). The player sits at +y and faces −y. It is built with the hi-hat
 * and the crash at +x and turned round, left for right, at the end: the figures' frame
 * is a left-handed one, and +x is the drummer's right hand.
 *
 * Dimensions (cm; drums are diameter × depth in inches as sold):
 *
 *   piece          size            here                              placed (centre)
 *   kick           22 × 18"        Ø55.9 × 45.7, wood hoops 1.1×2.8   x 80, axis y 14.6..62.4, on its hoops
 *   rack tom 1     10 × 8"         Ø25.4 × 20.3, 6 lugs               (99, 44), z 61..81, tilted 10° to player
 *   rack tom 2     12 × 9"         Ø30.5 × 22.9, 6 lugs               (60, 44), z 59..82, tilted 10°
 *   floor tom      16 × 16"        Ø40.6 × 40.6, 8 × 2 lugs, 3 legs   (24, 84), z 20..61
 *   snare          14 × 5.5"       Ø35.6 × 14.0, 10 lugs, strainer    (104, 86), z 54..68 (top ≈ seated waist)
 *   hi-hat         14"             Ø35.6, bell Ø11, shut; open 1.6    (136, 82), z 85.6 (above the snare)
 *   crash          18"             Ø45.7, bell Ø12                    (122, 26), z 125, tilted 14°
 *   ride           20"             Ø50.8, bell Ø15                    (34, 42), z 100, tilted 10°
 *   woodblock      7 × 2.4 × 2"    18 × 6 × 5                         (80, 64), z 70..75
 *   cowbell        4.6"            9.2 wide at the mouth              (81, 54), z 76..81, behind the block
 *   shaker         7"              Ø4.8 × 16                          (50, 122), z 73, on a tray
 *   throne         Ø36 seat        top z 54, tripod Ø54               (100, 134)
 *   pedals         footboard 23×8  posts 18, beater Ø6 felt           kick x 80, y 62..92; hi-hat x 136, y 84..109
 *   Heads sit 1.0–1.1 below their hoop's top; steel hoops 0.5 thick, 2.6–2.8 tall.
 *   Hoop ears: rods 0.95 out from the shell, lugs 1.9 deep. No exaggeration: the
 *   kit is all playing surface and reads at true size; only the hoop bevels
 *   (0.15) and the woodblock slot are drawn a little bolder than life.
 *
 * Where it stands. One sits behind the snare and not behind the kick, a foot to each pedal; the
 * hi-hat's board lies midway between two of its stand's legs, and the snare's stand has none
 * behind the kick's pedal. Block and bell hang on one post from the kick's batter hoop, between
 * the toms, where the right hand reaches them. The shaker's tray comes only for whoever has one, and it moves by itself.
 * What a kit does not have is played where a drummer plays it who has no percussionist beside them: a clap on the snare, a tambourine
 * or a cabasa on the hi-hat, congas on the toms, claves on the block, a triangle on the ride's bell. Which goes where is our choice.
 *
 * In a row: concert toms 14 × 12, 13 × 11, 12 × 10 and 10 × 10", rims at 88; woodblocks 38, 32, 26.5,
 * 22 and 18 × 8 × 6, tops at 92; agogo bells 19 and 15 long, mouths Ø9.2 and Ø6.8. Low is at the left.
 *
 * Sources: Mapex Storm 5-piece spec (22×18, 16×16, 14×5.5 standard sizes),
 * https://citraintirama.com/products/mapex-storm-st5255-biz ; PP Drums 5-piece
 * (lug counts per drum), https://www.pmtonline.co.uk/pp-drums-full-size-5-piece-drum-kit-black ;
 * parts of a kit, https://www.adorama.com/alc/parts-of-a-drum-kit ; setup
 * heights (snare at the waist, hi-hat above the snare, crash 25–35 cm over
 * the ride), https://www.sagemusic.co/blog/ready-set-drum-how-to-set-up-a-drum-set/ ;
 * where one sits, https://www.moderndrummer.com/?p=27571 ; legs and pedals from the drummer's side,
 * https://commons.wikimedia.org/wiki/File:Platin_Drums_PTCL2016_AF.jpg ; the beater 45–60° from the head,
 * https://hub.yamaha.com/drums/stage/the-modern-drum-set-part-4-foot-pedals ; side stick,
 * https://en.wikipedia.org/wiki/Rimshot ; toms, https://pearldrum.com/en/products/concert/concert-toms/symphonic
 * (sizes) and https://usa.yamaha.com/products/musical_instruments/percussion/tom_toms/ct-8000/features.html
 * (10-12-13-14 on two stands); woodblocks, https://www.thomann.co.uk/ngl_percussion_woodblock_nut_set_of_5.htm .
 * Cymbal bell and bow heights are inferred from common catalogue profiles; so are the cowbell's and
 * the shaker's sizes, how the woodblocks are mounted, and the agogo's, whose makers differ widely.
 */
import { box, decal, part, prism, rod, rotate, rotation, translate, type Axis, type Face, type Part, type Vec3 } from "../solids";
import { RAD, atAxis, loftRings, loftY, mirrored, pBox, rev, revCyl, revKnob, ring3d, turnedFoot, type Figure, type P2 } from "./common";
import type { Instrument } from "../instruments";
import { atTheKeys, behindTheKit } from "../hold";
import { stick } from "../sticks";
import type { Player } from "../stage-model";
import { KIT } from "../../sound/gm";

/**
 * Where a drummer plays each key that has a drum on it, from 28 on (the seven before the kick and the six after the triangles are General MIDI 2's).
 * Of two of a kind the higher is on the smaller drum: bongos 60 61, congas 62 63 64, timbales 65 66, cuicas 78 79.
 */
const PIECES = ("snare,hat,hat,block,block,block,ride,kick,kick,snare,snare,snare,snare,ftom,hat,ftom,hat,tom2,hat,tom2,tom1,crash,tom1,ride,crash,ride,hat,crash,cowbell,crash,block,ride," +
  "tom1,tom2,tom2,tom2,ftom,tom1,tom2,cowbell,cowbell,hat,shaker,cowbell,cowbell,block,block,block,block,block,tom1,tom2,ride,ride,shaker,hat,ride,block,ftom,ftom").split(",");
/** The piece that a drum note is played on. */
export const drumPiece = (pitch: number): string | undefined => PIECES[pitch - KIT[0]];

/** What a pressed piece plays. */
const PIECE_PITCH: Record<string, number> = {
  kick: 36, snare: 38, hat: 42, hatfoot: 44, ftom: 41, tom2: 45, tom1: 48, crash: 49, ride: 51, cowbell: 56, block: 76, shaker: 82,
};

// -----------------------------------------------------------------------------
// Turned solids with true normals
// -----------------------------------------------------------------------------

const at = atAxis;
const knob = revKnob;
const rRod = (a: Vec3, b: Vec3, r: number, n = 6) => rod(a, b, r, r, n);
const column = (x: number, y: number, r: number, from: number, to: number) => revCyl("z", [x, y], r, from, to);
/** Three legs with their braces round a column. */
const tripod = (x: number, y: number, r: number, from: number, turn: number): Face[] => [30, 150, 270].flatMap((a) => {
  const foot = at("z", [x, y], r, a + turn, 1.2);
  return [...rRod(at("z", [x, y], 1.6, a + turn, from), foot, 0.7), ...rRod(at("z", [x, y], 1.4, a + turn, from * 0.42), at("z", [x, y], r * 0.5, a + turn, from * 0.5), 0.45), ...turnedFoot([foot[0], foot[1]], 1.3, 0.8, 1.1, 2.2)];
});
/** A straight stand, thinner as it goes up. */
const stand = (x: number, y: number, to: number, turn: number, r = 29): Face[] => [...tripod(x, y, r, 30, turn), ...column(x, y, 1.35, 6, 62), ...column(x, y, 1.9, 60, 63.5), ...column(x, y, 1.0, 62, to)];

/** Centre of something at radius r, angle θ round c (the cross-axis pair). */
const offC = (c: P2, r: number, deg: number): P2 => [c[0] + Math.cos(deg * RAD) * r, c[1] + Math.sin(deg * RAD) * r];

/** A block standing off a round body: radially r0..r1, w wide, s0..s1 along the axis (a lug, a rod's square head). */
function blockAt(axis: "y" | "z", c: P2, r0: number, r1: number, deg: number, s0: number, s1: number, w: number): Face[] {
  if (axis === "z") return rotate(box(c[0] + r0, c[1] - w / 2, s0, c[0] + r1, c[1] + w / 2, s1), "z", deg, [c[0], c[1], 0]);
  return rotate(box(c[0] + r0, s0, c[1] - w / 2, c[0] + r1, s1, c[1] + w / 2), "y", -deg, [c[0], 0, c[1]]);
}

/** What one sees into, toward +y or −y: a part of its own, so that it stays dark while the thing sounds. It lies a hair before that. */
const opening = (y: number, dir: 1 | -1, outline: readonly Vec3[]): Part => part("hollow", [{ n: [0, dir, 0], pts: outline.map(([x, , z]) => [x, y + dir * 0.03, z]) }]);
const round = (x: number, z: number, r: number) => ring3d([x, 0, z], [1, 0, 0], [0, 0, 1], r, 24);
const oblong = (x0: number, z0: number, x1: number, z1: number): Vec3[] => [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]];

/** A capsule casing from s0 to s1, radius w (a tube lug, a leg bracket). */
const capsule = (w: number, s0: number, s1: number): P2[] => [
  [0, s0], [w * 0.6, s0 + 0.08], [w, s0 + w * 0.6], [w, s1 - w * 0.6], [w * 0.6, s1 - 0.08], [0, s1],
];

/**
 * A drum: shell, two hoops and two heads as one turned solid, from a0 to a1
 * along the axis (hoop face to hoop face). The head at a1 (the batter head
 * the viewer sees) sits `col` inside its hoop, so the collar shows; the head
 * at a0 (bottom, or the kick's front) is never seen from the player's side
 * and is drawn flush — an inset there would show its collar's far wall
 * through the shell.
 */
function drumShell(axis: Axis, c: P2, R: number, a0: number, a1: number, hw: number, ht: number, col: number, n = 22): Face[] {
  const Ri = R + 0.15, Rh = Ri + ht, b = 0.15;
  const prof: P2[] = [
    [0, a0 + col], [Ri, a0 + col], [Ri, a0], [Rh, a0 + b], [Rh, a0 + hw], [R, a0 + hw + b],
    [R, a1 - hw - b], [Rh, a1 - hw], [Rh, a1 - b], [Ri, a1], [Ri, a1 - col], [0, a1 - col],
  ];
  // The lower hoop's ledge faces up all round, but its far half is behind the shell.
  return rev(axis, c, prof, n, [2, 3, 4, 5, 6, 7, 8, 9, 10], [0, 10]);
}

/**
 * A cymbal's top: a bow turned up to a bell, its edge at s = 0, or, for the lower one of a
 * hi-hat (`down`), the same upside down. The edge has a thin bevel underneath so it reads as
 * metal, not paper.
 */
function cymbalFaces(c: P2, R: number, bellR: number, bellH: number, bowH: number, z: number, down = false): Face[] {
  const prof: P2[] = [
    [R - 0.7, -0.32], [R, -0.16], [R, 0], [R * 0.86, bowH * 0.25], [R * 0.62, bowH * 0.6],
    [bellR * 1.15, bowH * 0.95], [bellR, bowH], [bellR * 0.85, bowH + bellH * 0.7], [bellR * 0.45, bowH + bellH], [0, bowH + bellH * 1.02],
  ].map(([r, s]) => [r!, z + (down ? -s! : s!)]);
  return rev("z", c, down ? prof.reverse() : prof, 22, down ? [3, 7, 8] : [1, 2, 6]);
}

/** Height of a cymbal's top surface at radius r (for the tonal grooves). */
const bowAt = (R: number, bowH: number, r: number) => { const t = (R - r) / R; return bowH * Math.min(1, t * 1.9 - t * t * 0.9); };

interface ZDrum { key: string; cx: number; cy: number; R: number; z0: number; z1: number; lugs: number; hw: number; col: number; tilt?: number; two?: boolean }
/** A drum standing on its axis, with its tension hardware; also how it is tilted. */
function zDrum(d: ZDrum, extra: (C: P2) => Face[][]): { parts: Part[]; tilted: (p: Vec3) => Vec3 } {
  const C: P2 = [d.cx, d.cy], mid = (d.z0 + d.z1) / 2, pivot: Vec3 = [d.cx, d.cy, mid], turn = -(d.tilt ?? 0);
  const tilt = (f: Face[]) => rotate(f, "x", turn, pivot), Rr = d.R + 0.95;
  const parts = [part("shell", tilt(drumShell("z", C, d.R, d.z0, d.z1, d.hw, 0.5, d.col)), { key: d.key })];
  for (let k = 0; k < d.lugs; k++) {
    const th = ((k + 0.5) * 360) / d.lugs, off = (r: number, s: number) => at("z", C, r, th, s);
    const lug = (s: number, half: number) => blockAt("z", C, d.R - 0.05, d.R + 1.9, th, s - half, s + half, 1.5);
    parts.push(part("chrome", tilt([...(d.two ? [] : lug(mid, 2.6)), ...([[d.z1, 1], [d.z0, -1]] as const).flatMap(([end, dir]) => [
      ...(d.two ? lug(end - dir * 7.25, 2.25) : []), ...rRod(off(Rr, d.two ? end - dir * 5 : mid + dir * 2.6), off(Rr, end - dir * 1.05), 0.27, 5),
      ...revCyl("z", offC(C, Rr, th), 0.8, end - dir * 0.925 - 0.125, end - dir * 0.925 + 0.125, 6), ...blockAt("z", C, Rr - 0.42, Rr + 0.42, th, end - dir * 0.3 - 0.5, end - dir * 0.3 + 0.5, 0.84),
    ])])));
  }
  for (const faces of extra(C)) parts.push(part("chrome", tilt(faces)));
  return { parts, tilted: rotation("x", turn, pivot).point };
}

/** A tom on an arm with a ball joint, from a post `post` whose arms are at `z`, at its left (180) or its right (0). */
function hung(key: string, cx: number, cy: number, R: number, z0: number, z1: number, side: 0 | 180, post: number, z: number): Part[] {
  const mid = (z0 + z1) / 2, { parts, tilted } = zDrum({ key, cx, cy, R, z0, z1, lugs: 6, hw: 2.6, col: 1.05, tilt: 10 }, (C) => [[
    ...knob("z", offC(C, R + 0.9, side), capsule(1.3, mid - 3, mid + 3), 10),
    ...rRod(at("z", C, R + 2.1, side, mid), at("z", C, R + 3.3, side, mid), 0.55, 8),
  ]]), to = tilted(at("z", [cx, cy], R + 4.4, side, mid)), from: Vec3 = [post + (side ? 1.4 : -1.4), cy, z], bend: Vec3 = [from[0], cy, to[2]];
  return [...parts, part("chrome", [
    ...rRod(from, bend, 0.75, 8), ...rRod(bend, to, 0.75, 8),
    ...rev("z", [to[0], to[1]], [[0, to[2] - 1.15], [0.8, to[2] - 0.85], [1.15, to[2]], [0.8, to[2] + 0.85], [0, to[2] + 1.15]], 10, []),
  ])];
}

/** A pedal toward the drummer from (x, y): its plate on the floor, the heel, the board, and what it pulls at. */
function pedal(x: number, y: number, key: string): Part[] {
  return [
    pBox("chrome", x - 5.4, y, 0, x + 5.4, y + 25.4, 0.5), pBox("chrome", x - 4.8, y + 21, 0.5, x + 4.8, y + 25.4, 2.4),
    part("chrome", revCyl("x", [y + 22.6, 2.4], 0.6, x - 4.4, x + 4.4, 8)),
    part("chrome", prism([[y + 23, 2.2], [y + 0.4, 9.4], [y - 0.2, 10.1], [y, 10.9], [y + 23.2, 3.1]], "x", x - 4, x + 4), { key }),
  ];
}

// -----------------------------------------------------------------------------
// The kit
// -----------------------------------------------------------------------------

/** How far back the beater stands from the skin, in degrees, and how high an open hi-hat is. */
const BACK = 45, OPEN = 1.6;
/** The axle of the bass drum's pedal. */
const AXLE: Vec3 = [0, 64.7, 19];

/** `shaken`: with a shaker on a tray at the right hand, for music that has one. */
export function drumKit(shaken = false): Figure {
  const W = 160, parts: Part[] = [];
  const push = (...ps: Part[]) => parts.push(...ps);

  // ---------------------------------------------------------------- kick
  {
    const R = 27.94, ht = 1.1, hw = 2.8, col = 1.0, Rh = R + 0.15 + ht, cx = 80, cz = Rh, C: P2 = [cx, cz], a0 = 14.6, a1 = 62.4;
    push(part("shell", drumShell("y", C, R, a0, a1, hw, ht, col, 28), {
      key: "d:kick", decals: [decal([cx + 12, a0 + col, cz - 10], [-1, 0, 0], [0, 0, -1], `<circle class="kd-ring" cx="0" cy="0" r="6.9"/>`), decal([cx, a1 - col, cz], [1, 0, 0], [0, 0, -1], `<circle class="kd-patch" cx="1.8" cy="-8.8" r="4.6"/>`)],
    }), opening(a0 + col, -1, round(cx + 12, cz - 10, 6.2)));
    const Rr = Rh + 0.55; // tension rods run just outside the wood hoop
    for (let k = 0; k < 8; k++) for (const [face, dir] of [[a1, 1], [a0, -1]] as const) {
      const th = 22.5 + k * 45, to = (r: number, s: number, deg = th) => at("y", C, r, deg, face + dir * s);
      // Its lug and rod; and past the hoop's face the claw's lip over the hoop and the T-rod's handle.
      push(part("chrome", [
        ...blockAt("y", C, R - 0.05, R + 2.2, th, face - dir * 9 - 2.5, face - dir * 9 + 2.5, 1.8),
        ...rRod(to(Rr, -6.8), to(Rr, -hw - 0.2), 0.3), ...rRod(to(Rr, -hw - 0.2), to(Rr, 0), 0.5),
      ]), part("chrome", [
        ...rRod(to(Rr + 0.3, 0.25), to(Rh - 0.8, 0.25), 0.25), ...rRod(to(Rr, 0), to(Rr, 1.9), 0.3), ...rRod(to(Rr, 1.9, th - 3.4), to(Rr, 1.9, th + 3.4), 0.38),
      ]));
    }
    // Air vent on the shell, upper right.
    push(part("chrome", rRod(at("y", C, R - 0.1, 50, 40), at("y", C, R + 0.35, 50, 40), 0.9, 12)));
    // Spurs: brackets on the shell's sides, legs down and forward to the floor.
    for (const side of [0, 180]) {
      const sx = side === 0 ? 1 : -1;
      push(part("chrome", [
        ...knob("y", offC(C, R + 1.2, side), capsule(1.2, a0 + 5, a0 + 10)),
        ...rRod([cx + sx * (R + 1.3), a0 + 7.5, cz + 1], [cx + sx * (R + 11), a0 + 2, 1.2], 0.6, 8),
        ...turnedFoot([cx + sx * (R + 11), a0 + 2], 1.1, 0.7, 1.0, 1.9),
      ]));
    }

    // ------------------------------------------------------------ pedal
    const py = a1; // the pedal's frame stands against the batter hoop
    push(pBox("chrome", 73.5, py, 0, 88.5, py + 4.6, 0.7));
    push(...pedal(80, py + 4.6, "d:kick"));
    for (const x of [74.4, 86.6]) {
      push(part("chrome", [
        ...column(x, py + 2.3, 0.85, 0.7, 17.6),
        ...revCyl("x", [py + 2.3, 19], 1.5, x - 1.3, x + 1.3, 10),
      ]));
    }
    push(part("chrome", revCyl("x", [py + 2.3, 19], 0.5, 75.7, 85.3, 8)));
    push(part("chrome", [...revCyl("x", [py + 2.3, 19], 2.5, 78.6, 80.4, 14), ...rRod([79.5, py + 4.8, 19], [79.5, py + 4.9, 10.4], 0.42)]));
    push(part("chrome", [
      ...rRod([87.9, py + 2.3, 19], [88.4, py + 3.6, 16.8], 0.35),
      ...rRod([88.4, py + 3.6, 16.8], [88.4, py + 3.6, 5.5], 0.62, 8),
      ...revCyl("z", [88.4, py + 3.6], 0.9, 2.6, 5.5, 8),
    ]));
    const bx = 82;
    // Made where it meets the skin, and stood back from there.
    const back = (mat: string, faces: Face[], key?: string) => push(part(mat, rotate(faces, "x", -BACK, AXLE), { limb: "beater", key }));
    back("chrome", [...revCyl("x", [py + 2.3, 19], 1.2, 80.8, 83.2, 10), ...rRod([bx, py + 2.1, 20], [bx, a1 - col + 2, 35.1], 0.4)]);
    back("felt", rev("y", [bx, 38], [[0, a1 - col], [2.6, a1 - col], [3.0, a1 - col + 0.4], [3.0, a1 - col + 3.6], [2.6, a1 - col + 4], [0, a1 - col + 4]], 14, [1, 2, 3, 4]), "d:kick");

    // ------------------------------------------------------------ tom holder
    push(part("chrome", [...column(80, 44, 3.6, cz + R - 0.25, cz + R + 0.6), ...column(80, 44, 1.1, cz + R, 64.5), ...column(80, 44, 1.7, 64.5, 67.4)]));
  }

  // Rack toms on the holder.
  push(...hung("d:tom1", 99, 44, 12.7, 61, 81.3, 180, 80, 66), ...hung("d:tom2", 60, 44, 15.24, 59.4, 82.3, 0, 80, 66));

  // Floor tom: two lugs a side, three legs from brackets on the shell.
  {
    const R = 20.32, cx = 24, cy = 84, z0 = 20, z1 = 61;
    push(...zDrum({ key: "d:ftom", cx, cy, R, z0, z1, lugs: 8, hw: 2.8, col: 1.1, two: true }, (C) => [45, 165, 285].map((th) => {
      const zb = z1 - 11, foot = at("z", C, R + 9, th, 1.3), top = at("z", C, R + 1.3 - (7.7 / (zb - 1.3)) * 4, th, zb + 4);
      return [
        ...rRod(top, foot, 0.64, 8),
        ...knob("z", offC(C, R + 1.3, th), capsule(1.45, zb - 2.6, zb + 2.6), 10),
        ...rRod(at("z", C, R + 2.6, th + 4, zb), at("z", C, R + 4.2, th + 10, zb), 0.35), ...turnedFoot([foot[0], foot[1]], 1.2, 0.75, 1.3, 2.4),
      ];
    })).parts);
  }

  // Snare between the knees, strainer on the player's side.
  {
    const R = 17.78, cx = 104, cy = 86, z0 = 54, z1 = 68, mid = (z0 + z1) / 2;
    push(...zDrum({ key: "d:snare", cx, cy, R, z0, z1, lugs: 10, hw: 2.8, col: 1.1 }, (C) => {
      const sth = 72, block = (th: number, h0: number, h1: number, w: number, d: number) =>
        rotate(box(cx + R - 0.1, cy - w / 2, h0, cx + R + d, cy + w / 2, h1), "z", th, [cx, cy, 0]);
      return [
        [
          ...block(sth, mid - 3, mid + 3, 3.4, 1.9),
          ...rod(at("z", C, R + 2.2, sth - 4, mid - 1), at("z", C, R + 2.4, sth + 6, mid + 3.6), 0.4, 0.3, 6),
          ...revCyl("z", offC(C, R + 1.1, sth), 0.75, mid + 3, mid + 4.6),
          ...rRod(at("z", C, R + 1.0, sth, mid - 3), at("z", C, R + 1.0, sth, z0 - 0.4), 0.3, 5),
          ...rRod(at("z", C, R + 1.0, sth, z0 - 0.4), at("z", C, R - 6, sth, z0 - 0.4), 0.3, 5),
        ],
        block(252, mid - 2, mid + 2, 3, 1.4),
        rRod(at("z", C, R - 0.1, 126, mid), at("z", C, R + 0.3, 126, mid), 0.75, 12),
      ];
    }).parts);
  }

  // ---------------------------------------------------------------- cymbals
  const grooves = (cx: number, cy: number, z: number, R: number, bowH: number, radii: number[], tf: (p: Vec3) => Vec3) =>
    radii.map((r) => ({ cls: "kd-groove", pts: Array.from({ length: 41 }, (_, i) => tf([cx + Math.cos((i / 40) * Math.PI * 2) * r, cy + Math.sin((i / 40) * Math.PI * 2) * r, z + bowAt(R, bowH, r)])) }));
  const cym = (key: string, cx: number, cy: number, z: number, R: number, bellR: number, bellH: number, bowH: number, tilt: number) => {
    const pivot: Vec3 = [cx, cy, z], f = rotation("x", -tilt, pivot);
    push(part("bronze", rotate(cymbalFaces([cx, cy], R, bellR, bellH, bowH, z), "x", -tilt, pivot), {
      key, strokes: grooves(cx, cy, z, R, bowH, [R * 0.55, R * 0.66, R * 0.77, R * 0.88, R * 0.95], f.point),
      decals: [decal(f.point([cx, cy, z + bowH + bellH * 1.02]), f.dir([1, 0, 0]), f.dir([0, 1, 0]), `<circle class="cuphole" cx="0" cy="0" r="0.65"/>`, [-0.7, -0.7, 0.7, 0.7])],
    }));
  };
  cym("d:crash", 122, 26, 125, 22.86, 6.1, 2.4, 2.7, 14);
  cym("d:ride", 34, 42, 100, 25.4, 7.6, 2.9, 3.3, 10);

  // Hi-hat: top (bell up) and bottom (bell down) cymbals, shut, clutch above, cup seat below.
  {
    const cx = 136, cy = 82, R = 17.78, zt = 86.4, zb = 85.6, top = zt + 1.5 + 2.2 * 1.02, bot = zb - 1.5 - 2.2 * 1.02;
    push(part("bronze", cymbalFaces([cx, cy], R, 5.5, 2.2, 1.5, zt), {
      key: "d:hat", limb: "open", strokes: grooves(cx, cy, zt, R, 1.5, [R * 0.6, R * 0.72, R * 0.84, R * 0.94], (p) => p),
    }));
    push(part("bronze", cymbalFaces([cx, cy], R, 5.5, 2.2, 1.5, zb, true), { key: "d:hat" }));
    push(part("chrome", [
      ...column(cx, cy, 1.7, top, top + 0.6), ...column(cx, cy, 1.1, top + 0.6, top + 3.6),
      ...rRod([cx, cy, top + 2.0], [cx + 2.6, cy, top + 2.0], 0.3), ...rRod([cx + 2.6, cy - 0.9, top + 2.0], [cx + 2.6, cy + 0.9, top + 2.0], 0.45),
      ...column(cx, cy, 0.4, top + 3.6, top + 10),
    ], { limb: "open" }));
    push(part("chrome", [...column(cx, cy, 1.9, bot - 0.6, bot), ...knob("z", [cx, cy], [[0, bot - 3.4], [1.0, bot - 3.4], [2.3, bot - 0.9], [2.3, bot - 0.6], [0, bot - 0.6]], 8)]));
  }

  // ---------------------------------------------------------------- woodblock and cowbell, between the toms on one post from the hoop
  {
    push(...woodblock(71, 89, 61, 67, 70, 75, "d:block"));
    push(part("chrome", loftY([[78.4, 77.6], [83.6, 77.6], [83.6, 80.4], [78.4, 80.4]], [48, 0], [[76.4, 76.2], [85.6, 76.2], [85.6, 81.4], [76.4, 81.4]], [59.6, 0]), {
      key: "d:cowbell",
    }), opening(59.6, 1, oblong(77, 76.8, 85, 80.8)));
    push(part("chrome", [...box(75, 62.5, 69, 85, 65.5, 70), ...box(80, 60, 69, 82, 63, 69.8), ...rRod([81, 60, 59], [81, 60, 71.5], 0.6, 8), ...rRod([81, 60, 71.5], [81, 57, 77.4], 0.6, 8), ...box(78, 59, 56.6, 83, 63.4, 59.6)]));
  }

  // ---------------------------------------------------------------- a shaker
  if (shaken) push(
    part("chrome", [...stand(50, 122, 72, 30, 16), ...column(50, 122, 11, 72, 72.8)]),
    part("wood", [...revCyl("x", [122, 75.2], 2.4, 42, 58)], { key: "d:shaker", limb: "d:shaker" }),
  );

  // ---------------------------------------------------------------- throne
  {
    const cx = 100, cy = 134, C: P2 = [cx, cy];
    push(part("seat", rev("z", C, [[0, 45.6], [14.5, 45.6], [17.2, 46.6], [18, 49], [17.6, 51.8], [15.4, 53.6], [9, 54.2], [0, 54.3]], 20, [1]), {
      strokes: [{ cls: "kd-welt", pts: Array.from({ length: 21 }, (_, i) => at("z", C, 18.03, -45 + i * 9, 49)) }],
    }));
    push(part("chrome", knob("z", C, [[0, 43.8], [10, 43.8], [10.6, 44.6], [10, 45.6], [0, 45.6]], 8)));
    push(part("chrome", [
      ...revCyl("z", C, 1.4, 30, 43.8), ...revCyl("z", C, 2.0, 8.5, 30.5), ...revCyl("z", C, 2.7, 28.6, 31.2),
      ...revCyl("z", C, 3.1, 14, 18), ...revCyl("z", C, 2.8, 7.5, 9.8),
    ]));
    for (const th of [90, 210, 330]) {
      const foot = at("z", C, 27, th, 1.4);
      push(part("chrome", [
        ...rRod(at("z", C, 3.1, th, 16), foot, 0.7, 8), ...rRod(at("z", C, 2.8, th, 8.6), at("z", C, 15, th, 8.8), 0.5),
        ...turnedFoot([foot[0], foot[1]], 1.4, 0.8, 1.2, 2.2),
      ]));
    }
  }

  // ---------------------------------------------------------------- stands
  {
    // Under the crash and the ride, with felts round the cymbal.
    for (const [x, y, z, bell, turn] of [[122, 26, 125, 5.2, 10], [34, 42, 100, 6.4, 40]] as const) push(part("chrome", [
      ...stand(x, y, z - 7, turn), ...column(x, y, 1.5, z - 9, z - 5.5), ...column(x, y, 0.45, z - 7, z + bell + 3.4),
      ...column(x, y, 1.7, z - 1.4, z - 0.2), ...column(x, y, 1.2, z + bell + 0.2, z + bell + 1.6),
    ]));
    // The hi-hat's: a pull rod in a tube, and a footboard toward the drummer.
    push(part("chrome", [...tripod(136, 82, 27, 28, 0), ...column(136, 82, 1.35, 3, 52), ...column(136, 82, 1.9, 50, 53), ...column(136, 82, 1.0, 52, 80), ...column(136, 82, 1.9, 0, 3), ...rRod([136, 83.8, 10.5], [136, 82.6, 17], 0.42)]));
    push(...pedal(136, 83.6, "d:hatfoot"));
    // The snare lies in a basket of three arms.
    push(part("chrome", [
      ...tripod(104, 86, 24, 24, 90), ...column(104, 86, 1.35, 5, 40), ...column(104, 86, 1.8, 38, 42),
      ...[90, 210, 330].flatMap((a) => { const [p, q, e] = [at("z", [104, 86], 1.5, a, 41), at("z", [104, 86], 19.4, a, 52.6), at("z", [104, 86], 19.4, a, 56.5)]; return [...rRod(p, q, 0.6), ...rRod(q, e, 0.8)]; }),
    ]));
  }

  // Set up for a right-handed drummer: hi-hat at the left hand, ride and floor tom at the right.
  return {
    kind: "drums",
    parts: translate(parts.map(mirrored), [W, 0, 0]),
    size: [W, 165, 140],
    focus: { min: [W - 156, 26, 50], max: [W - 48, 108, 96] },
    // The foot that shuts the hi-hat plays it alone (44), and opens it (46).
    light: (pitches) => [...new Set(pitches.flatMap((p) => { const is = drumPiece(p); return !is ? [] : [`d:${is}`, ...(is === "kick" ? ["beater"] : p === 44 ? ["d:hatfoot"] : p === 46 ? ["open"] : [])]; }))],
    pitchOf: (key) => PIECE_PITCH[key.slice(2)] ?? null,
    moves: { open: [0, 0, OPEN], "d:shaker": [0, -5, 8] },
    hinges: new Map([["beater", [AXLE, -BACK, "x"]]]),
  };
}

/** A block of wood with a slot along both of its long sides. */
function woodblock(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, key: string): Part[] {
  const slot = oblong(x0 + 1.6, z1 - 1.65, x1 - 1.6, z1 - 1.1);
  return [part("wood", box(x0, y0, z0, x1, y1, z1), { key }), opening(y1, 1, slot), opening(y0, -1, slot)];
}

// -----------------------------------------------------------------------------
// What stands in a row, the lowest at the player's left: toms, woodblocks, agogo bells
// -----------------------------------------------------------------------------

/** The pitches of a part are shared out among those that stand there, so that a line that rises goes to the right. */
function row(parts: Part[], size: Vec3, n: number, low: number, high: number): Figure {
  const each = Math.max(2, (high - low + 1) / n), from = (low + high + 1 - each * n) / 2;
  return {
    kind: "mallets", parts, size, focus: { min: [0, 0, size[2] - 32], max: size },
    light: (pitches) => [...new Set(pitches.map((p) => `b${Math.min(n - 1, Math.max(0, Math.floor((p - from) / each)))}`))],
    pitchOf: (key) => (/^b\d$/.test(key) ? Math.ceil(from + each * Number(key[1])) : null),
  };
}

/** Four concert toms, 14, 13, 12 and 10 inches, in pairs on two stands. */
export const toms = (low: number, high: number): Figure => row(([[44, 17.78, 57.5, 0], [44, 16.51, 60, 180], [125, 15.24, 62.6, 0], [125, 12.7, 62.6, 180]] as const).flatMap(([post, R, z0, side], i) => [
  ...hung(`b${i}`, side ? post + 6.2 + R : post - 6.2 - R, 30, R, z0, 88, side, post, 72),
  ...(side ? [] : [part("chrome", [...stand(post, 30, 78, 0), ...column(post, 30, 1.9, 69, 75)])]),
]), [159, 60, 90], 4, low, high);

/** Five woodblocks, 38 to 18 cm long, on a bar. */
export const woodblocks = (low: number, high: number): Figure => row([
  part("chrome", [...box(1, 28.5, 84, 147, 31.5, 86), ...stand(36, 30, 84, 0), ...stand(112, 30, 84, 0)]),
  ...[38, 32, 26.5, 22, 18].flatMap((long, i, all) => { const x = all.slice(0, i).reduce((sum, l) => sum + l + 2.5, 0); return woodblock(x, x + long, 26, 34, 86, 92, `b${i}`); }),
], [146.5, 60, 92], 5, low, high);

/** Two bells on one bent handle, their mouths toward the player. */
export const agogo = (low: number, high: number): Figure => row([
  ...([[24, 4.6, 19], [46, 3.4, 15]] as const).flatMap(([x, R, long], i) => [
    part("bronze", rev("y", [x, 90], [[0, 34], [1.4, 34], [R, 34 + long], [0, 34 + long]], 16, [1, 2]), { key: `b${i}` }), opening(34 + long, 1, round(x, 90, R - 1.1)),
  ]),
  part("chrome", [
    ...loftRings(Array.from({ length: 13 }, (_, k) => { const a = k * 15 * RAD, out: Vec3 = [Math.cos(a), -Math.sin(a), 0]; return ring3d([35 + 11 * out[0], 34 + 11 * out[1], 90], out, [0, 0, 1], 0.7, 8); }), { caps: true }),
    ...stand(35, 23, 92, 0), ...column(35, 23, 1.7, 88, 92),
  ]),
], [70, 55, 95], 2, low, high);

const WHERE = { hold: behindTheKit, large: 62, stands: 3, alone: -14, turns: () => -10, together: true, under: true } as const;
const IN_A_ROW = { from: (p: Player) => [p.low, p.high], hold: atTheKeys(-1.05), struck: { with: stick, most: 2 }, large: 40, stands: -2.2, alone: -16, turns: (u: number) => (u <= 0 ? -44 : 40), together: true } as const;
export const drums: Instrument[] = [
  // The tray is brought for whoever shakes something.
  { kind: "drums", programs: { 128: [36, 42] }, build: drumKit, from: (p) => [p.notes.some((n) => drumPiece(n.pitch) === "shaker")], struck: { with: stick, most: 2 }, ...WHERE },
  // A cymbal that is heard backwards is still one, and nobody strikes it.
  { kind: "cymbal", programs: { 119: [60, 72] }, build: () => ({ ...drumKit(), light: (pitches) => (pitches.length ? ["d:crash"] : []) }), ...WHERE },
  { kind: "toms", programs: { 117: [48, 64], 118: [48, 64] }, build: toms, ...IN_A_ROW },
  { kind: "woodblocks", programs: { 115: [60, 72] }, build: woodblocks, ...IN_A_ROW },
  { kind: "agogo", programs: { 113: [60, 72] }, build: agogo, ...IN_A_ROW },
];
