/**
 * @file The engine for a page that has it not inside: 2 MB that a chat would send again for every player.
 * It comes from our Worker, or, if that does not answer, from the npm package of this very version. Both are held to
 * the hash that the page was built with: the browser runs that file, or none.
 */
import { STRUDEL_FILE, STRUDEL_INTEGRITY } from "../generated/strudel-file.js";
import { createVerifiedScriptLoader } from "../shared/verified-script.js";
import { VERSION } from "../version.js";
import type { Engine, EngineOptions } from "./engine.js";
import { HERE } from "./here.js";

type Create = (options: EngineOptions) => Promise<Engine>;

const loader = createVerifiedScriptLoader<Create>({
  file: STRUDEL_FILE,
  integrity: STRUDEL_INTEGRITY,
  version: VERSION,
  symbol: HERE,
  label: "Strudel",
});

/** Once, whoever asks. After a failure the next to ask tries anew. */
export const strudel = (): Promise<Create> => loader.load();

export const createEngine: Create = async (options) => (await strudel())(options);
/** Begins, so that it is on its way while the page still waits for its piece. Whoever needs it hears of a failure. */
export const prepare = (): void => loader.prepare();
