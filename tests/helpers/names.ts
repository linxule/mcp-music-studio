/** Every function and method that a pattern can call in our player, without those that the reference tells of. */
import * as core from "@strudel/core";
import reference from "../../src/shared/data/strudel-reference.json";
import { evalStrudel, worldOf } from "../../src/shared/strudel-eval";

/** What src/strudel/run.ts adds for each run. */
const OF_THE_PLAYER = ["all", "setcps", "setCps", "setCpm"];
const OF_THE_LANGUAGE = Object.getOwnPropertyNames(globalThis).filter((name) => /^(?:(?:de|en)codeURI|eval$|(?:un)?escape$|is[FN]|parse[FI])/.test(name));

export async function strudelNames(): Promise<string[]> {
  const told = new Set((reference.entries as { name: string; also?: string[] }[]).flatMap((e) => [e.name, ...(e.also ?? [])]));
  // Running something puts the numbered parts on the pattern: `.d1`, `.p1`.
  await evalStrudel('s("bd")');
  const scope = worldOf((core as any).strudelScope).scope, all = [...OF_THE_PLAYER, ...OF_THE_LANGUAGE, ...Object.keys(scope).filter((name) => typeof scope[name] === "function"), ...Object.getOwnPropertyNames((core as any).Pattern.prototype)];
  return [...new Set(all)].filter((name) => /^[a-z]\w+$/.test(name) && !told.has(name)).sort();
}
