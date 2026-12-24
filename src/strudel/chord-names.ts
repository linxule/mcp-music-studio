/**
 * @file The names of the chords that a pattern plays. `chord("<C^7 Am7>").voicing()` makes notes
 * of them and forgets what they were; with this around `voicing`, each note still knows.
 */
import type { Hap, Pattern } from "./notes.js";

export const CHORD = "studioChord";

type Marked = Hap & { setContext(context: object): Hap };
/** What a note of the voicing was when it was made. */
export const VOICED = "studioVoiced";

/** For the engine's `methods`: `{ voicing: keepChords }`. */
export const keepChords = (voicing: (...args: unknown[]) => Pattern) =>
  function (this: Pattern, ...args: unknown[]): Pattern {
    const voiced: Pattern = voicing.apply(this.withHap((hap: Marked) => {
      const name = typeof hap.value === "string" ? hap.value : (hap.value as { chord?: unknown } | null)?.chord;
      return typeof name === "string" ? hap.setContext({ ...hap.context, [CHORD]: name }) : hap;
    }), args);
    return voiced.withHap((hap: Marked) => (hap.context as Record<string, unknown>)?.[CHORD] === undefined ? hap : hap.setContext({ ...hap.context, [VOICED]: (hap.value as { note?: unknown } | null)?.note ?? hap.value }));
  };

/** What a note knows of its chord, to take along where its context cannot go; and back. */
export const chordIn = (context: Readonly<Record<string, unknown>>): [name: string, was: string | number] | null =>
  typeof context[CHORD] === "string" ? [context[CHORD], typeof context[VOICED] === "number" ? context[VOICED] : String(context[VOICED])] : null;
export const withChord = ([name, was]: [string, string | number]): Record<string, unknown> => ({ [CHORD]: name, [VOICED]: was });

const WORDS: Record<string, string> = { "^": "maj", "-": "m", o: "dim", h: "m7b5", "+": "aug" };
/** As it is written over a staff: `Cmaj7` for Strudel's `C^7`, `Bm7b5` for `Bh7`. */
const read = (context: Readonly<Record<string, unknown>>) => {
  const [, root, quality, bass] = /^([A-G][b#]?)([^/]*)(?:\/([A-G][b#]?))?/.exec(String(context[CHORD] ?? "")) ?? [];
  return root ? { root, quality: quality!.replace(/h7?/, "h").replace(/\^|^-|^o|h|\+/g, (sign) => WORDS[sign]!), bass } : null;
};

const STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }, NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const mod = (n: number) => ((n % 12) + 12) % 12;
/** 61 for "c#4", also without its octave; NaN for what is no note. */
const midi = (note: unknown): number => {
  if (typeof note === "number") return note;
  const [, letter, signs = "", octave = "3"] = /^([a-g])([#bsf]*)(-?\d+)?$/i.exec(String(note)) ?? [];
  return letter ? STEPS[letter.toLowerCase()]! + [...signs].reduce((n, sign) => n + (/[#s]/.test(sign) ? 1 : -1), 0) + 12 * (Number(octave) + 1) : NaN;
};

/**
 * The chord that these notes were voiced from, as it sounds: moved with them, if they have all been moved alike
 * since, by `.transpose(1)` or `.add(note(3))`. Null when they were not, for then they are no longer that chord.
 */
export function chordOf(notes: readonly { context: Readonly<Record<string, unknown>>; pitch: number | null }[], spell: (chroma: number) => string | undefined = () => undefined): string | null {
  const of = notes.filter((n) => n.context[CHORD] !== undefined), chord = of[0] && read(of[0].context);
  if (!chord || of.some((n) => n.context[CHORD] !== of[0]!.context[CHORD])) return null;
  const moved = new Set(of.map((n) => (n.pitch === null ? 0 : mod(n.pitch - midi(n.context[VOICED])))));
  const by = [...moved][0]!;
  if (moved.size > 1 || !Number.isInteger(by)) return null;
  const named = (note: string) => { const at = mod(midi(note) + by); return by ? spell(at) ?? NAMES[at]! : note; };
  return `${named(chord.root)}${chord.quality}${chord.bass ? `/${named(chord.bass)}` : ""}`;
}
