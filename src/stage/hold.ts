/**
 * @file How each instrument is held, by somebody who is not drawn: where it is in front of
 * them, what they sit on, and where the sound is made. A player's place is a point on the
 * floor; they look toward -y (the audience), their left hand is toward +x. In centimetres.
 */
import type { Figure } from "./figures";
import { chair } from "./furniture";
import { add, cross, dot, norm, scale, sub, type Part, type Vec3 } from "./solids";
import { aimed, moved, placed, put, turned, type Pose } from "./ink/space";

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
export const inSpace = (p: Vec3): Vec3 => [p[0], -p[1], p[2]];

/** The figure's `held` point at `at`, its length along `along`, its front toward `front`. */
export function gripped(figure: Figure, at: Vec3, along: Vec3, front: Vec3): Pose {
  const s = norm(along), n = norm(sub(front, scale(s, dot(front, s)))), x = cross(s, n), y = scale(n, -1);
  const turn: Pose = [x[0], y[0], s[0], 0, x[1], y[1], s[1], 0, x[2], y[2], s[2], 0];
  const from = aimed(turn, inSpace(figure.held ?? [figure.size[0] / 2, figure.size[1] / 2, 0]));
  return put(moved(...sub(at, from)), turn);
}
const rad = Math.PI / 180;
/** A direction: `left` degrees from straight ahead, `up` degrees from level. */
export const toward = (left: number, up: number): Vec3 => [Math.sin(left * rad) * Math.cos(up * rad), -Math.cos(left * rad) * Math.cos(up * rad), Math.sin(up * rad)];

/** One way to hold something: it says so for a figure, whether or not one sits, and by how far they are turned to the audience's right. */
export type Hold = (figure: Figure, how: { sits: boolean; face: number }) => Held;

export const seat = () => [{ parts: chair(), pose: moved(0, 0, 0) }];
export const mouth = (sits: boolean): Vec3 => [0, -11, sits ? 117 : 149];
/** The corners of where the hands go, and its middle. */
export const around = (figure: Figure, pose: Pose, box = figure.focus ?? { min: [0, 0, 0], max: figure.size }) => ({
  heart: placed(pose, inSpace([0, 1, 2].map((k) => (box.min[k]! + box.max[k]!) / 2) as unknown as Vec3)),
  points: [box.min[0], box.max[0]].flatMap((x) => [box.min[1], box.max[1]].flatMap((y) => [box.min[2], box.max[2]].map((z) => placed(pose, inSpace([x, y, z]))))),
});
/** Held so, with all that the hands do in the picture, looked at that way. */
export const seen = (figure: Figure, pose: Pose, things: Held["things"], ahead: Vec3): Held => { const { heart, points } = around(figure, pose); return { pose, things, heart, near: { points, ahead: norm(ahead) } }; };

/** A violin, a viola: the button at the collar bone, the scroll ahead and to the left, the top turned a little to the hand with the bow. */
export const atTheShoulder: Hold = (figure, { sits }) => {
  const s = toward(48, 3), up = norm(sub([0, 0, 1], scale(s, s[2]))), side = cross(s, up), roll = 36 * rad;
  const pose = gripped(figure, [7, -7, sits ? 113 : 146], s, add(scale(up, Math.cos(roll)), scale(side, Math.sin(roll))));
  return { pose, things: sits ? seat() : [], heart: heartOf(figure, pose), near: atTheBow(figure, pose, true) };
};
/** A cello, and a double bass: `leans` degrees back from its spike. */
const onItsSpike = (at: Vec3, leans: number, front: Vec3, sits: boolean): Hold => (figure) => {
  const pose = gripped(figure, at, norm([0.1, Math.sin(leans * rad), Math.cos(leans * rad)]), front);
  return { pose, things: sits ? seat() : [], heart: heartOf(figure, pose), near: atTheBow(figure, pose, false), hands: onTheNeck(figure, pose) };
};
export const atTheKnees = onItsSpike([3, -62, 0], 27, toward(-10, 20), true);
export const besideOne = onItsSpike([16, -52, 0], 13, toward(-14, 8), false);

