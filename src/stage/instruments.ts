/** @file Who plays on what: one entry for each instrument, in the file of its figure (src/stage/figures/all.ts names them). All that the Stage does differently for one than for another is in its entry. */
import type { Figure } from "./figures";
import * as all from "./figures/all";
import { SECTIONS, sectionOf } from "./figures/bowed";
import { brassOf } from "./figures/brass";
import type { Hold } from "./hold";
import { Shelf } from "./shelf";
import type { Part, Vec3 } from "./solids";
import type { Player } from "./stage-model";
import { programNamed } from "../score/named";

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

export const INSTRUMENTS: readonly Instrument[] = Object.values(all).flat();
export const STAGE_INSTRUMENTS = INSTRUMENTS;
const named = (kind: string): Instrument => INSTRUMENTS.find((i) => i.kind === kind)!;

const OF = new Map(INSTRUMENTS.flatMap((i) => Object.keys(i.programs).map((p) => [Number(p), i] as const)));

const BRASS_SECTION = 61;
/** What somebody plays on. A section of strings says by its name which it is, and like one of brass by its lowest and its highest note. */
export const instrumentOf = ({ program, low, high = low, label = "" }: Pick<Player, "program" | "low"> & Partial<Pick<Player, "high" | "label">>): Instrument =>
  (SECTIONS.includes(program) ? named(sectionOf(low, high, programNamed(label))) : program === BRASS_SECTION ? named(brassOf(low, high)) : OF.get(program) ?? named("keys"));

/** What a player's figure is made from. Of a pattern that is all they have had to play so far: by the page in sight alone they would have another instrument every four cycles. */
const madeFrom = (player: Player) => instrumentOf(player).from?.({ ...player, notes: player.met ?? player.notes }) ?? [];
/** What a player's figure is remembered by. */
export const keyOf = (player: Player): string => [instrumentOf(player).kind, ...madeFrom(player)].join(":");

export const figures = new Shelf<Figure>();
/** The figure a player plays on. `made`: how finely. */
export function figureOf(player: Player, made = ""): { figure: Figure; key: string } {
  const key = `${keyOf(player)} ${made}`;
  return { figure: figures.get(key) ?? figures.put(key, (instrumentOf(player).build as (...from: readonly unknown[]) => Figure)(...madeFrom(player))), key };
}
