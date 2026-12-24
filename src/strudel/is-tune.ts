/**
 * Does a string in a pattern hold sheet music (ABC) and not mini-notation? It does if it has the line that begins a
 * tune, `X:1`, and further down the key that ends the tune's head. One pass over the text each.
 */
export function isTune(text: string): boolean {
  const from = text.search(/^[ \t]*X:[ \t]*(?:\d+[ \t]*)?\r?$/m);
  return from >= 0 && /^[ \t]*K:/m.test(text.slice(from));
}
