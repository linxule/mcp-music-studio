/** @file Synchronous Stage figures binding: used in Vitest, home.html, listen.html, film.html, and dev tools. */
import "./figures-whole";
import { STAGE_FIGURES_HERE, type StageFiguresPack } from "./here";

export const getLoadedFigures = (): StageFiguresPack | undefined =>
  (globalThis as Record<symbol, unknown>)[STAGE_FIGURES_HERE] as StageFiguresPack | undefined;

export const stageFiguresReady = (): boolean => getLoadedFigures() !== undefined;
export const ensureStageFigures = (): Promise<boolean> => Promise.resolve(stageFiguresReady());
export const prepareStageFigures = (): void => {};