/** Whatever has frets, the neck to the left hand and a little up. */
export const onItsStrap: Hold = (figure, { sits }) => {
  const [w, d] = figure.size, s = toward(78, sits ? 27 : 24), front = toward(-6, sits ? 14 : 8);
  const pose = gripped({ ...figure, held: [w / 2, d / 2, 28] }, [-15, -24, sits ? 77 : 100], s, front), n = figure.neck!;
  // All that rings, from the bridge to the nut.
  const at = (x: number, z: number) => placed(pose, inSpace([w / 2 + x, d / 2 + 6, z])), wide = 9;
  return { pose, things: sits ? seat() : [], heart: at(0, n.bridge + (n.nut - n.bridge) * 0.18), near: { points: [at(-wide, n.bridge - 5), at(wide, n.bridge - 5), at(-wide, n.nut + 3), at(wide, n.nut + 3)], ahead: scale(norm(add(aimed(pose, [0, -1, 0]), [-0.16, 0, 0.3])), -1) } };
};
export const onTheThigh: Hold = (figure, how) => onItsStrap(figure, { ...how, sits: true });

/** By its tip, at the lips: which way it goes up from its foot, where its front looks, and which way one looks from close by. */
export const atTheLips = (along: Vec3, front: Vec3, ahead: Vec3): Hold => (figure, { sits }) => {
  const [x, y, z] = mouth(sits);
  return seen(figure, gripped(figure, [x, y, Math.max(z, figure.held![2] + 4)], along, front), sits ? seat() : [], ahead);
};
/** The same of something that stands on the floor, there, before somebody who sits. */
export const onTheFloor = (along: Vec3, front: Vec3, ahead: Vec3, foot: Vec3): Hold => (figure) => seen(figure, gripped(figure, foot, along, front), seat(), ahead);

/** A whistle, down and ahead. It is made lying down, the mouth's end first, the holes up. */
export const downAhead: Hold = (figure, { sits }) =>
  seen(figure, laid([2.4, figure.size[1] / 2, figure.size[2] - 2], mouth(sits), norm([-0.06, -Math.cos(46 * rad), -Math.sin(46 * rad)]), [0, -1, 1]), sits ? seat() : [], [0.85, 1, -0.75]);
/** Straight ahead, and `up` degrees up. Close by one is on the side that is turned to the audience. */
export const straightAhead = (up: number): Hold => (figure, { sits, face }) => {
  const pose = laid(figure.held!, mouth(sits), toward(0, up), [-0.12, 0, 1]), held = seen(figure, pose, sits ? seat() : [], [face < 0 ? -0.9 : 0.9, 0.75, -0.55]), s = figure.slide;
  // Whoever plays it here may go to the seventh position.
  return s ? { ...held, hands: { ...held.near, points: [...held.near.points, placed(pose, inSpace(add(s.end, [s.at(47)!, 0, 0])))] } } : held;
};
/** A tuba. Its valves are seen from the left of whoever plays. */
export const onTheLap: Hold = (figure) => seen(figure, laid(figure.held!, mouth(true), toward(0, 6), [0, 0, 1]), seat(), [-0.7, 0.7, -0.35]);
/** A horn, forward and down, the ring nearly upright, its levers' side to the right; the bell is low at the right hip, where that hand is in it, and looks back. */
export const downFromTheLips: Hold = (figure, { sits }) => seen(figure, laid(figure.held!, mouth(sits), toward(0, -36), [-1.6, -0.59, 0.81]), sits ? seat() : [], [1, 0.5, -0.45]);

/** Whoever plays looks at us. Close by one looks over their left shoulder at what the sticks fall on. */
export const behindTheKit: Hold = (figure) => {
  const pose = put(turned("z", 180), moved(-figure.size[0] / 2, 78, 0));
  return { pose, things: [], heart: around(figure, pose).heart, near: { points: around(figure, pose, { min: [2, 30, 62], max: [158, 104, 100] }).points, ahead: norm([-0.55, -1, -0.95]) } };
};
/** Keys and bars stand on the floor before whoever plays, and are seen from there, looking so steeply `down`. */
export const atTheKeys = (down: number): Hold => (figure) => seen(figure, moved(-figure.size[0] / 2, figure.size[1] / 2, 0), [], [0.16, 1, down]);

/** Something made lying along its own x, its top up: `held` is at `at`, x goes along `along`, the top looks `over`. */
export function laid(held: Vec3, at: Vec3, along: Vec3, over: Vec3): Pose {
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
