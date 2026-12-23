/** @file What a metre as written means. */
import { ratio, type Ratio } from "./ratio.js";

/** `C` and `C|` as the fractions they stand for. */
export const metreOf = (signature: string) => (signature === "C" ? "4/4" : signature === "C|" ? "2/2" : signature);

/** The beat a metre is felt in: a dotted quarter in 6/8, otherwise the note under the line. */
export function beatOf(signature: string): Ratio {
  const [top, bottom] = metreOf(signature).split("/").map(Number);
  return bottom === 8 && top! % 3 === 0 && top! > 3 ? ratio(3, 8) : ratio(1, bottom || 4);
}

/** Quarter notes a minute, for a tempo given in words alone. */
const PACES: Record<string, number> = {
  prestissimo: 210, presto: 184, vivacissimo: 172, vivace: 164, allegretto: 116, "allegro moderato": 120, allegro: 126, animato: 132, agitato: 140,
  "andante moderato": 100, andantino: 88, andante: 80, moderato: 112, adagietto: 74, adagio: 68, larghetto: 60, largo: 40, lento: 50, grave: 32,
  fast: 160, lively: 132, medium: 112, moderate: 112, moderately: 112, slow: 60, slowly: 60,
};

/** "Allegro ma non troppo" is an allegro; where two words fit, the longer says more. */
export function paceIn(words: string): number | undefined {
  const said = ` ${words.toLowerCase().replace(/[^a-z]+/g, " ")} `;
  const name = Object.keys(PACES).filter((k) => said.includes(` ${k} `)).toSorted((a, b) => b.length - a.length)[0];
  return name ? PACES[name] : undefined;
}
