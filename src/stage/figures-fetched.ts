/** @file Lazy, SRI-verified Stage figures loader for chat widgets (aliased over figures-direct.ts by vite.config.ts). */
import { STAGE_FIGURES_FILE, STAGE_FIGURES_INTEGRITY } from "../generated/stage-figures-file.js";
import { createVerifiedScriptLoader } from "../shared/verified-script.js";
import { VERSION } from "../version.js";
import { STAGE_FIGURES_HERE, type StageFiguresPack } from "./here";

const loader = createVerifiedScriptLoader<StageFiguresPack>({
  file: STAGE_FIGURES_FILE,
  integrity: STAGE_FIGURES_INTEGRITY,
  version: VERSION,
  symbol: STAGE_FIGURES_HERE,
  label: "Stage figures",
});

export const getLoadedFigures = (): StageFiguresPack | undefined => loader.peek();
export const stageFiguresReady = (): boolean => loader.peek() !== undefined;
/** Resolves false on failure so offline or CSP-blocked hosts keep notation and playback working. */
export const ensureStageFigures = (): Promise<boolean> =>
  loader.load().then(
    () => true,
    () => false,
  );
export const prepareStageFigures = (): void => loader.prepare();
