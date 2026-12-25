/**
 * @file Pure leaf types for Stage figures, holds, and instrument entries.
 */
import type { Pose } from "./ink/space";
import type { Axis, Box3, Part, Vec3 } from "./solids";
import type { Player } from "./stage-model";

/** What sort of figure it is. Two say more: the letters on "mallets" stand in the middle of their bars, and "drums" is the kit, whose drummer has hands and feet. */
export type FigureKind = string;

export interface Figure {
  kind: FigureKind;
  parts: Part[];
  /** Footprint x, y and height. */
  size: Vec3;
  /** Part keys to light for these sounding pitches. `taken`: strings that still ring with others. `among`: all that begin together, of which these are some. `pressed`: the part that somebody presses, where a note is in more than one place. */
  light(pitches: readonly number[], beside?: { taken?: readonly number[]; among?: readonly number[]; pressed?: string }): string[];
  /** The pitch a pressed part sounds, or null. */
  pitchOf(key: string): number | null;
  /**
   * What a close-up frames: where the hands go (the keys, the first
   * positions of a fingerboard, the tone holes). The whole figure if absent.
   */
  focus?: Box3;
  bowing?: Bowing;
  /** What goes down when it is pressed, by the name of its limb: how far, in centimetres. */
  moves?: Readonly<Record<string, Vec3>>;
  /** Of a trombone: how far out the slide is for a pitch (null: nobody plays it), and where its end is when it is in. */
  slide?: { at(pitch: number): number | null; end: Vec3 };
  /** Of its limb "plectrum": how far from where it is drawn it lies when it has struck string `i`, and from there how far off it falls from. */
  plectrum?: { past(i: number): Vec3; lift: Vec3 };
  /** What it is held or stands by: a violin's button, a cello's spike, the middle of a guitar's back. */
  held?: Vec3;
  /** Of keys that turn on a rod along z, or along `axis`: where it is, and how many degrees they turn when they are pressed. */
  hinges?: ReadonlyMap<string, readonly [at: Vec3, deg: number, axis?: Axis]>;
  /** Of what is struck with mallets: how large their heads are, from the middle. */
  head?: number;
  /** Of a neck: how high the nut and the bridge are, and from the bridge to each stop, as a part of the string. */
  neck?: { nut: number; bridge: number };
  /** Of a bowl: the middle of its rim, how far that is from it, and where it is open to. What is behind the rim shows no name. */
  rim?: readonly [middle: Vec3, r: number, open: Vec3];
}

/** How a bow meets the strings, in the figure's own frame. */
export interface Bowing {
  /** The middle of the hair, as the bow is drawn in the figure. */
  hair: Vec3;
  /** Half of the hair that is used. */
  reach: number;
  /** Which way the frog is: the hand that holds it. */
  frog: 1 | -1;
  /** Where the hair touches string `i`, `near` (cm) from the bridge, and how the arch leans there (degrees). */
  touch(i: number, near: number): { at: Vec3; lean: number };
  /** The nearest and the furthest from the bridge that it is played. */
  lane: readonly [number, number];
}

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

/** One way to hold something: it says so for a figure, whether or not one sits, and by how far they are turned to the audience's right. */
export type Hold = (figure: Figure, how: { sits: boolean; face: number }) => Held;

/** With what something is struck (made lying along +x, its tip at the origin), and with how many of them at most. */
export interface Struck {
  with: (figure: Figure) => Part[];
  most: 2 | 3 | 4;
  /** Where, in the figure's frame, and by which hand: if it does not say, on top of the middle of its part. */
  at?(figure: Figure, key: string, hand: number): Vec3;
  /** It stands round whoever plays, who is where it is `held` and turns to each. */
  round?: true;
  /** Where the hands stay, the left (0) and the right, if they do not go along; then the sticks lead there, and each hand has its own side. */
  home?(hand: number): Vec3;
  /** How high a stick springs back, in degrees; 24, if it does not say. */
  lift?: number;
  /** So many centimetres beside the one that strikes hangs the other, for heads that would otherwise be in each other; whatever is higher than the last note is the right hand's, and both keep within the figure's `focus`. */
  apart?: number;
}

export interface Instrument {
  kind: string;
  /** The GM programs that it is (128: the drums), and what each usually plays, low and high: the tests play that. */
  programs: Readonly<Record<number, readonly [low: number, high: number]>>;
  /** What makes its figure, and from what for this player: by that it is remembered. */
  build(...from: never[]): Figure;
  from?(player: Player): readonly (string | number | boolean)[];
  /** How it is held: one of the ways in src/stage/hold.ts, or its own. */
  hold: Hold;
  /** Whoever could not play it standing. */
  sits?: boolean;
  /** It has the floor for itself, with nobody before it: so many centimetres back it stands. */
  large?: number;
  /** So small that of several rows it is always in the first. */
  small?: true;
  /** Below zero at the left of a band (a grand piano: -3), above at the right (the drums: 3); the others are where they are heard. */
  stands?: number;
  /** How many degrees to the audience's right it looks if it is alone, and in a band, `u` being from -1 at the left end to 1 at the right. */
  alone?: number;
  turns?(u: number): number;
  /** It is struck, and does not go down where it is. */
  struck?: Struck;
  /** What goes down is let go as it sounds, and quivers: a tine under a thumb, the tooth of a comb. */
  plucked?: true;
  /** What goes round by itself while there is music: how many times by now, if its hinge turns all the way. */
  round?(limb: string, t: number, player: Player): number | undefined;
  /** However many lines of a pattern are written for it, they are one player's. */
  together?: true;
  /** It has one breath for one note at a time, and no part called "blow" to say so: of a chord one sees the highest. */
  oneByOne?: true;
  /** It is under the others: the camera seldom goes to it for its tune. */
  under?: true;
  /** How far a string swings to each side in its middle, in centimetres. */
  swing?: number;
}
