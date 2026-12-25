/** What sounds stays red, however small it is drawn: its own lines do not cover it. Every instrument there is, in a trio on a phone. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import type { Palette, Renderer } from "../src/stage/ink/ink";
import { INKS, type Mesh } from "../src/stage/ink/mesh";
import { PlainRenderer } from "../src/stage/ink/raster";
import { INSTRUMENTS, keyOf } from "../src/stage/instruments";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";

/** The Stage of a trio in a chat on a phone (page pixels). */
const [W, H] = [356, 196];
const all = <T,>(v: T) => Object.fromEntries(INKS.map((name) => [name, v])) as Record<(typeof INKS)[number], T>;
/** Grey is all that is silent. */
const PALETTE: Palette = { lit: { ...all([0.2, 0.2, 0.2] as const), paper: [1, 1, 1], open: [0.9, 0.9, 0.9] }, shade: all([0.5, 0.5, 0.5] as const), ground: [1, 1, 1], sound: [0.85, 0.25, 0.1], soundShade: [0.71, 0.21, 0.08], hand: [0.5, 0.5, 0.5], shadow: [0, 0, 0], shadowAlpha: 0.1, board: [0, 0, 0], boardAlpha: 0.1, heavy: 1 } as unknown as Palette;

/** Everybody, each with notes of their own. */
const EVERYBODY = INSTRUMENTS.flatMap(({ kind, programs }) => Object.entries(programs).map(([program, notes]) => ({ kind, program: Number(program), notes })));

let picture: ImageData | null = null;
const canvas = () => ({ width: W, height: H, getContext: () => ({ createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }), putImageData: (i: ImageData) => { picture = i; }, clearRect() {}, drawImage() {} }) });
beforeAll(() => { vi.stubGlobal("document", { createElement: canvas }); vi.stubGlobal("ImageData", class { data; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }); });
afterAll(() => vi.unstubAllGlobals());

/** How many dots of the picture are red, where only what the first player presses, blows or strikes sounds: with its lines, and without any. */
function reds(program: number, notes: readonly number[]): { inked: number; bare: number } | null {
  const players = playersFrom(([[program, notes], [40, [62, 64]], [0, [62, 64]]] as const).flatMap(([p, own], voice) => own.map((pitch, i): Sound => ({ id: 2 * voice + i, voice, program: p, pitch, at: i * 0.5, hold: 0.45, release: 0.2, gain: 1, fades: 1 }))));
  const key = keyOf(players[0]!);
  if (seen.has(key)) return null;
  seen.add(key);
  const scene = new Scene(players, W / H), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1)), first = scene.seats.find((s) => s.player.id === players[0]!.id)!;
  camera.aspect = W / H;
  const plain = (mesh: Mesh): Mesh => ({ ...mesh, worth: (cm) => ({ ...mesh.worth(cm), lines: 0 }) });
  const [inked, bare] = [scene.things, scene.things.map((t) => ({ ...t, mesh: plain(t.mesh), fine: t.fine && plain(t.fine) }))].map((things) => {
    const renderer = new PlainRenderer(canvas() as unknown as HTMLCanvasElement), light = renderer.light.bind(renderer);
    renderer.show(things);
    renderer.light = (thing, part, sounds, hand, swing, stop) => light(thing, part, thing === first.thing ? sounds : 0, hand, swing, stop);
    scene.show(renderer, 0.6);
    renderer.draw(shotOf(camera.view(0.6, false)), PALETTE, [1e6, 0]);
    let n = 0;
    for (let i = 0; i < picture!.data.length; i += 4) if (picture!.data[i]! - picture!.data[i + 1]! > 55) n++;
    return n;
  });
  return { inked: inked!, bare: bare! };
}
const seen = new Set<string>();

describe("red", () => {
  it("is what is played here, and nothing else of an instrument", () => {
    const others: string[] = [], dark: string[] = [];
    for (const { kind, program, notes } of EVERYBODY) {
      const players = playersFrom(notes.map((pitch, id): Sound => ({ id, voice: 0, program, pitch, at: id, hold: 0.9, release: 0.2, gain: 1.2, fades: 1 }))), scene = new Scene(players, 2), { figure, thing } = scene.seats[0]!;
      const played = new Set(figure.light([notes[0]]).flatMap((key) => [key, key.replace(/f\d+$/, "")]));
      let lit = 0;
      scene.show({ pose() {}, light(t: number, p: number, sounds: number) { if (!sounds) return; const part = t === thing ? figure.parts[p]! : null; if (sounds > 0 && part?.key && played.has(part.key)) lit++; else others.push(`${kind} (${program}): ${part?.key ?? part?.mat} ${sounds}`); } } as unknown as Renderer, 0.5);
      if (!lit) dark.push(`${kind} (${program})`);
    }
    expect(others).toEqual([]); expect(dark).toEqual([]);
  });
});

describe("what sounds, drawn small", () => {
  it.each([["the mouth of an agogo", 113, 60], ["the hole in a bass drum", 128, 36]])("leaves %s dark", (_, program, pitch) => {
    const players = playersFrom([[program, pitch], [40, 62], [0, 62]].map(([program, pitch], id): Sound => ({ id, voice: id, program: program!, pitch: pitch!, at: 0, hold: 1, release: 0.2, gain: 1, fades: 1 }))), scene = new Scene(players, W / H), camera = new Camera(scene.seats, players, 17), it = scene.seats.find((s) => s.player.id === players[0]!.id)!;
    camera.aspect = W / H;
    const blue = { ...PALETTE, lit: { ...PALETTE.lit, dark: [0, 0, 1] }, shade: { ...PALETTE.shade, dark: [0, 0, 1] } } as Palette;
    const [silent, sounding] = [true, false].map((dark) => {
      const renderer = new PlainRenderer(canvas() as unknown as HTMLCanvasElement), things = scene.things.filter((_, i) => i === it.thing), light = renderer.light.bind(renderer), pose = renderer.pose.bind(renderer);
      renderer.show(things); renderer.light = (thing, ...how) => { if (thing === it.thing) light(0, ...how); }; renderer.pose = (thing, ...how) => { if (thing === it.thing) pose(0, ...how); };
      scene.show(renderer, 0.5, dark); renderer.draw(shotOf(camera.view(0.5, false)), blue, [1e6, 0]);
      let n = 0;
      for (let i = 0; i < picture!.data.length; i += 4) if (picture!.data[i + 2]! - picture!.data[i]! > 120) n++;
      return n;
    });
    expect(silent).toBeGreaterThan(8); expect(sounding! / silent!).toBeGreaterThan(0.8);
  });
  it("is red under its own lines too, whoever plays", () => {
    const covered: string[] = [];
    for (const { kind, program, notes } of EVERYBODY) for (const played of [notes, [...notes, 24, 100]]) {
      const red = reds(program, played);
      // Something silent may stand in front, a guard or the next key. A few dots say nothing. A string is nothing but a line.
      if (red && (red.inked < 0.4 * red.bare - 2 || red.inked < 5)) covered.push(`${kind} (${program}) ${played}: ${red.inked} of ${red.bare}`);
    }
    expect(covered).toEqual([]);
    expect(seen.size).toBeGreaterThan(INSTRUMENTS.length - 1);
  }, 60_000);
});
