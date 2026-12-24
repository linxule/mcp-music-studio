/** @file What a part plays on, where the code says it once and in one word: `.s("gm_flute")`. Then somebody can choose another. */
import type { Code, Edit, Range } from "../lanes";
import { GM_PROGRAM_SOUNDS } from "../shared/gm-sounds";

/** A string in `bare` is as long as it was, and all of `'`. */
const SOUND = /(?<![\w$])(?:s|sound)\s*\(\s*('+)\s*\)/g, BANK = /\s*\.\s*bank\s*\(\s*'+\s*\)/g;
const ONE_WORD = /^\w+(?::\d+)?$/;

/** Where the name of the sound stands in the code of a part, between its quotation marks; null if there is not one place for it. */
export function soundIn({ text, bare }: Code, { from, to }: Range): (Range & { name: string }) | null {
  const [found, more] = bare.slice(from, to).matchAll(SOUND);
  if (!found || more) return null;
  const start = from + found.index + found[0].indexOf("'") + 1, end = start + found[1]!.length - 2, name = text.slice(start, end);
  return ONE_WORD.test(name) ? { from: start, to: end, name } : null;
}

/** What to change in the code for these parts to play on another instrument, by its General MIDI program. Null where the code gives no place for it. */
export function otherSound(code: Code, parts: readonly Range[], program: number): Edit[] | null {
  const insert = GM_PROGRAM_SOUNDS[program], edits: Edit[] = [];
  if (!insert || !parts.length) return null;
  for (const part of parts) {
    const at = soundIn(code, part);
    if (!at) return null;
    edits.push({ from: at.from, to: at.to, insert });
    // A bank is another shelf: the instrument is not on it.
    for (const bank of code.bare.slice(part.from, part.to).matchAll(BANK)) edits.push({ from: part.from + bank.index, to: part.from + bank.index + bank[0].length, insert: "" });
  }
  return edits.sort((a, b) => a.from - b.from);
}

/** Edits of a text that somebody has gone on writing in: the same ones there. Null where they have written in the same place. */
export function carried(edits: readonly Edit[], of: string, now: string): Edit[] | null {
  const least = Math.min(of.length, now.length), by = now.length - of.length;
  let before = 0, after = 0;
  while (before < least && of[before] === now[before]) before++;
  while (after < least - before && of[of.length - 1 - after] === now[now.length - 1 - after]) after++;
  const all = edits.map((edit) => (edit.to <= before ? edit : edit.from >= of.length - after ? { ...edit, from: edit.from + by, to: edit.to + by } : null));
  return all.some((edit) => edit === null) ? null : (all as Edit[]);
}
