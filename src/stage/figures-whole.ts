/** @file All Stage figures as a single pack (scripts/build-stage-figures.mjs), loaded directly in tests/static pages or fetched by widgets. */
import * as all from "./figures/all";
import { SECTIONS, sectionOf } from "./figures/bowed";
import { brassOf } from "./figures/brass";
import { STAGE_FIGURES_HERE, type StageFiguresPack } from "./here";

const pack: StageFiguresPack = {
  instruments: Object.values(all).flat(),
  sections: SECTIONS,
  sectionOf,
  brassOf,
};

(globalThis as Record<symbol, unknown>)[STAGE_FIGURES_HERE] = pack;
