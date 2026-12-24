/**
 * @file Names that Strudel 1.4.0 no longer has. Links that were shared with 1.3.0 still say them.
 *
 * Not brought back: `getTrigger`, `setTriggerFunc`, `getTriggerFunc`, `superdoughTrigger` and
 * `doughTrigger`, which only the scheduler ever called.
 */
import { ScaleType } from "@tonaljs/tonal";

/* eslint-disable @typescript-eslint/no-explicit-any -- Strudel ships no types */

/** Scales whose name is spelled another way now. The published 1.3.0 had an older table in it than its packages ask for. */
const RESPELLED = { "neopolitan major": "neapolitan major", "neopolitan major pentatonic": "neapolitan major pentatonic", "prometheus neopolitan": "prometheus neapolitan" };

/** `samples` is not there on the server. */
export function gone(core: any, { complex, simple }: { complex: unknown; simple: unknown }, samples?: (map: unknown, base?: string) => unknown): Record<string, unknown> {
  const { Pattern, choose, registerControl } = core;
  for (const [was, now] of Object.entries(RESPELLED)) ScaleType.add(ScaleType.get(now).intervals, was);
  // A second engine for sounds, now a package of its own. The first one plays them too.
  for (const name of ["dough", "supradough"]) Pattern.prototype[name] ??= function (this: unknown) { return this; };
  return {
    chooseOut: choose,
    complex,
    simple,
    // It never did anything to a sound here.
    ...registerControl("delayspeed"),
    ...(samples && { doughsamples: samples }),
  };
}
