/**
 * @file How each instrument is held, by somebody who is not drawn: where it is in front of
 * them, what they sit on, and where the sound is made. A player's place is a point on the
 * floor; they look toward -y (the audience), their left hand is toward +x. In centimetres.
 */
import type { Figure } from "./figures";
import { chair, stand } from "./furniture";
import { add, cross, dot, norm, scale, sub, unionBox, type Part, type Vec3 } from "./solids";
import { about, aimed, moved, placed, put, turned, type Pose } from "./ink/space";

export interface Held {
  /** The figure, as it is held. */
  pose: Pose;
  /** What stands around the player, with a pose each. */
  things: { parts: Part[]; pose: Pose }[];
  /** Where the sound is made: what somebody looks at who comes close. */
  heart: Vec3;
  /** From close by: what has to be in the picture, and which way one looks. */
  near: { points: Vec3[]; ahead: Vec3 };
  /** For whoever plays it here, if that is somewhere else: a cello is bowed in one place and stopped in another. */
  hands?: { points: Vec3[]; ahead: Vec3 };
}

/** From the figure's own frame (y toward the viewer) to one in which a pose is a rotation. */
export const inSpace = ([x, y, z]: Vec3): Vec3 => [x, -y, z];

/** The figure's `held` point at `at`, its length along `along`, its front toward `front`. */
function gripped(figure: Figure, at: Vec3, along: Vec3, front: Vec3): Pose {
  const s = norm(along), n = norm(sub(front, scale(s, dot(front, s)))), x = cross(s, n), y = scale(n, -1);
  const turn: Pose = [x[0], y[0], s[0], 0, x[1], y[1], s[1], 0, x[2], y[2], s[2], 0];
  const from = aimed(turn, inSpace(figure.held ?? [figure.size[0] / 2, figure.size[1] / 2, 0]));
  return put(moved(...sub(at, from)), turn);
}
const rad = Math.PI / 180;
/** A direction: `left` degrees from straight ahead, `up` degrees from level. */
const toward = (left: number, up: number): Vec3 => [Math.sin(left * rad) * Math.cos(up * rad), -Math.cos(left * rad) * Math.cos(up * rad), Math.sin(up * rad)];

