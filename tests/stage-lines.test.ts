/** Nobody loses their outline, however small they are drawn: twenty players on a phone, with every instrument there is. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { LINE_STRIDE, type Mesh } from "../src/stage/ink/mesh";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";

/** The Stage in a chat on a phone (page pixels). */
const [W, H] = [382, 177];

/** Over how much of an instrument's length the first `n` of its lines reach. */
function reach(mesh: Mesh, n: number): number {
  const v = new DataView(mesh.line), long = (n: number) => [0, 4, 8].map((axis) => {
    let [low, high] = [Infinity, -Infinity];
    for (let k = 0; k < n; k++) for (const end of [0, 12]) { const x = v.getFloat32(k * LINE_STRIDE + end + axis, true); low = Math.min(low, x); high = Math.max(high, x); }
    return Math.max(0, high - low);
  });
  const all = long(mesh.lines), longest = all.indexOf(Math.max(...all));
  return long(n)[longest]! / all[longest]!;
}

describe("a band of twenty on a phone", () => {
  it("everybody in it has an outline from one end to the other", () => {
    const seen = new Set<number>();
    for (let first = 0; first <= 128; first += 20) {
      const programs = Array.from({ length: 20 }, (_, i) => (first + i) % 129);
      const players = playersFrom(programs.flatMap((program, voice) => [60, 72].map((pitch, i): Sound => ({ id: 2 * voice + i, voice, program, pitch, at: i, hold: 1, release: 0.5, gain: 1, fades: 1 }))));
      const scene = new Scene(players, W / H), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1));
      camera.aspect = W / H;
      // As far as one can go away, and what the renderers make of it (src/stage/ink/ink.ts).
      const shot = shotOf(camera.view(0, false));
      expect(scene.seats.length).toBeGreaterThan(9);
      for (const seat of scene.seats) {
        const at = seat.place, cm = ((2 * shot.lens) / H) * (Math.hypot(shot.eye[0] - at[3]!, shot.eye[1] - at[7]!, shot.eye[2] - at[11]!) - 100);
        expect(cm).toBeGreaterThan(1);
        // A cello's spike and a saxophone's mouthpiece may go.
        expect(reach(seat.mesh, seat.mesh.worth(cm).lines), `program ${seat.player.program}, where a pixel is ${cm.toFixed(1)} cm`).toBeGreaterThan(0.75);
        seen.add(seat.player.program);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });
});
