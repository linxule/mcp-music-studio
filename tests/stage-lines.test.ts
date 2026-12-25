/** Nobody loses their outline, however small they are drawn: twenty players on a phone, with every instrument there is. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { LINE_STRIDE, type Mesh } from "../src/stage/ink/mesh";
import { INSTRUMENTS } from "../src/stage/instruments";
import { Scene } from "../src/stage/scene";
import { add, cross, sub, type Vec3 } from "../src/stage/solids";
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

/** The lines a mesh has: of which part, and from where to where. The first `n` of them are the ones that stay. */
const edgeOf = (part: number, a: readonly number[], b: readonly number[]) => `${part} ${[a, b].map((p) => p.map((x) => (x + 0).toFixed(2)).join()).sort().join(" ")}`;
function edges(mesh: Mesh): string[] {
  const v = new DataView(mesh.line), at = (o: number) => [0, 4, 8].map((axis) => v.getFloat32(o + axis, true));
  return Array.from({ length: mesh.lines }, (_, k) => edgeOf(v.getUint16(k * LINE_STRIDE + 32, true), at(k * LINE_STRIDE), at(k * LINE_STRIDE + 12)));
}

describe("a board", () => {
  it("keeps the line round it, however thin it is and from however far away", () => {
    const bare: string[] = []; let boards = 0;
    for (const { kind, programs } of INSTRUMENTS) for (const [program, range] of Object.entries(programs)) {
      const scene = new Scene(playersFrom(range.map((pitch, id): Sound => ({ id, voice: 0, program: Number(program), pitch, at: id, hold: 1, release: 0.1, gain: 1, fades: 1 }))), W / H);
      for (const { mesh } of scene.things) {
        const all = edges(mesh), has = new Set(all), stays = new Set(all.slice(0, mesh.worth(2.4).lines));
        mesh.parts.forEach((part, k) => part.faces.forEach((f) => {
          const sides = f.pts.map((a, i) => { const b = f.pts[(i + 1) % f.pts.length]!, flip = ([x, y, z]: Vec3) => [x, -y, z]; return { long: Math.hypot(...sub(b, a)), edge: edgeOf(k, flip(a), flip(b)) }; });
          const long = (of: typeof sides) => of.reduce((sum, s) => sum + s.long, 0), twice = f.pts.slice(1, -1).reduce((sum, p, i) => add(sum, cross(sub(p, f.pts[0]!), sub(f.pts[i + 2]!, f.pts[0]!))), [0, 0, 0] as Vec3);
          // What is flat and about as wide as a hand.
          if (f.strip || Math.hypot(...twice) / long(sides) < 8) return;
          const drawn = sides.filter((s) => has.has(s.edge)), gone = long(drawn.filter((s) => !stays.has(s.edge)));
          boards++;
          if (gone > 0.4 * long(drawn)) bare.push(`${kind} ${program}: ${part.mat} ${part.box.max.map((m, i) => Math.round(m - part.box.min[i]!)).join(" x ")}`);
        }));
      }
    }
    expect(boards).toBeGreaterThan(500);
    expect([...new Set(bare)]).toEqual([]);
  });
});