export function hold(figure: Figure, kind: string, opts: { sits?: boolean; music?: boolean; face?: number } = {}): Held {
  const seat = { parts: chair(), pose: moved(0, 0, 0) };
  const music = (x: number, y: number, h: number, tilt: number, face = 0) => (opts.music ? [{ parts: stand(h, tilt), pose: put(moved(x, y, 0), turned("z", 180 + face)) }] : []);
  if (kind === "violin" || kind === "viola") {
    // The button at the collar bone, the scroll ahead and to the left, the top turned a little to the hand with the bow.
    const h = opts.sits ? 113 : 146, s = toward(48, 3), up = norm(sub([0, 0, 1], scale(s, s[2]))), side = cross(s, up), roll = 36 * rad;
    const pose = gripped(figure, [7, -7, h], s, add(scale(up, Math.cos(roll)), scale(side, Math.sin(roll))));
    return { pose, things: [...(opts.sits ? [seat] : []), ...music(4, -72, opts.sits ? 72 : 104, 40)], heart: heartOf(figure, pose), near: atTheBow(figure, pose, true) };
  }
  if (kind === "cello") {
    const s = norm([0.1, Math.sin(27 * rad), Math.cos(27 * rad)]), pose = gripped(figure, [3, -62, 0], s, toward(-10, 20));
    return { pose, things: [seat, ...music(-6, -108, 72, 40)], heart: heartOf(figure, pose), near: atTheBow(figure, pose, false), hands: onTheNeck(figure, pose) };
  }
  if (kind === "bass") {
    const s = norm([0.1, Math.sin(13 * rad), Math.cos(13 * rad)]), pose = gripped(figure, [16, -52, 0], s, toward(-14, 8));
    return { pose, things: [], heart: heartOf(figure, pose), near: atTheBow(figure, pose, false), hands: onTheNeck(figure, pose) };
  }
  const [w, d, h] = figure.size, f = figure.focus ?? { min: [0, 0, 0], max: figure.size };
  const round = (pose: Pose, box = f) => [box.min[0], box.max[0]].flatMap((x) => [box.min[1], box.max[1]].flatMap((y) => [box.min[2], box.max[2]].map((z) => placed(pose, inSpace([x, y, z])))));
  const middle = (pose: Pose): Vec3 => placed(pose, inSpace([0, 1, 2].map((k) => (f.min[k]! + f.max[k]!) / 2) as unknown as Vec3));
  if (kind === "guitar" || kind === "ebass") {
    // The neck to the left hand and a little up; a classical guitar on the thigh, a solid one on its strap.
    const sits = opts.sits ?? false, s = toward(78, sits ? 27 : 24), front = toward(-6, sits ? 14 : 8);
    const pose = gripped({ ...figure, held: [w / 2, d / 2, 28] }, [-15, -24, sits ? 77 : 100], s, front), n = figure.neck!;
    // All that rings, from the bridge to the nut.
    const at = (x: number, z: number) => placed(pose, inSpace([w / 2 + x, d / 2 + 6, z])), wide = 9;
    return { pose, things: sits ? [seat] : [], heart: at(0, n.bridge + (n.nut - n.bridge) * 0.18), near: { points: [at(-wide, n.bridge - 5), at(wide, n.bridge - 5), at(-wide, n.nut + 3), at(wide, n.nut + 3)], ahead: scale(norm(add(aimed(pose, [0, -1, 0]), [-0.16, 0, 0.3])), -1) } };
  }
  const mouth: Vec3 = [0, -11, opts.sits ? 117 : 149], chairs = opts.sits ? [seat] : [];
  if (kind === "clarinet") {
    // Down from the mouth and away from the body; its front is made toward the corner of its box.
    const pose = put(gripped({ ...figure, held: [w / 2, d / 2, h - 1] }, mouth, norm([0, Math.sin(33 * rad), Math.cos(33 * rad)]), [0, -1, 0.4]), about([w / 2, -d / 2, 0], turned("z", -45)));
    return { pose, things: chairs, heart: middle(pose), near: { points: round(pose, unionBox(figure.parts.filter((p) => p.key && p.key !== "blow").map((p) => p.box))), ahead: norm([-0.42, 1, -0.3]) } };
  }
  const way = REEDS[kind];
  if (way) {
    const [along, front, ahead, foot] = way, pose = gripped(figure, foot ?? [mouth[0], mouth[1], Math.max(mouth[2], figure.held![2] + 4)], along, front);
    return { pose, things: foot ? [seat] : chairs, heart: middle(pose), near: { points: round(pose), ahead: norm(ahead) } };
  }
  if (kind === "whistle" || kind === "flute") {
    // A flute goes to the right hand, a whistle down and ahead. Both are made lying down, the mouth's end first, the holes up.
    const along = kind === "flute" ? norm([-1, -0.2, -0.1]) : norm([-0.06, -Math.cos(46 * rad), -Math.sin(46 * rad)]), over: Vec3 = kind === "flute" ? [0, -0.5, 1] : [0, -1, 1];
    const pose = laid(kind === "flute" ? [8, d / 2, h - 4] : [2.4, d / 2, h - 2], mouth, along, over);
    return { pose, things: chairs, heart: middle(pose), near: { points: round(pose), ahead: kind === "flute" ? norm([0.12, 1, -0.95]) : norm([0.85, 1, -0.75]) } };
  }
  if (kind === "trumpet" || kind === "trombone") {
    // Straight ahead, and a little down. Close by one is on the side that is turned to the audience.
    const pose = laid(figure.held!, mouth, toward(0, kind === "trumpet" ? -7 : -11), [-0.12, 0, 1]);
    const near = { points: round(pose), ahead: norm([(opts.face ?? 0) < 0 ? -0.9 : 0.9, 0.75, -0.55]) }, s = figure.slide;
    // Whoever plays it here may go to the seventh position.
    return { pose, things: chairs, heart: middle(pose), near, ...(s ? { hands: { ...near, points: [...near.points, placed(pose, inSpace(add(s.end, [s.at(47)!, 0, 0])))] } } : {}) };
  }
  if (kind === "tuba") {
    // On the lap, whoever plays; its valves are seen from the left of them.
    const pose = laid(figure.held!, [0, -11, 117], toward(0, 6), [0, 0, 1]);
    return { pose, things: [seat], heart: middle(pose), near: { points: round(pose), ahead: norm([-0.7, 0.7, -0.35]) } };
  }
  if (kind === "horn") {
    // Forward and down from the lips; the ring looks up to the left hand, the bell back past the right hip.
    const pose = laid(figure.held!, mouth, toward(0, -40), [-0.3, -1, 1]);
    return { pose, things: chairs, heart: middle(pose), near: { points: round(pose), ahead: norm([0.05, 1, -0.7]) } };
  }
  if (kind === "drums") {
    // Whoever plays looks at us. Close by one looks over their left shoulder at what the sticks fall on.
    const pose = put(turned("z", 180), moved(-w / 2, 78, 0));
    return { pose, things: [], heart: middle(pose), near: { points: round(pose, { min: [2, 30, 62], max: [158, 104, 100] }), ahead: norm([-0.55, -1, -0.95]) } };
  }
  // Keys and bars are seen from where they are played.
  const pose = moved(-w / 2, d / 2, 0);
  return { pose, things: [], heart: middle(pose), near: { points: round(pose), ahead: norm([0.16, 1, kind === "mallets" ? -1.05 : -0.95]) } };
}

