/** @file One pattern after the other through one seal, and a new seal when that one is lost. */
import type { StrudelValidation, ValidateOptions } from "../shared/strudel-validation-types.js";
import { Seal, Stopped, type Parts } from "./seal.js";
import { asked, ended, READING_MS, tell } from "./validate.js";

export function sealedReader(parts: Parts) {
  let seal: Seal | null = null;
  // Only one that is finished is shared: on the Worker, nobody may wait for what another request has begun.
  const loaded = async (): Promise<Seal> => (seal && !seal.lost ? seal : (seal = await Seal.load(parts)));
  return {
    /** Loads what can be loaded before anybody asks. */
    ready: async (): Promise<void> => void (await loaded()),
    async validate(code: string, options: ValidateOptions = {}): Promise<StrudelValidation> {
      const { timeoutMs = 3000 } = options, it = await loaded();
      try {
        return tell(it.play(asked(code, options), timeoutMs), {
          stretch: (ask) => {
            // It stops by itself where it can, between two questions to the pattern. Where one of them takes too long, nothing comes of the whole stretch but why.
            try { return it.stretch(ask, ask.ms + READING_MS / 2); } catch (error) {
              if (error instanceof Stopped) return { until: ask.from, problem: null, parts: [], struck: [], logs: [], changed: null, stopped: error.why };
              throw error;
            }
          },
          now: () => it.spent(),
        }, code, options);
      } catch (error) {
        if (error instanceof Stopped) return ended(error.why);
        throw error;
      }
    },
  };
}
