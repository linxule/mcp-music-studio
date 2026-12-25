/** A bow is a dark stick and white hair beside it, from any distance: down to a dot each, and no line lies over them. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { inSpace } from "../src/stage/hold";
import type { Palette, Rgb } from "../src/stage/ink/ink";
import { INKS } from "../src/stage/ink/mesh";
import { PlainRenderer } from "../src/stage/ink/raster";
import { placed, seenAt, type Pose } from "../src/stage/ink/space";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";

let picture: ImageData;
const canvas = (width: number, height: number) => ({ width, height, getContext: () => ({ putImageData: (i: ImageData) => { picture = i; }, clearRect() {}, drawImage() {} }) });
beforeAll(() => { vi.stubGlobal("document", { createElement: () => canvas(1, 1) }); vi.stubGlobal("ImageData", class { data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }); });
afterAll(() => vi.unstubAllGlobals());

/** A bow's stick is red here, the hair green, and the bow's own lines blue; nothing else has a colour. Lines are heavier on the one side on paper, and on the other in the dark. */
const COLOURS: Record<string, Rgb> = { stick: [1, 0, 0], hair: [0, 1, 0], bow: [0, 0, 1] }, tones = Object.fromEntries(INKS.map((n) => [n, COLOURS[n] ?? [0, 0, 0]]));
const palette = (heavy: number) => ({ lit: tones, shade: tones, ground: [0, 0, 0], sound: [0, 0, 0], soundShade: [0, 0, 0], hand: [0, 0, 0], shadow: [0, 0, 0], shadowAlpha: 0, board: [0, 0, 0], boardAlpha: 0, heavy }) as unknown as Palette;
const LOW: Record<number, number> = { 40: 69, 41: 60, 42: 45, 43: 33 };

/** At sixty places from the frog to the tip of each bow in the picture: how much there is at most of the stick, of the hair and of a line; and `free`, where only the page is behind it, how much it differs from that at most, in dots of a page and not of the finer picture. */
function bows(programs: readonly number[], [W, H]: readonly [number, number], close = false, palettes: readonly Palette[] = [palette(1), palette(-1)]): { who: string; stick: number[]; hair: number[]; line: number[]; free: number[] }[] {
  const players = playersFrom(programs.flatMap((program, voice) => [0, 2].map((k, i): Sound => ({ id: voice * 10 + i, voice, program, pitch: LOW[program]! + k, at: i, hold: 0.95, release: 0.1, gain: 1, fades: 1 }))));
  const scene = new Scene(players, W / H), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1));
  camera.aspect = W / H;
  if (close) camera.go(0);
  const shot = shotOf(camera.view(0.5, false));
  return palettes.flatMap((palette) => {
    const renderer = new PlainRenderer(canvas(W, H) as unknown as HTMLCanvasElement);
    renderer.show(scene.things); scene.show(renderer, 0.5); renderer.draw(shot, palette, [1e6, 0]);
    const { data, width, height } = picture, X = (x: number) => ((x + 1) / 2) * width, Y = (y: number) => ((1 - y) / 2) * height;
    return scene.seats.map((seat) => {
      const { min, max } = seat.figure.parts.find((p) => p.mat === "hair")!.box, from = (renderer.first[seat.thing]![1] + seat.limbs.get("bow")!) * 12, pose = [...renderer.poses.slice(from, from + 12)] as unknown as Pose;
      const at = (u: number) => { const [x, y] = seenAt(shot, W / H, placed(pose, inSpace([min[0] + (max[0] - min[0]) * u, max[1], (min[2] + max[2]) / 2]))); return [X(x), Y(y)] as const; };
      const [a, b] = [at(0.1), at(0.9)], long = Math.hypot(b[0] - a[0], b[1] - a[1]), across = [(a[1] - b[1]) / long, (b[0] - a[0]) / long] as const, cm = (2 * shot.lens * Math.hypot(...shot.eye.map((v, i) => v - seat.heart[i]!))) / height;
      const most: number[][] = [[], [], []], free: number[] = [], ground = palette.ground[1] * 255;
      /** How much ink is on a dot of the page, and how much it differs from what is behind it. */
      const dot = (x: number, y: number) => { let [full, off] = [0, 0]; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) { const o = ((Math.floor(y / 2) * 2 + j) * width + Math.floor(x / 2) * 2 + i) * 4, a = data[o + 3]! / 255; full += a / 4; off += (a * (data[o + 1]! - ground)) / 4; } return [full, Math.abs(off)] as const; };
      for (let i = 0; i <= 60; i++) {
        const [x, y] = at(0.1 + (0.8 * i) / 60), best = [0, 0, 0], wide = Math.max(2, 1 + 1 / cm);
        if (x < 1 || y < 1 || x > width - 2 || y > height - 2) continue;
        for (let s = -wide; s <= wide; s += 0.5) { const o = (Math.round(y + across[1] * s) * width + Math.round(x + across[0] * s)) * 4; for (let k = 0; k < 3; k++) best[k] = Math.max(best[k]!, data[o + k]!); }
        best.forEach((v, k) => most[k]!.push(v));
        const beside = wide + 5;
        if ([-1, 1].every((side) => dot(x + across[0] * side * beside, y + across[1] * side * beside)[0] < 0.02)) free.push(Math.max(...Array.from({ length: 4 * wide + 1 }, (_, k) => dot(x + across[0] * (k / 2 - wide), y + across[1] * (k / 2 - wide))[1])));
      }
      return { who: `${seat.kind}, ${W} wide, ${palette.heavy > 0 ? "light" : "dark"}`, stick: most[0]!, hair: most[1]!, line: most[2]!, free };
    });
  });
}
const share = (all: readonly number[], least: number) => all.filter((v) => v >= least).length / all.length;