/**
 * How a reed is held, by its tip, and a harp: which way it goes up, where its front looks, which way one looks from
 * close by, and where on the floor it stands. A saxophone's foot is at the right hip, its bell looks past the left shoulder;
 * a bassoon goes from the right hip over the left shoulder; a harp rocks back on its feet until its shoulder is at the right one.
 */
const REEDS: Record<string, readonly [along: Vec3, front: Vec3, ahead: Vec3, foot?: Vec3]> = {
  sax: [[0.2, -0.04, 1], toward(32, 0), [0.42, 1, -0.24]],
  oboe: [[0, 0.84, 1], [0, -1, 0.4], [-0.3, 1, -0.3]],
  bassoon: [[0.42, 0.1, 1], toward(-14, 0), [-0.2, 1, -0.2]],
  harp: [[0, 0.14, 1], [0, -1, 0], [-1, 0.3, -0.12], [-13, -72, 0]],
};

/** Something made lying along its own x, its top up: `held` is at `at`, x goes along `along`, the top looks `over`. */
function laid(held: Vec3, at: Vec3, along: Vec3, over: Vec3): Pose {
  const x = along, z = norm(sub(over, scale(x, dot(over, x)))), y = cross(z, x);
  const turn: Pose = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0];
  return put(moved(...sub(at, aimed(turn, inSpace(held)))), turn);
}

/**
 * Where the bow meets the string, with the bridge and the f-holes under it, seen from in front and a little from the
 * tailpiece, so that the bridge stands up. A violin is small and lies across the picture: all of it, to the left hand.
 */
function atTheBow(figure: Figure, pose: Pose, small: boolean): Held["near"] {
  const b = figure.bowing!, dir = (v: Vec3) => aimed(pose, inSpace(v)), touch = placed(pose, inSpace(b.touch(1.5, b.lane[0] + 1).at));
  const across = dir([1, 0, 0]), out = dir([0, 1, 0]), along = dir([0, 0, 1]), at = (x: number, z: number) => add(touch, add(scale(across, x), scale(along, z)));
  const eye = norm(add(out, add(scale(across, (small ? NEAR.violin : NEAR.cello) * b.frog), scale(along, small ? NEAR.up : NEAR.down)))), u = b.lane[1] / 9.35;
  return { points: small ? [at(0, -18), at(0, 41), at(13, 0), at(-13, 0)] : [at(-27 * u, 0), at(27 * u, 0), at(0, 15 * u), at(0, -17 * u)], ahead: scale(eye, -1) };
}
/** The strings from the nut to where the first positions end. */
function onTheNeck(figure: Figure, pose: Pose): Held["near"] {
  const { min, max } = figure.focus!, at = (x: number, z: number) => placed(pose, inSpace([x, max[1], z]));
  return { points: [at(min[0] - 6, min[2]), at(max[0] + 6, min[2]), at(min[0] - 6, max[2]), at(max[0] + 6, max[2])], ahead: norm(aimed(pose, [0.1, 1, 0.12])) };
}
/** How far to the side of the bowing hand one looks from, and how far up or down the strings. */
export const NEAR = { violin: 1.2, cello: 0.4, up: 0.1, down: -0.45 };

const heartOf = (figure: Figure, pose: Pose): Vec3 => placed(pose, inSpace(figure.bowing!.touch(1.5, figure.bowing!.lane[0] + 1).at));

/**
 * The bow on string `i`, `draw` from -1 (at the frog) to 1 (at the tip), `near` from 0 (at the bridge) to 1,
 * `lift` centimetres off the string: a pose in the figure's frame.
 */
export function bowPose(figure: Figure, i: number, draw: number, near = 0.4, lift = 0): Pose {
  const b = figure.bowing!, touch = b.touch(i, b.lane[0] + (b.lane[1] - b.lane[0]) * near), at = inSpace(touch.at), hair = inSpace(b.hair);
  return put(moved(...at), turned("z", touch.lean), moved(b.frog * draw * b.reach, -lift, 0), moved(-hair[0], -hair[1], -hair[2]));
}

/** The part of an instrument that sings with whatever is played on it: a violin's body, a piano's strings and soundboard. Of the brass the bell, of a kit only what is struck. */
export const resounds = (figure: Figure, part: Part): boolean =>
  !part.limb && (figure.kind === "grand" ? ["wood", "iron"].includes(part.mat) : ["bowed", "guitar", "ebass", "sax", "bassoon", "harp"].includes(figure.kind) && ["wood", "spruce", "maple", "body", "brass"].includes(part.mat) || part.mat === "bell");
