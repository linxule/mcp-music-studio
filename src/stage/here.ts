/** @file Where the Stage figures pack puts its builders and lookup helpers. */
import type { Instrument } from "./types";

export const STAGE_FIGURES_KEY = "music-studio.stage-figures";
export const STAGE_FIGURES_HERE = Symbol.for(STAGE_FIGURES_KEY);

export interface StageFiguresPack {
  readonly instruments: readonly Instrument[];
  readonly sections: readonly number[];
  readonly sectionOf: (low: number, high: number, called?: number | null) => string;
  readonly brassOf: (low: number, high: number) => "trumpet" | "trombone";
  readonly madeWithin: <T>(cm: number, make: () => T) => T;
}
