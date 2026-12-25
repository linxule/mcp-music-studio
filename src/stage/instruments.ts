/** @file Who plays on what: one entry for each instrument, in the file of its figure (src/stage/figures/all.ts names them). All that the Stage does differently for one than for another is in its entry. */
import * as all from "./figures/all";
import { SECTIONS, sectionOf } from "./figures/bowed";
import { brassOf } from "./figures/brass";
import { Shelf } from "./shelf";
import type { Player } from "./stage-model";
import type { Figure, Instrument } from "./types";
import { programNamed } from "../score/named";

export type { Instrument, Struck } from "./types";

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
