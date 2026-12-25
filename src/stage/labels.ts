/** @file What an instrument is called on its tag. */
import { INSTRUMENTS } from "../music-logic";
import { DRUMS } from "../sound/gm";

const LABELS = new Map<number, string>();
for (const [name, program] of Object.entries(INSTRUMENTS)) if (!LABELS.has(program)) LABELS.set(program, name);

/** Whose last word is not what one would call it. */
const CALLED: Readonly<Record<string, string>> = {
  "electric piano": "Electric Piano", "music box": "Music Box", "tubular bells": "Tubular Bells", "tango accordion": "Bandoneon", "guitar harmonics": "Guitar",
  "voice oohs": "Voice", "orchestra hit": "Orchestra Hit", "brass section": "Brass", "english horn": "English Horn", "pan flute": "Pan Flute", "blown bottle": "Bottles",
  "voice lead": "Lead", "choir pad": "Pad", "tinkle bell": "Bells", "steel drums": "Steel Drums", "taiko drum": "Taiko", "bird tweet": "Bird", "telephone ring": "Telephone",
};

/**
 * A name tag's word: the instrument, not its variety ("Acoustic Grand Piano"
 * → "Piano", "Electric Bass (finger)" → "Bass").
 */
export function shortName(label: string): string {
  const base = label.replace(/\s*\(.*\)$/, "").replace(/(?<=\S)\s+\d+$/, "").trim(), own = CALLED[base.toLowerCase()];
  if (own) return own;
  if (/ensemble|strings/i.test(base)) return "Strings";
  if (/choir|voice/i.test(base)) return "Voices";
  return base.split(/\s+/).at(-1)!;
}

export const labelOf = (program: number) => (program === DRUMS ? "Drums" : LABELS.get(program) ?? `Program ${program}`);
