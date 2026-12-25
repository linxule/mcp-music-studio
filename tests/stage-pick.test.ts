/** A press goes to whoever one sees there. On empty paper it goes to nobody. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { seenAt } from "../src/stage/ink/space";
import { pick } from "../src/stage/pick";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";
import { cornersOf } from "./helpers/corners";

const BANDS: Record<string, number[]> = {
  rock: [29, 27, 16, 65, 33, 128], "harp and strings": [73, 46, 40, 40, 41, 42, 43], "string quartet": [40, 40, 41, 42], quintet: [73, 71, 40, 42, 0],
};
/** The Stage on a page and on a phone (page pixels). */
const PICTURES = [[752, 330], [382, 190]] as const;

/** `alone`: the last of them plays by themselves for so many seconds, and the camera goes up to them. */
const bandOf = (programs: number[], wide: number, alone = 0) => {
  const players = playersFrom(programs.flatMap((program, voice) => [...(voice === programs.length - 1 ? Array.from({ length: alone }, (_, k) => k - alone) : []), 0, 1, 2, 3].map((k): Sound => ({ id: 100 * voice + k + 50, voice, program, pitch: 60 + 3 * Math.abs(k % 4), at: alone + k + voice / 4, hold: 1, release: 0.5, gain: 1, fades: 1 }))));
  const scene = new Scene(players, wide), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1));
  camera.aspect = wide;
  return { scene, camera };
};

describe("a press", () => {
  it.each(Object.entries(BANDS))("%s: goes to somebody who is in the picture, from close by and from afar", (_, programs) => {
    for (const [W, H] of PICTURES) for (const alone of [0, 16]) {
      const wide = W / H, { scene, camera } = bandOf(programs, wide, alone), { seats } = scene, corners = seats.map(cornersOf);
      // Close to each of them; at the band, before it plays and while the camera goes along; and in among them, by hand.
      const views: { close: number | null; t: number; into?: number }[] = [...seats.map((_, close) => ({ close, t: 0 })), ...[-1, 0.5, 1.7, 2.6, 3.4, 8].map((t) => ({ close: null, t })), ...[-0.6, -0.2, 0.2, 0.6].flatMap((into) => [2, 4].map((t) => ({ close: null, t, into })))];
      for (const { close, t, into } of views) {
        camera.go(close);
        camera.tame = false;
        if (into !== undefined) for (let k = 0; k < t; k++) camera.zoom(camera.view(0, false), 1.6, into, -0.2);
        const shot = shotOf(camera.view(t, t >= 0)), there = corners.map((all) => all.some((p) => { const [x, y, far] = seenAt(shot, wide, p); return far > 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1; }));
        let paper = 0;
        for (let i = 0; i < 40; i++) for (let k = 0; k < 20; k++) {
          const x = -0.98 + (1.96 * i) / 39, y = -0.96 + (1.92 * k) / 19, hit = pick(seats, shot, wide, x, y, 6 / H);
          if (!hit) { paper++; continue; }
          expect(there[seats.indexOf(hit.seat)], `${hit.seat.kind}, pressed at ${x.toFixed(2)} ${y.toFixed(2)}, ${close === null ? `from afar at ${t}, ${into}` : `close to the ${seats[close]!.kind}`}, ${W} wide`).toBe(true);
        }
        if (into === undefined) expect(paper, `paper, ${close === null ? `from afar at ${t}, ${into}` : `close to the ${seats[close]!.kind}`}`).toBeGreaterThan(40);
      }
    }
  });
});
