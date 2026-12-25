// The note and the staff that it strikes, in numbers. The tile is 100 by 100. field.mjs looks for the first line's middle, width and depth itself.
import { field } from "./field.mjs";
const L = { gap: 1, power: 1, under: [0, 125.5], edge: [-56, 99], lean: 0.3, lines: 4, more: 1, thick: [0.5, 0.52], cx: 48, cy: 45, rx: 28, ry: 18, tilt: 24 }, { best } = field(L);
const N = { cx: 46, cy: 61, rx: 34, ry: 27, tilt: 38, stem: 20 }, c = Math.cos(N.tilt * Math.PI / 180), s = Math.sin(N.tilt * Math.PI / 180), wide = Math.hypot(N.rx * c, N.ry * s);
// Where the stem's left edge meets the head.
const left = N.cx + wide - N.stem, dx = left - N.cx, A = (s / N.rx) ** 2 + (c / N.ry) ** 2, B = -2 * dx * c * s * (1 / N.rx ** 2 - 1 / N.ry ** 2), C = (dx * c / N.rx) ** 2 + (dx * s / N.ry) ** 2 - 1, corner = [left, N.cy + (-B - Math.sqrt(B * B - 4 * A * C)) / (2 * A)];
export const shape = { corner, turn: 8, ...N, right: N.cx + wide, foot: N.cy - ((N.rx ** 2 - N.ry ** 2) * s * c) / wide, line: { ...L, ...best } };
