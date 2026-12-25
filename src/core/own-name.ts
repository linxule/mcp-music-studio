/**
 * @file Names for somebody's own sounds: `mine`, or beginning with `my_`.
 *
 * Pure leaf module: zero imports, no Node builtins, no DOM globals.
 */

const OWN = /^(mine|my_\w+)$/i;

/** Whether a sound name is one of the listener's own (`mine` or `my_*`). */
export const isOwnName = (sound: string): boolean => OWN.test(sound);

/** `mine` for the first, then after what it is called: "Kitchen door.wav" is `my_kitchen_door`. */
export function nameFor(title: string, taken: (name: string) => boolean): string {
  if (!taken("mine")) return "mine";
  const stem = title.replace(/\.[a-z0-9]{1,5}$/i, "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24).replace(/_+$/, "") || "sound";
  const name = `my_${stem.replace(/^my_/, "")}`;
  for (let i = 1; ; i++) { const it = i === 1 ? name : `${name}_${i}`; if (!taken(it)) return it; }
}
