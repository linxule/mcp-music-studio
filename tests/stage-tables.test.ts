/** Every moving part finds its own place on the chip, however many there are: what the shader looks up is what was put there. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { InkRenderer, type Palette, type Thing } from "../src/stage/ink/ink";
import { INKS, meshOf } from "../src/stage/ink/mesh";
import { moved } from "../src/stage/ink/space";
import { Scene } from "../src/stage/scene";
import { box, part } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";

const grey = Object.fromEntries(INKS.map((name) => [name, [0.5, 0.5, 0.5]]));
const PALETTE = { lit: grey, shade: grey, ground: [1, 1, 1], sound: [1, 0, 0], soundShade: [1, 0, 0], hand: [0, 0, 1], shadow: [0, 0, 0], shadowAlpha: 0, board: [0, 0, 0], boardAlpha: 0, heavy: 1 } as unknown as Palette;

/** A chip that keeps what it is given, and looks it up as COMMON in ink.ts does. */
function chip() {
  const tables: { wide: number; high: number; data: Float32Array }[] = [], firsts: [number, number][] = [];
  const gl = new Proxy({} as Record<string, unknown>, { get: (_, name: string) => {
    if (/^[A-Z][A-Z0-9_]*$/.test(name)) return name;
    if (name === "getParameter") return () => "a chip";
    if (name === "getExtension") return () => null;
    if (name === "texImage2D") return (...a: unknown[]) => { if (a[2] === "RGBA32F") tables.push({ wide: a[3] as number, high: a[4] as number, data: a[8] as Float32Array }); };
    if (name === "uniform2i") return (_: unknown, part: number, pose: number) => firsts.push([part, pose]);
    return () => ({});
  } });
  const cell = (t: (typeof tables)[number], i: number) => { const x = i % t.wide, y = Math.floor(i / t.wide); if (x < 0 || y >= t.high) throw new Error(`nothing at ${i}`); return [...t.data.subarray((y * t.wide + x) * 4, (y * t.wide + x) * 4 + 4)]; };
  return { canvas: { width: 300, height: 200, getContext: () => gl } as unknown as HTMLCanvasElement, tables, firsts, state: (thing: number, part: number) => cell(tables[0]!, (firsts[thing]![0] + part) * 2), pose: (thing: number, k: number) => [0, 1, 2].flatMap((row) => cell(tables[1]!, (firsts[thing]![1] + k) * 3 + row)) };
}

function check(things: readonly Thing[]): void {
  const it = chip(), renderer = new InkRenderer(it.canvas);
  renderer.show(things, [[0, 0, 0], [100, 100, 100]]);
  const where = (thing: number, k: number) => moved(thing + 1, k + 1, 0.5);
  things.forEach((t, i) => { t.poses.forEach((_, k) => renderer.pose(i, k, where(i, k))); t.mesh.parts.forEach((_, p) => renderer.light(i, p, (p % 7) / 8, (i % 5) / 8)); });
  renderer.draw({ eye: [0, -400, 100], at: [0, 0, 50], lens: 0.3 } as never, PALETTE, [1000, 0]);
  expect(it.tables).toHaveLength(2);
  for (const t of it.tables) { expect(t.wide).toBeLessThanOrEqual(2048); expect(t.data).toHaveLength(t.wide * t.high * 4); }
  const lost = things.flatMap((t, i) => t.mesh.parts.flatMap((_, p) => {
    const [k, sounds, hand] = it.state(i, p), at = where(i, t.of(p)), found = it.pose(i, k!);
    return k === t.of(p) && sounds === (p % 7) / 8 && hand === (i % 5) / 8 && found.every((v, n) => v === Math.fround(at[n]!)) ? [] : [`thing ${i}, part ${p}`];
  }));
  expect(lost).toEqual([]);
}

describe("the tables of the chip", () => {
  it("hold every figure there is, twenty at a time", () => {
    for (let first = 0; first <= 128; first += 20) check(new Scene(playersFrom(Array.from({ length: 20 }, (_, voice): Sound => ({ id: voice, voice, program: (first + voice) % 129, pitch: 60, at: 0, hold: 1, release: 0.5, gain: 1, fades: 1 }))), 2).things);
  });
  it("and things with more moving parts than any of them, side by side", () => {
    const many = (n: number): Thing => { const mesh = meshOf(Array.from({ length: n }, (_, i) => part("wood", box(i, 0, 0, i + 0.5, 1, 1)))); return { mesh, poses: Array.from({ length: n }, () => moved(0, 0, 0)), of: (p) => p }; };
    check([many(3), many(300), many(2), many(5000), many(1)]);
  });
});
