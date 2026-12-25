/** Whichever of its usual notes somebody plays, nothing hides it from the audience. How small it is there is another matter. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { INSTRUMENTS, keyOf } from "../src/stage/instruments";
import type { Palette } from "../src/stage/ink/ink";
import { INKS } from "../src/stage/ink/mesh";
import { PlainRenderer } from "../src/stage/ink/raster";
import { Scene } from "../src/stage/scene";
import { sub, type Vec3 } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";
import { cornersOf } from "./helpers/corners";

/** Dots across, and up: the instrument fills them. */
const SIZE = 280;
const grey = Object.fromEntries(INKS.map((name) => [name, [0.5, 0.5, 0.5]]));
const PALETTE = { lit: grey, shade: grey, ground: [1, 1, 1], sound: [1, 0, 0], soundShade: [1, 0, 0], hand: [0, 0, 1], shadow: [0, 0, 0], shadowAlpha: 0, board: [0, 0, 0], boardAlpha: 0, heavy: 1 } as unknown as Palette;

let picture: ImageData | null = null;
const canvas = () => ({ width: SIZE, height: SIZE, getContext: () => ({ putImageData: (i: ImageData) => { picture = i; }, clearRect() {}, drawImage() {} }) });
beforeAll(() => { vi.stubGlobal("document", { createElement: canvas }); vi.stubGlobal("ImageData", class { data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }); });
afterAll(() => vi.unstubAllGlobals());

/** Those of the notes of a part that show no red at all to somebody who looks from their seat through a glass: with `others`, or alone, when the camera is nearer. */
function unseen(program: number, notes: readonly number[], others: readonly number[]): number[] {
  const sound = (id: number, voice: number, program: number, pitch: number, at: number): Sound => ({ id, voice, program, pitch, at, hold: 0.8, release: 0.1, gain: 1, fades: 1 });
  const players = playersFrom([...notes.map((pitch, i) => sound(i, 0, program, pitch, i)), ...others.map((program, i) => sound(900 + i, 1 + i, program, 62, 0))]);
  const scene = new Scene(players, 1.8), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1)), seat = scene.seats.find((s) => s.player.id === players[0]!.id)!, { thing } = seat;
  camera.aspect = 1.8;
  const { eye } = shotOf(camera.view(0, false)), hull = cornersOf(seat), at = [0, 1, 2].map((k) => hull.reduce((sum, p) => sum + p[k]!, 0) / hull.length) as unknown as Vec3;
  const shot = { eye, at, lens: Math.max(...hull.map((p) => Math.hypot(...sub(p, at)))) / Math.hypot(...sub(eye, at)) };
  const renderer = new PlainRenderer(canvas() as unknown as HTMLCanvasElement), light = renderer.light.bind(renderer), pose = renderer.pose.bind(renderer);
  renderer.most = SIZE * SIZE; renderer.show([scene.things[thing]!]);
  renderer.light = (at, ...how) => { if (at === thing) light(0, ...how); }; renderer.pose = (at, ...how) => { if (at === thing) pose(0, ...how); };
  return notes.flatMap((pitch, i) => {
    scene.show(renderer, i + 0.4); renderer.draw(shot, PALETTE, [1e6, 0]);
    let red = 0;
    for (let k = 0; k < picture!.data.length; k += 4) if (picture!.data[k]! - picture!.data[k + 1]! > 55) red++;
    return red ? [] : [pitch];
  });
}

describe("every usual note is seen from afar", () => {
  const seen = new Set<string>();
  it.each(INSTRUMENTS.map((i) => [i.kind, i.programs] as const))("%s", (_, programs) => {
    for (const [program, [low, high]] of Object.entries(programs)) {
      const range = Array.from({ length: high - low + 1 }, (_, i) => low + i);
      // Every note there is, and only the white ones: a kalimba is another one then.
      for (const notes of [range, range.filter((p) => ![1, 3, 6, 8, 10].includes(p % 12))]) {
        const what = `${keyOf(playersFrom(notes.map((pitch, id) => ({ id, voice: 0, program: Number(program), pitch, at: id, hold: 1, release: 0.1, gain: 1, fades: 1 })))[0]!)} ${low} ${high}`;
        if (!seen.has(what)) for (const others of [[], [40, 0]]) expect(unseen(Number(program), notes, others), `program ${program}${others.length ? " in a trio" : " alone"}`).toEqual([]);
        seen.add(what);
      }
    }
  });
});
