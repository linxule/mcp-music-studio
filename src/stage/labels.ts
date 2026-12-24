/** @file What an instrument is called on its tag. */
import { INSTRUMENTS } from "../music-logic";
import { DRUMS } from "../sound/gm";

const LABELS = new Map<number, string>();
for (const [name, program] of Object.entries(INSTRUMENTS)) if (!LABELS.has(program)) LABELS.set(program, name);

/**
 * A name tag's word: the instrument, not its variety ("Acoustic Grand Piano"
 * → "Piano", "Electric Bass (finger)" → "Bass").
 */
export function shortName(label: string): string {
  const base = label.replace(/\s*\(.*\)$/, "").trim();
  if (/ensemble|strings/i.test(base)) return "Strings";
  if (/choir|voice/i.test(base)) return "Voices";
  const words = base.split(/\s+/);
  const last = words[words.length - 1];
  return /^\d+$/.test(last) && words.length > 1 ? words[words.length - 2] : last;
}

export const labelOf = (program: number) => (program === DRUMS ? "Drums" : LABELS.get(program) ?? `Program ${program}`);
