/**
 * @file Text that is not ours on its way to a model: what a pattern calls its sounds, what it throws,
 * the title of a score, what a player reports. A model takes our answers for facts, so nobody else may
 * speak in them: theirs is one line, short, and in quotes. And however
 * much there is of it, an answer has an end.
 */

/** Control characters, line and paragraph separators, and what is not seen: zero width, direction marks, tags. */
// eslint-disable-next-line no-control-regex, no-misleading-character-class
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/gu;
/** What cannot be a word of a sentence: a number, a chord, a degree of the scale. */
const MUSICAL = /^(?:-?\d{1,6}(?:\.\d{1,6})?|[b#]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)[\d^+#b°øo]{0,6}|[A-Ga-g][b#]{0,2}(?:maj|min|dim|aug|sus|add|alt|omit|m|M|h|\^|[-+#b°ø()]|\d)*(?:\/[A-G][b#]?)?)$/;

const cut = (text: string, most: number) => { const all = [...text]; return all.length > most ? `${all.slice(0, most - 1).join("").trimEnd()}…` : text; };

/** One line and no longer than `most`, for a sentence that names it as theirs, or a message with words of ours before it. */
export function oneLine(text: unknown, most = 200): string {
  // Whoever hands over a megabyte does not have all of it cleaned.
  return cut(String(text ?? "").slice(0, most * 8).replace(UNSEEN, " ").replace(/\s+/g, " ").trim(), most);
}

/** In quotes that nothing in it can close. */
export const quoted = (text: unknown, most = 200): string => `"${oneLine(text, most).replaceAll('"', "'")}"`;

/** The same, but a number or a chord needs no quotes. A plain word does: several in a row would make a sentence. */
export function theirs(text: unknown, most = 60): string {
  const said = oneLine(text, most);
  return MUSICAL.test(said) ? said : quoted(said, most);
}

/** What went wrong. `ours`: we say so, and the message is our own; else it is whatever the code threw. */
export interface Wrong { message: string; ours?: boolean }
export const thrown = ({ message, ours }: Wrong, most = 300): string => (ours === true ? message : quoted(message, most));

/**
 * The door for sentences that have something of a pattern's in them: `say`, and nothing else makes a `Said`.
 * A bare string does not fit through it, the compiler sees to that. What is ours is written out in the sentence
 * or marked with `ours`; what is theirs goes through `foreign`, and then it is in quotes. A finished text is
 * never taken apart again: a name that is cut after it was quoted has lost its end.
 */
export class Said { constructor(readonly text: string) {} toString(): string { return this.text; } }
/** Ours: a word from a table of ours, a sound that the player has. */
export const ours = (text: string): Said => new Said(text);
export const foreign = (text: unknown, most?: number): Said => new Said(theirs(text, most));
/** Beyond this a number says nothing, and comes from nobody who meant it. */
const MOST = 1e6;
const numeral = (x: number): string => (Number.isNaN(x) ? "no number" : Math.abs(x) >= MOST ? `${x < 0 ? "minus " : ""}a million or more` : String(x));
/** Whatever is written out in the code has a type of its own; `string` alone may be anything. */
type Written<T> = T extends Said | number ? T : string extends T ? never : T;
export function say<const T extends readonly (Said | number | string)[]>(parts: TemplateStringsArray, ...given: { [K in keyof T]: Written<T[K]> }): Said {
  return new Said(parts.map((part, i) => (i ? (typeof given[i - 1] === "number" ? numeral(given[i - 1] as number) : String(given[i - 1])) : "") + part).join(""));
}
/** `a, b and c`. */
export const both = (all: readonly Said[]): Said => new Said(all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0]?.text ?? "");
export const joined = (all: readonly Said[], by: "" | ", " | "; " | " " | " | " | " and another called "): Said => new Said(all.map(String).filter(Boolean).join(by));

/** So many of them, and how many more there are. */
export function several(names: readonly string[], most = 8): string {
  return names.length > most ? `${names.slice(0, most - 1).join(", ")} and ${names.length - most + 1} more` : names.join(", ");
}

/** What was sent and could not be used, each in quotes. */
export const listed = (texts: readonly string[], most = 8, each = 40): string => several(texts.map((text) => quoted(text, each)), most);

/** An answer that ends, at the end of a line of it. */
export function held(answer: string, most: number): string {
  if (answer.length <= most) return answer;
  const end = answer.lastIndexOf("\n", most - 40);
  return `${answer.slice(0, end > 0 ? end : most - 40)}\n(The rest is left out: too long.)`;
}
