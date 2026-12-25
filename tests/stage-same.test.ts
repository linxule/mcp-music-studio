/** Less work, the same picture: what is only told when it changes, what is left out because nobody sees it, and what is made in portions make no difference. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import type { Palette, Renderer } from "../src/stage/ink/ink";
import { FILL_STRIDE, INKS, meshOf, type Mesh } from "../src/stage/ink/mesh";
import { PlainRenderer } from "../src/stage/ink/raster";
import type { Shot } from "../src/stage/ink/space";
import { STILL } from "../src/stage/ink/space";
import type { Thing } from "../src/stage/ink/tables";
import { Scene } from "../src/stage/scene";
import { part, plate } from "../src/stage/solids";
import { playersFrom, type Player } from "../src/stage/stage-model";

const PROGRAMS = Array.from({ length: 129 }, (_, program) => program);
const playing = (...programs: number[]): Player[] => playersFrom(programs.flatMap((program, voice) => [60, 64, 67, 62, 72, 50].map((pitch, i): Sound => ({ id: 6 * voice + i, voice, program, pitch, at: [0, 0, 0.5, 1, 1.6, 2.5][i]!, hold: [0.9, 0.4, 0.4, 0.5, 0.8, 1][i]!, release: 0.2, gain: 1, fades: 1 }))));

/** What somebody who draws knows by now. */
class Notebook implements Renderer {
  dpr = 1; foot = 0; readonly known = new Map<string, readonly number[]>(); told = 0;
  show(): void {} draw(): void {} free(): void {}
  pose(thing: number, k: number, pose: readonly number[]): void { this.told++; this.known.set(`pose ${thing} ${k}`, [...pose]); }
  light(thing: number, part: number, sounds: number, hand = 0, swing = 0, stop = 1): void { this.told++; this.known.set(`part ${thing} ${part}`, [sounds, hand, swing, stop]); }
}

describe("whoever is told only what changes", () => {
  it("knows at every moment what somebody knows who is told everything, whoever plays", () => {
    const wrong: string[] = []; let [little, everything] = [0, 0];
    for (let first = 0; first < 129; first += 6) {
      const programs = PROGRAMS.slice(first, first + 6), players = playing(...programs), [one, other] = [new Scene(players, 2.5), new Scene(players, 2.5)] as const, book = new Notebook();
      // On, back, far away, before the music, with a hand on the keys, calmly, with somebody silenced and heard again, and with somebody's part taken over.
      const hands = (player: string) => new Map(one.seats.filter((s) => s.player.id === player).flatMap((s) => s.figure.light([60])).map((key) => [key, 0.7] as const));
      const moments: { t: number; dark?: boolean; hands?: boolean; calm?: boolean; hush?: boolean; yours?: string }[] = [
        { t: 0, dark: true }, { t: 0 }, { t: 0.1 }, { t: 0.45 }, { t: 0.55 }, { t: 0.95, hands: true }, { t: 1.02, hands: true }, { t: 1.1 }, { t: 1.3, calm: true }, { t: 1.65, calm: true }, { t: 1.7 },
        { t: 1.8, hush: true }, { t: 2.2 }, { t: 2.6 }, { t: 2.7, hush: false }, { t: 2.9 }, { t: 9 }, { t: 0.02, yours: players[0]!.id }, { t: 0.5 }, { t: 0, dark: true }, { t: 2.55 }];
      for (const { t, dark, hands: pressed, calm, hush, yours } of moments) {
        const all = new Notebook();
        for (const scene of [one, other]) {
          if (hush !== undefined) scene.hush(scene.seats[0]!, hush, t);
          scene.show(scene === one ? book : all, t, dark, pressed ? hands : undefined, calm, yours ?? null);
        }
        everything += all.told;
        for (const [what, how] of all.known) if (!book.known.get(what)?.every((v, i) => Object.is(v, how[i]) || v === how[i])) wrong.push(`programs ${programs.join(" ")} at ${t}: ${what}`);
      }
      little += book.told;
    }
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(little).toBeLessThan(everything / 5);
  });
});

