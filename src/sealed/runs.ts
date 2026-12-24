/**
 * @file Runs a pattern, and keeps what came of it. This is the half that shares its world with the
 * code of others: on the server that is one of two inside QuickJS (seal.ts), and whatever stands in
 * it may have been changed by the pattern. So nothing is said here. The other half (reads.ts) comes
 * and looks, from a world of its own.
 */
import { evaluateForReading } from "../ears/listen.js";
import type { Trace } from "../lanes/parts.js";
import { createTrace, runTraced, traced, type StrudelTrace } from "../shared/strudel-eval.js";
import type { Hap, Pattern } from "../strudel/notes.js";
import { PLAYS } from "../strudel/piece.js";
import { drawnBy } from "../strudel/run.js";

/** What is there once the code has run. */
export interface Held {
  /** What it threw, when it came to no pattern. */
  error: unknown;
  piece: { cps: number | null; pattern: Pattern } | null;
  words: readonly (readonly [from: number, to: number])[];
  heard: Trace;
  trace: StrudelTrace;
}
/* eslint-disable @typescript-eslint/no-explicit-any -- theirs */
/**
 * How the other half looks at anything of the pattern's. On the way something of the pattern's own may run: a getter,
 * a valueOf, the trap of a Proxy. Whoever calls that hands over a list of his arguments, and that list is of his own
 * world. So the calls are made in here, where the pattern is at home.
 *
 * These were made before any pattern came, and take only steps that no pattern can put something else in the place of:
 * no method of the language is called, but for the one that is held here. The lists they give back are fresh. They are
 * read by number and not gone through, for that would call what the pattern may have changed.
 */
const { keys } = Object;
export const looks = {
  get: (it: any, key: string | number): any => it[key],
  /** The number that it is, or says it is. */
  number: (it: any): number => +it,
  text: (it: any): string => `${it}`,
  length: (list: any): number => +list.length,
  names: (it: any): string[] => keys(it),
  /** `[value, whether it begins there, from, to, context]` */
  hap: (hap: any): readonly [value: unknown, begins: boolean, from: number | null, to: number | null, context: unknown] => {
    const begins = typeof hap.hasOnset !== "function" || !!hap.hasOnset(), whole = begins ? hap.whole : null;
    return whole ? [hap.value, begins, +whole.begin, +hap.endClipped, hap.context] : [hap.value, begins, null, null, null];
  },
  /** What an object says it is, if that is a number: then as text, `1/3`. */
  counted: (it: any): string | null => (typeof it.valueOf === "function" && typeof it.valueOf() === "number" ? `${it}` : null),
};
/* eslint-enable @typescript-eslint/no-explicit-any */
export type Looks = typeof looks;

/** All that the other half may call. It hands in nothing of its own but numbers and names. */
export interface Ways {
  looks: Looks;
  held(): Held | null;
  /** What it plays from one cycle to another, asked as the player asks. `cps`: null for a first look, where Strudel turns errors into silence and logs them. */
  ask(pattern: Pattern, from: number, to: number, cps: number | null): readonly Hap[];
  /** What a silence would play, if it was made with `.hush()`. */
  was(pattern: Pattern): Pattern | undefined;
}

/** One pattern at a time. */
export function running(): Ways & { run(code: string): Promise<void> } {
  let held: Held | null = null, trace = createTrace();
  return {
    looks,
    held: () => held,
    was: (pattern) => held?.heard.was(pattern),
    async run(code) {
      held = null;
      const mine = (trace = createTrace());
      await runTraced(mine, async () => {
        const { piece, error, heard } = await evaluateForReading(code);
        held = { error, piece: piece ? { cps: piece.cps, pattern: piece.pattern } : null, words: piece ? drawnBy(piece).miniLocations : [], heard, trace: mine };
      });
    },
    ask: (pattern, from, to, cps) => traced(trace, () => (cps === null ? pattern.queryArc(from, to, { cyclist: PLAYS }) : pattern.queryArc(from, to, { _cps: cps, cyclist: PLAYS, propagateExceptions: true }))),
  };
}
