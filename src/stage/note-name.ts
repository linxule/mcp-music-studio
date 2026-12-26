/** @file Pure pitch-to-name helpers shared by the Stage UI and figure builders without pulling geometry. */
const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
/** So many fifths up from C each black key is, as a sharp: F♯, C♯, G♯, D♯, A♯. */
const SHARP: Record<number, number> = { 6: 6, 1: 7, 8: 8, 3: 9, 10: 10 };
/** From so many sharps or flats on, a white key belongs to the scale under the name of the one beside it; a C that is called B♯ is counted an octave lower. */
const BESIDE: Record<number, readonly [number, string, number]> = {
  5: [6, "E♯", 0],
  0: [7, "B♯", -1],
  11: [-6, "C♭", 1],
  4: [-7, "F♭", 0],
};
/** `fifths`: the key of the piece, sharps or (below zero) flats. In C one says F♯, C♯ and G♯, but B♭ and E♭. */
export function noteName(p: number, fifths = NaN): string {
  const pc = ((p % 12) + 12) % 12;
  const flat = (SHARP[pc] ?? -Infinity) > fifths + 8;
  const [from, name, up] = BESIDE[pc] ?? [NaN, "", 0];
  if (fifths / from >= 1) return `${name}${Math.floor(p / 12) - 1 + up}`;
  return `${flat ? `${NAMES[pc + 1]}♭` : NAMES[pc]}${Math.floor(p / 12) - 1}`;
}
