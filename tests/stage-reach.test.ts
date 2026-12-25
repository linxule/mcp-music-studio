/**
 * Whoever has gone up to somebody can play what is lit there, by pressing it where it is seen: with a mouse and with a finger, on a phone too.
 * The picture (src/stage/picture.ts) on a page that is only a width and a height; what a press on a key plays is asked in stage-press.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { INKS } from "../src/stage/ink/mesh";
import { placed, seenAt } from "../src/stage/ink/space";
import { INSTRUMENTS } from "../src/stage/instruments";
import { playedBy, type Seat } from "../src/stage/scene";
import { add, scale, type Vec3 } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";

vi.mock("../src/stage/ink/ink", async (original) => ({ ...(await original<typeof import("../src/stage/ink/ink")>()), InkRenderer: class { dpr = 1; foot = 0; constructor(readonly canvas: unknown) {} show() {} draw() {} pose() {} light() {} free() {} finish() { return false; } } }));
vi.mock("../src/stage/words", async (original) => ({ ...(await original<typeof import("../src/stage/words")>()), write() {} }));
const tones = Object.fromEntries(INKS.map((name) => [name, [0, 0, 0]]));
vi.mock("../src/stage/ink/colours", () => ({ paletteFor: () => ({ lit: tones, shade: tones, ground: [1, 1, 1], sound: [1, 0, 0], soundShade: [1, 0, 0], hand: [0, 0, 1], shadow: [0, 0, 0], shadowAlpha: 0.1 }), coloursFor: () => ({}) }));
const { Picture } = await import("../src/stage/picture");

/** A phone, a pattern's page and a score's on a desk: page pixels of the picture close up. */
const PAGES = [["on a phone, with a finger", 382, 260, true], ["in a pattern, with a mouse", 812, 238, false], ["on a sheet, with a mouse", 812, 308, false]] as const;
let page = [812, 308];
beforeEach(() => {
  const nothing: unknown = new Proxy(() => nothing, { get: () => nothing, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ width: 300, height: 150, get clientWidth() { return page[0]; }, get clientHeight() { return page[1]; }, getBoundingClientRect: () => ({ left: 0, top: 0, width: page[0], height: page[1] }), getContext: () => nothing, addEventListener() {} }), body: {}, documentElement: {} });
  vi.stubGlobal("MutationObserver", class { observe() {} }); vi.stubGlobal("matchMedia", () => ({ addEventListener() {} })); vi.stubGlobal("devicePixelRatio", 1);
});
afterEach(() => vi.unstubAllGlobals());

const sound = (pitch: number, program: number, voice: number, at: number): Sound => ({ id: 1000 * voice + at, voice, program, pitch, at, hold: 0.8, release: 0.1, gain: 1, fades: 1 });
/** Places on what a key is made of, in the room: those one would aim at first, and a string all along. */
function* placesOn(seat: Seat, key: string): Generator<Vec3> {
  const flip = ([x, y, z]: Vec3): Vec3 => [x, -y, z], at = (p: Vec3) => placed(seat.now, flip(p));
  for (const k of seat.byKey.get(key) ?? []) {
    const part = seat.figure.parts[k]!;
    if (part.mat === "cell") { for (const { o, u, v, rect } of part.decals) if (rect) for (const [a, b] of [[0.5, 0.5], [0.5, 0.8], [0.5, 0.2], [0.2, 0.5], [0.8, 0.5]]) yield at(add(o, add(scale(u, rect[0] + (rect[2] - rect[0]) * a!), scale(v, rect[1] + (rect[3] - rect[1]) * b!)))); }
    else if (!part.faces.length) { for (const { pts } of part.strokes) for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 20; k++) yield at(add(scale(pts[i - 1]!, 1 - k / 20), scale(pts[i]!, k / 20))); }
    else for (const { pts } of part.faces) { const middle = scale(pts.reduce(add, [0, 0, 0] as Vec3), 1 / pts.length); yield at(middle); for (const p of pts) yield at(add(scale(middle, 0.2), scale(p, 0.8))); }
  }
}

describe.each(PAGES)("close to somebody %s", (_, W, H, touch) => {
  it("whatever is lit and in sight can be played there", () => {
    page = [W, H];
    const silent: string[] = [], unseen: string[] = [];
    let notes = 0;
    for (const { programs } of INSTRUMENTS) for (const [program, [low, high]] of Object.entries(programs)) {
      const picture = new Picture(), players = playersFrom([...Array.from({ length: high - low + 1 }, (_, i) => sound(low + i, Number(program), 0, i)), sound(60, 0, 1, 0), sound(60, 0, 2, 0)]), no: number[] = [];
      picture.setPlayers(players, false); picture.camera!.go(0);
      const seat = picture.seats[0]!;
      for (const { pitch, start } of players[0]!.notes) {
        const t = start + 0.4; notes++;
        picture.draw({ t, running: true, begun: true, waiting: false }, true);
        const shot = shotOf(picture.camera!.view(t));
        let there = 0, plays = false;
        for (const [key, { sounds }] of seat.struck) if (sounds > 0 && !plays) for (const p of placesOn(seat, key)) {
          const [x, y, far] = seenAt(shot, W / H, p);
          if (far <= 0 || Math.abs(x) > 0.96 || Math.abs(y) > 0.96) continue;
          there++;
          const hit = picture.hit(((x + 1) / 2) * W, ((1 - y) / 2) * H, touch);
          if ((plays = hit?.seat === seat && hit.key !== null && playedBy(seat, hit.key, t)?.pitch === pitch)) break;
        }
        if (!there) unseen.push(`${seat.kind} ${pitch}`); else if (!plays) no.push(pitch);
      }
      if (no.length) silent.push(`${program} (${seat.kind}): ${no.join(" ")}`);
    }
    expect(silent).toEqual([]);
    // With every hole open, and on a bagpipe for what it does not have, only the breath is lit, and that is above the picture.
    expect(unseen).toEqual(["clarinet 65", "sax 64", "sax 59", "soprano sax 71", "bagpipe 70", "bagpipe 75", "bagpipe 80", "shanai 73"]);
    expect(notes).toBeGreaterThan(1600);
  });
});