describe("a bow, as the audience sees it", () => {
  it.each([["a violin", [40]], ["a viola", [41]], ["a cello", [42]], ["a bass", [43]], ["a quartet", [40, 40, 41, 42]]] as const)("%s: dark stick and white hair all along, on a page and on a phone, on paper and in the dark", (_, programs) => {
    for (const size of [[760, 240], [390, 180]] as const) for (const { who, stick, hair, line } of bows(programs, size)) {
      expect(hair.length, who).toBeGreaterThan(50);
      expect(share(hair, 100), `hair of the ${who}`).toBeGreaterThan(0.85);
      expect(share(stick, 100), `stick of the ${who}`).toBeGreaterThan(0.85);
      // Alone they are nearer, and there the lines begin to come.
      if (programs.length > 1) expect(share(line, 100), `lines on the ${who}`).toBeLessThan(0.05);
    }
  });
  it("of a bass that is plucked nobody sees anything: not a dot of it lies on the floor", () => {
    const players = playersFrom([33, 40].map((pitch, i): Sound => ({ id: i, voice: 0, program: 32, pitch, at: i, hold: 0.95, release: 0.1, gain: 1, fades: 1 })));
    for (const [W, H] of [[858, 460], [390, 180]] as const) {
      const scene = new Scene(players, W / H), camera = new Camera(scene.seats, players, 17), renderer = new PlainRenderer(canvas(W, H) as unknown as HTMLCanvasElement);
      camera.aspect = W / H;
      renderer.show(scene.things); scene.show(renderer, 0.5); renderer.draw(shotOf(camera.view(0.5, false)), palette(1), [1e6, 0]);
      const coloured = [...picture.data].filter((v, i) => i % 4 < 3 && v > 0).length, drawn = [...picture.data].filter((v, i) => i % 4 === 3 && v > 0).length;
      expect(drawn).toBeGreaterThan(1000);
      expect(coloured, `${W} wide`).toBe(0);
    }
  });
  it("from close by the hair has its edge", () => {
    for (const program of [40, 41, 42, 43]) for (const { who, hair, line } of bows([program], [760, 420], true)) {
      expect(hair.length, who).toBeGreaterThan(10);
      expect(share(hair, 200), who).toBeGreaterThan(0.95); expect(share(line, 100), who).toBeGreaterThan(0.9);
    }
  });

  /** The page's own colours, by day and by night, as the player mixes them. */
  async function ours(night: boolean): Promise<Palette> {
    const css = readFileSync("src/marks/marks.css", "utf8"), hex = (c: string) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
    const own = (name: string) => hex(new RegExp(`--${name}: [^;]*light-dark\\((#\\w{6}), (#\\w{6})\\)`).exec(css)![night ? 2 : 1]!);
    const rgb = (c: string): number[] => { const [, name, a, much, b] = /^var\(--(\w+)\)$|^color-mix\(in srgb, (.+) ([\d.]+)%, (.+)\)$/.exec(c)!; return name ? own(name) : rgb(a!).map((v, k) => (v * Number(much) + rgb(b!)[k]! * (100 - Number(much))) / 100); };
    const probe = () => ({ style: { color: "", setProperty() {} }, remove() {} });
    vi.stubGlobal("document", { createElement: probe }); vi.stubGlobal("matchMedia", () => ({ matches: false })); vi.stubGlobal("getComputedStyle", (it: ReturnType<typeof probe>) => ({ color: `rgb(${rgb(it.style.color).join(" ")})` }));
    vi.resetModules();
    const made = (await import("../src/stage/ink/colours")).paletteFor({ appendChild: (it: unknown) => it } as unknown as HTMLElement);
    vi.stubGlobal("document", { createElement: () => canvas(1, 1) });
    return made;
  }
  it("can be told from the page behind it, by day and by night, on a page and on a phone", async () => {
    for (const night of [false, true]) {
      const palette = await ours(night), ground = palette.ground[1] * 255;
      expect(ground > 128).toBe(!night);
      for (const programs of [[40], [40, 40, 41, 42], [40, 40, 41, 42, 43]]) for (const size of [[760, 240], [390, 180]] as const) for (const { who, free } of bows(programs, size, false, [palette])) {
        if (free.length < 10) continue;
        expect(share(free, 90), `${who} of ${programs.length}`).toBeGreaterThan(0.9);
      }
    }
  });
});
