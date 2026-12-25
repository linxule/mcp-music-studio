/**
 * @file The listening, in a thread of its own: built into one string by scripts/build-hearing.mjs and
 * started by listener.ts. The sound arrives a slice at a time and is not kept.
 */
import type { Bars, Heard, Written } from "./heard.js";
import { giveBack } from "../sound/give-back.js";
import { hear } from "./hear.js";
import { Ear } from "./listen.js";
import { Weighing } from "./loudness.js";

export interface Begin { begin: { rate: number; parts: { name: string; notes?: Written[] }[] } }
export interface Take {
  mix?: Float32Array[];
  /**
   * What goes into the limiter. Where nobody can say, it is the sum of the parts, each of which is then taken at once and
   * from the beginning. Of a pattern each has been through the limiter alone: what a part loses there by itself is not told.
   */
  before?: Float32Array[];
  parts: (Float32Array[] | undefined)[];
}
/** `whole`: there was no time for all of the parts, and nothing is said of any. */
export interface End { end: { bars?: Bars; excerpt?: boolean; whole?: boolean; of?: number } }
export type Answer = "ready" | "taken" | { heard: Heard } | { error: string };

const scope = globalThis as unknown as { onmessage: unknown; postMessage(message: Answer): void };
let [mix, parts]: [Ear | null, { name: string; ear: Ear }[]] = [null, []];
let before: [Weighing, Weighing] | null = null;
let [rate, sum]: [number, Float32Array[] | null] = [0, null];

/** Weighed as the whole is. */
const weigh = (into: [Weighing, Weighing], [left, right = left]: readonly Float32Array[]) => { into[0].push(left!); into[1].push(right!); };

scope.onmessage = ({ data }: { data: Begin | Take | End }) => {
  try {
    if ("begin" in data) {
      ({ rate } = data.begin);
      mix = new Ear(rate);
      parts = data.begin.parts.map(({ name, notes }) => ({ name, ear: new Ear(rate, notes) }));
      [before, sum] = [null, null];
    } else if ("end" in data) {
      const { whole, ...end } = data.end;
      if (!before && sum && !whole) weigh((before = [new Weighing(rate), new Weighing(rate)]), sum);
      const heard = hear({ mix: mix!.done(), ...(before ? { before: [before[0].done(), before[1].done()] } : {}), parts: whole ? [] : parts.map(({ name, ear }) => ({ name, trace: ear.done() })), ...end });
      [mix, parts, before, sum] = [null, [], null, null];
      scope.postMessage({ heard });
    } else {
      if (data.mix) mix!.push(data.mix);
      if (data.before) weigh((before ??= [new Weighing(rate), new Weighing(rate)]), data.before);
      data.parts.forEach((channels, p) => {
        if (!channels) return;
        parts[p]!.ear.push(channels);
        if (before) return;
        if (!sum) sum = [channels[0]!, channels[1] ?? channels[0]!].map((x) => x.slice());
        else sum.forEach((all, c) => { const x = channels[c] ?? channels[0]!; for (let i = 0; i < all.length; i++) all[i]! += x[i] ?? 0; });
      });
      giveBack([...(data.mix ?? []), ...(data.before ?? []), ...data.parts.flatMap((channels) => channels ?? [])]);
      scope.postMessage("taken");
    }
  } catch (error) {
    scope.postMessage({ error: (error as Error).message });
  }
};
scope.postMessage("ready");
