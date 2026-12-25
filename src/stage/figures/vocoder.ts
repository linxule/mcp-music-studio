/**
 * @file Stage figures: the voice that a keyboard makes (GM 54, "Synth Voice"). What is played there are keys, and beside
 * them stands the microphone on its bent neck that one speaks or sings into, as at a vocoder: Roland's VP-550, the "Vocal &
 * Ensemble Keyboard", has a socket for one, and the VP-03, made after the VP-330 of 1979, came with the neck. The keyboard is
 * ours, longer than the VP-550's 49 keys; which side the neck is on, and that it is 45 cm long, is my guess.
 */
import type { Instrument } from "../instruments";
import { part, type Vec3 } from "../solids";
import { bez, revCyl, spin, type Figure } from "./common";
import { pianos, standKeys } from "./piano";
import { bent } from "./voices";

export function vocoder(...size: Parameters<typeof standKeys>): Figure {
  const keys = standKeys(...size), x = 12, y = 1.9, deck = 80;
  // Up, and over to whoever sits in the middle.
  const side: Vec3 = [Math.cos(0.45), -Math.sin(0.45), 0], neck = [[0, 3] as const, ...bez([0, 3], [0, 20], [1, 31], [13, 31], 12)].map(([far, up]): Vec3 => [x - side[1] * far, y + side[0] * far, deck + up]);
  keys.parts.push(
    part("lacquer", revCyl("z", [x, y], 1.3, deck, deck + 4)), part("lacquer", bent(neck, side, 0.55)),
    part("felt", spin(neck.at(-1)!, [-side[1], side[0], 0], [[0, -1], [1.6, -0.8], [2.4, 0.6], [2.5, 2.2], [2.1, 4], [1.2, 5.2], [0, 5.5]])),
  );
  return keys;
}

export const synthVoice: Instrument = { ...pianos.find((p) => p.kind === "keys")!, kind: "vocoder", programs: { 54: [48, 72] }, build: vocoder };