/** Dots, and not a canvas. */
let picture: ImageData;
const canvas = (width: number, height: number) => ({ width, height, getContext: () => ({ putImageData: (i: ImageData) => { picture = i; }, clearRect() {}, drawImage() {} }) });
beforeAll(() => { vi.stubGlobal("document", { createElement: () => canvas(1, 1) }); vi.stubGlobal("ImageData", class { data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }); });
afterAll(() => vi.unstubAllGlobals());
const tones = (v: number) => Object.fromEntries(INKS.map((name, i) => [name, [v, i / 20, 0.5]])) as unknown as Palette["lit"];
const PALETTE: Palette = { lit: tones(0.9), shade: tones(0.4), ground: [1, 1, 1], sound: [1, 0, 0], soundShade: [0.8, 0, 0], hand: [0, 0, 1], shadow: [0, 0, 0], shadowAlpha: 0.2, board: [0, 0, 0], boardAlpha: 0.1, heavy: 1 };
function drawn(things: readonly Thing[], shot: Shot, light: (r: PlainRenderer) => void = () => {}): Uint32Array {
  const renderer = new PlainRenderer(canvas(300, 160) as unknown as HTMLCanvasElement);
  renderer.show(things); light(renderer); renderer.draw(shot, PALETTE, [1e6, 0]);
  return new Uint32Array(picture.data.buffer);
}
const differ = (a: Uint32Array, b: Uint32Array) => a.reduce((n, v, i) => n + Number(v !== b[i]), 0), inked = (a: Uint32Array) => a.reduce((n, v) => n + Number(v >>> 24 > 0), 0);

describe("without a chip", () => {
  it("what turns away on a closed solid is left out, and nobody sees it: every figure, from three sides", () => {
    /** The same, as if none of it were closed. */
    const open = (mesh: Mesh): Mesh => { const fill = mesh.fill.slice(0), bytes = new Uint8Array(fill); for (let i = FILL_STRIDE - 1; i < bytes.length; i += FILL_STRIDE) bytes[i] = 0; return { ...mesh, fill }; };
    const wrong: string[] = [], seen = new Set<string>(); let [closed, all] = [0, 0];
    for (const program of PROGRAMS) {
      const players = playing(program), scene = new Scene(players, 300 / 160), camera = new Camera(scene.seats, players), { key, mesh } = scene.seats[0]!;
      if (seen.has(key)) continue;
      seen.add(key); camera.aspect = 300 / 160;
      const bytes = new Uint8Array(mesh.fill); for (const i of mesh.index) closed += bytes[i * FILL_STRIDE + FILL_STRIDE - 1]!; all += mesh.index.length;
      for (const [round, down] of [[0, 17], [170, 5], [70, 60]] as const) {
        const shot = shotOf(camera.home({ round, down })), light = (r: PlainRenderer) => scene.show(r, 0.6), a = drawn(scene.things, shot, light), b = drawn(scene.things.map((t) => ({ ...t, mesh: open(t.mesh) })), shot, light);
        // Along an edge the one or the other of two triangles has a dot.
        if (differ(a, b) > 0.002 * inked(b)) wrong.push(`program ${program} from ${round}, ${down}: ${differ(a, b)} of ${inked(b)} dots`);
      }
    }
    expect(wrong).toEqual([]);
    expect(closed / all).toBeGreaterThan(0.5);
  }, 120_000);

  it("a wall that begins behind the eye is seen as far as it goes, however it is cut", () => {
    const wall = (pieces: number): Thing[] => [{ mesh: meshOf([part("wood", Array.from({ length: pieces }, (_, i) => { const [a, b] = [i, i + 1].map((k) => -400 + (800 * k) / pieces) as [number, number]; return plate([[a, 4, 0], [b, 4, 0], [b, 4, 60], [a, 4, 60]], [0, 1, 0]); }).flat())]), poses: [STILL], of: () => 0 }];
    // Along it, close beside it: with its lines they would differ, as every piece has an outline.
    const bare = (things: Thing[]) => things.map((t) => ({ ...t, mesh: { ...t.mesh, worth: (cm: number) => ({ ...t.mesh.worth(cm), lines: 0 }) } }));
    for (const [eye, at] of [[[0, -14, 70], [200, 10, 40]], [[100, -9, 30], [300, 0, 30]], [[-380, -40, 75], [0, 0, 30]]] as const) {
      const shot = { eye, at, lens: 0.5 }, [whole, cut] = [drawn(bare(wall(1)), shot), drawn(bare(wall(100)), shot)];
      expect(inked(whole)).toBeGreaterThan(5000);
      expect(differ(whole, cut)).toBeLessThan(0.02 * inked(whole));
    }
  });
});
