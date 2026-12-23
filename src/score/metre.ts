/** @file What a metre as written means. */
import { ratio, type Ratio } from "./ratio.js";

/** `C` and `C|` as the fractions they stand for. */
export const metreOf = (signature: string) => (signature === "C" ? "4/4" : signature === "C|" ? "2/2" : signature);

/** The beat a metre is felt in: a dotted quarter in 6/8, otherwise the note under the line. */
export function beatOf(signature: string): Ratio {
  const [top, bottom] = metreOf(signature).split("/").map(Number);
  return bottom === 8 && top! % 3 === 0 && top! > 3 ? ratio(3, 8) : ratio(1, bottom || 4);
}
