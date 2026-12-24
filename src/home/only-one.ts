/** Whatever plays on the page stops when something else begins. */
let playing: (() => void) | null = null;
/** `stop` begins to play, and is called when it has to give way. */
export function begins(stop: () => void): void {
  if (playing !== stop) playing?.();
  playing = stop;
}
