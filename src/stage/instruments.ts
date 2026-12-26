/** @file Who plays on what: one entry for each instrument, in the file of its figure (src/stage/figures/all.ts names them). All that the Stage does differently for one than for another is in its entry. */
import { programNamed } from "../score/named";
import {
  ensureStageFigures as loadStageFigures,
  getLoadedFigures,
  prepareStageFigures,
} from "./figures-direct";
import type { StageFiguresPack } from "./here";
import { Shelf } from "./shelf";
import type { Player } from "./stage-model";
import type { Figure, Instrument } from "./types";

export type { Instrument, Struck } from "./types";
export { prepareStageFigures };

const loaded: Instrument[] = [];
export const INSTRUMENTS: readonly Instrument[] = loaded;
export const STAGE_INSTRUMENTS = INSTRUMENTS;

const BY_KIND = new Map<string, Instrument>();
const OF = new Map<number, Instrument>();
let activePack: StageFiguresPack | null = null;

function hydrate(): boolean {
  if (activePack) return true;
  const pack = getLoadedFigures();
  if (!pack) return false;
  activePack = pack;
  loaded.push(...pack.instruments);
  for (const instrument of pack.instruments) {
    BY_KIND.set(instrument.kind, instrument);
    for (const program of Object.keys(instrument.programs)) {
      OF.set(Number(program), instrument);
    }
  }
  return true;
}

hydrate();

export const stageFiguresReady = (): boolean => hydrate();

export async function ensureStageFigures(): Promise<boolean> {
  if (hydrate()) return true;
  const ok = await loadStageFigures();
  return ok && hydrate();
}

const named = (kind: string): Instrument => BY_KIND.get(kind)!;

const BRASS_SECTION = 61;
/** What somebody plays on. A section of strings says by its name which it is, and like one of brass by its lowest and its highest note. */
export const instrumentOf = ({ program, low, high = low, label = "" }: Pick<Player, "program" | "low"> & Partial<Pick<Player, "high" | "label">>): Instrument => {
  if (!hydrate() || !activePack) {
    throw new Error("Stage figures are not loaded yet");
  }
  return activePack.sections.includes(program)
    ? named(activePack.sectionOf(low, high, programNamed(label)))
    : program === BRASS_SECTION
      ? named(activePack.brassOf(low, high))
      : OF.get(program) ?? named("keys");
};

/** What a player's figure is made from. Of a pattern that is all they have had to play so far: by the page in sight alone they would have another instrument every four cycles. */
const madeFrom = (player: Player) => instrumentOf(player).from?.({ ...player, notes: player.met ?? player.notes }) ?? [];
/** What a player's figure is remembered by. */
export const keyOf = (player: Player): string => [instrumentOf(player).kind, ...madeFrom(player)].join(":");

export const figures = new Shelf<Figure>();
/** Runs `make` with the loaded figure pack's own `solids.ts` rounding tolerance so fetched packs honor FAR/FINE LOD. */
export function madeWithinFigures<T>(cm: number, make: () => T): T {
  if (!hydrate() || !activePack) {
    throw new Error("Stage figures are not loaded yet");
  }
  return activePack.madeWithin(cm, make);
}

/** The figure a player plays on. `made`: how finely. */
export function figureOf(player: Player, made = ""): { figure: Figure; key: string } {
  const key = `${keyOf(player)} ${made}`;
  return { figure: figures.get(key) ?? figures.put(key, (instrumentOf(player).build as (...from: readonly unknown[]) => Figure)(...madeFrom(player))), key };
}
