/** The band in its room: every instrument held, every key where one can press it. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { inSpace } from "../src/stage/hold";
import { placed, seenAt } from "../src/stage/ink/space";
import type { Renderer } from "../src/stage/ink/ink";
import { pick, pressAt, solidsOf } from "../src/stage/pick";
import { Scene, type Seat } from "../src/stage/scene";
import { playersFrom, type Player } from "../src/stage/stage-model";
import { wordsOf } from "../src/stage/words";

const sound = (pitch: number, program: number, voice: number, at = 0, hold = 1): Sound => ({ id: voice * 100 + at, voice, program, pitch, at, hold, release: 0.2, gain: 1, fades: 1 });
const PROGRAMS = { grand: 0, keys: 80, vibraphone: 11, drums: 128, guitar: 24, electric: 27, bass: 33, violin: 40, viola: 41, cello: 42, contrabass: 43, flute: 73, whistle: 78, clarinet: 71, trumpet: 56, trombone: 57, tuba: 58, horn: 60, soprano: 64, alto: 65, tenor: 66, baritone: 67, oboe: 68, english: 69, bassoon: 70, harp: 46 };
const LOW: Record<string, number> = { bass: 28, contrabass: 28, cello: 40, guitar: 45, electric: 45, drums: 36, viola: 50, trombone: 48, tuba: 32, tenor: 45, baritone: 50, bassoon: 38, harp: 48 };
const bandOf = (...names: (keyof typeof PROGRAMS)[]): Player[] => playersFrom(names.flatMap((name, v) => [0, 4, 7].map((k, i) => sound((LOW[name] ?? 62) + (name === "drums" ? [0, 2, 6][i]! : k), PROGRAMS[name], v, i))));
/** Every pose and light that a scene gives. */
class Notebook implements Renderer {
  dpr = 1; foot = 0; poses = new Map<string, readonly number[]>(); lights = new Map<string, number[]>();
  show(): void {} draw(): void {} free(): void {}
  pose(thing: number, k: number, pose: readonly number[]): void { this.poses.set(`${thing} ${k}`, [...pose]); }
  light(thing: number, part: number, ...how: number[]): void { this.lights.set(`${thing} ${part}`, how); }
}
const BANDS = [["grand", "contrabass", "drums"], ["violin", "violin", "viola", "cello"], ["grand", "violin", "cello", "drums"], ["flute", "clarinet", "violin", "cello", "grand"], ["guitar", "bass", "drums"], ["flute", "whistle", "clarinet", "guitar", "electric", "bass", "vibraphone", "keys", "drums"], ["violin", "grand"], ["trumpet", "trombone", "grand", "bass", "drums"], ["trumpet", "trumpet", "horn", "trombone", "tuba"], ["flute", "clarinet", "horn"],
  ["alto", "tenor", "grand", "contrabass", "drums"], ["flute", "oboe", "clarinet", "bassoon", "harp"], ["harp", "flute", "viola"], ["soprano", "alto", "tenor", "baritone"], ["flute", "oboe", "clarinet", "bassoon", "horn", "trumpet", "trombone", "tuba", "harp", "drums"]] as const;

it("close to somebody, no place in the picture leads to anybody who is not in it", () => {
  let paper = 0, there = 0;
  for (const band of [["electric", "electric", "keys", "alto", "bass", "drums"], ...BANDS] as (keyof typeof PROGRAMS)[][]) {
    const players = bandOf(...band), scene = new Scene(players, 2.3), camera = new Camera(scene.seats, players);
    camera.aspect = 2.3;
    for (const [i, close] of scene.seats.entries()) {
      camera.go(i, false, close.hands);
      const shot = shotOf(camera.view(0, false));
      for (let x = -0.95; x < 1; x += 0.19) for (let y = -0.9; y < 1; y += 0.2) {
        const hit = pick(scene.seats, shot, 2.3, x, y, 0.01);
        if (!hit) { paper++; continue; }
        there++;
        const seen = hit.seat.outer.map((p) => seenAt(shot, 2.3, p)).filter(([, , far]) => far > 1);
        expect(seen.length && Math.min(...seen.map((p) => p[0])) < 1 && Math.max(...seen.map((p) => p[0])) > -1, `${band.join(" ")}: from ${close.player.id} to ${hit.seat.player.id} at ${x.toFixed(2)} ${y.toFixed(2)}`).toBe(true);
      }
    }
  }
  expect(paper).toBeGreaterThan(1000); expect(there).toBeGreaterThan(1000);
});

describe("every instrument", () => {
  it.each(Object.keys(PROGRAMS) as (keyof typeof PROGRAMS)[])("%s is held above the floor, and its keys can be pressed from close by", (name) => {
    const players = bandOf(name), scene = new Scene(players, 2.5), seat = scene.seats[0]!, camera = new Camera(scene.seats, players);
    expect(Math.min(...seat.outer.map((p) => p[2]))).toBeGreaterThan(-1);
    camera.aspect = 2.5; camera.go(0, false, seat.hands);
    const shot = shotOf(camera.view(0, false)), words = wordsOf(seat.figure);
    const keys = [...new Set(seat.figure.light(players[0]!.notes.map((n) => n.pitch)))].filter((k) => seat.figure.pitchOf(k) !== null && !/^s\d+$/.test(k) && k !== "blow" && k !== "d:kick");
    expect(keys.length).toBeGreaterThan(0);
    const found = keys.filter((key) => {
      const word = words.find((w) => w.key === key), [x, y] = seenAt(shot, 2.5, word ? placed(seat.body, word.at) : pressAt(seat, key));
      expect(Math.abs(x)).toBeLessThan(1); expect(Math.abs(y)).toBeLessThan(1);
      return pick(scene.seats, shot, 2.5, x, y, 0.05)?.key === key;
    });
    // A cymbal may hang over a drum, and a thumb's key lies behind.
    expect(found.length / keys.length, `${found} of ${keys}`).toBeGreaterThan(0.6);
  });
});

describe("a band", () => {
  it.each(BANDS)("%s, %s, %s: nobody stands in anybody", (...names) => {
    for (const wide of [1.3, 1.8, 2.6, 4]) {
      const { seats } = new Scene(bandOf(...(names as unknown as (keyof typeof PROGRAMS)[])), wide);
      const boxes = seats.map((s) => { const at = s.figure.parts.filter((p) => p.mat !== "cell" && p.limb !== "bow").flatMap((p) => [p.box.min, p.box.max].flatMap((a) => [p.box.min, p.box.max].flatMap((b) => [p.box.min, p.box.max].map((c) => placed(s.body, inSpace([a[0], b[1], c[2]])))))); return at; });
      // Their middles are apart by more than somebody needs to stand, or, where two turn what they hold toward each other, they are themselves.
      const middle = boxes.map((all) => [0, 1].map((k) => (Math.min(...all.map((p) => p[k]!)) + Math.max(...all.map((p) => p[k]!))) / 2));
      for (let a = 0; a < seats.length; a++) for (let b = 0; b < a; b++) expect(Math.max(Math.hypot(middle[a]![0]! - middle[b]![0]!, middle[a]![1]! - middle[b]![1]!), Math.hypot(...[3, 7].map((k) => seats[a]!.place[k]! - seats[b]!.place[k]!))), `${seats[a]!.player.label} and ${seats[b]!.player.label}, ${wide}`).toBeGreaterThan(35);
      expect(seats.map((s) => s.player.id)).toEqual(bandOf(...(names as unknown as (keyof typeof PROGRAMS)[])).map((p) => p.id));
    }
  });

  it.each([["oboe", "clarinet"], ["oboe", "oboe", "english"], ["soprano", "oboe"], ["alto", "alto", "tenor", "baritone"], ["bassoon", "bassoon"], ["flute", "oboe", "clarinet", "bassoon"], ["harp", "flute"], ["harp", "harp"], ["harp", "grand"]] as const)("%s, %s: two in one row do not run into each other", (...names) => {
    for (const wide of [0.8, 1.6, 2.6, 4]) {
      const across = new Scene(bandOf(...(names as unknown as (keyof typeof PROGRAMS)[])), wide).seats.map((s) => { const x = s.mesh.hull.map((p) => placed(s.body, p)[0]!); return { from: Math.min(...x), to: Math.max(...x), at: s.place[3]!, row: s.place[7]! }; });
      for (let a = 0; a < across.length; a++) for (let b = 0; b < a; b++) {
        const [p, q] = [across[a]!, across[b]!];
        if (Math.abs(p.row - q.row) > 80) continue;
        expect(Math.min(p.to, q.to) - Math.max(p.from, q.from), `${names[a]} and ${names[b]}, ${wide}`).toBeLessThan(names.includes("grand" as never) ? 36 : 0);
        expect(Math.abs(p.at - q.at), `${names[a]} and ${names[b]}, ${wide}`).toBeGreaterThan(40);
      }
    }
  });

  it.each([["trumpet", "trombone", "tenor", "bass", "drums"], ["alto", "bass", "drums"], ["electric", "electric", "bass", "drums"], ["keys", "electric", "bass", "drums"]] as const)("%s, %s, %s: nobody stands before the drums, or before the keys, as the eye sees them", (...names) => {
    for (const wide of [752 / 238, 382 / 177]) {
      const players = bandOf(...(names as unknown as (keyof typeof PROGRAMS)[])), scene = new Scene(players, wide), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1));
      camera.aspect = wide;
      // The places of the picture, a hundredth of its height across, in which each is drawn.
      const shot = shotOf(camera.view(0, false)), CELL = 0.02;
      const drawn = scene.seats.map((s) => new Set(s.figure.parts.filter((p) => p.mat !== "cell").flatMap((p) => p.faces).flatMap(({ pts }) => {
        const [a, ...rest] = pts.map((v) => { const [x, y] = seenAt(shot, wide, placed(s.body, inSpace(v))); return [(x * wide) / CELL, y / CELL] as const; }), all: string[] = [];
        for (let k = 0; k + 1 < rest.length; k++) {
          const [b, c] = [rest[k]!, rest[k + 1]!], n = Math.ceil(Math.max(Math.hypot(a![0] - b[0], a![1] - b[1]), Math.hypot(a![0] - c[0], a![1] - c[1]), Math.hypot(b[0] - c[0], b[1] - c[1]))) || 1;
          for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) all.push([0, 1].map((d) => Math.round(a![d]! + ((b[d]! - a![d]!) * u + (c[d]! - a![d]!) * w) / n)).join());
        }
        return all;
      })));
      for (let i = 0; i < drawn.length; i++) for (let j = 0; j < i; j++) {
        const both = [...drawn[i]!].filter((at) => drawn[j]!.has(at)).length / Math.min(drawn[i]!.size, drawn[j]!.size);
        expect(both, `${names[i]} and ${names[j]}, ${wide}`).toBeLessThan(0.1);
      }
    }
  });

  it("is lit by what sounds, and by nothing before it has begun", () => {
    const players = bandOf("violin", "grand", "drums"), scene = new Scene(players, 2.5), book = new Notebook();
    scene.show(book, 0.5, true);
    expect([...book.lights.values()].every(([sounds = 0, hand = 0, swings = 0]) => !sounds && !hand && !swings)).toBe(true);
    scene.show(book, 0.5);
    expect(scene.seats.map((s) => [...s.struck].filter(([, by]) => by.sounds > 0.9).map(([key]) => key))).toEqual([["s1", "s1f0"], ["k62"], ["d:kick"]]);
  });

  it("looks the same whenever a moment comes round, and finite at every moment", () => {
    for (const names of BANDS) {
      const scene = new Scene(bandOf(...names), 2.5), at = (t: number) => { const b = new Notebook(); scene.show(b, t); return b; };
      const first = at(1.37);
      for (let t = -1; t < 5; t += 0.21) { const { poses, lights } = at(t); for (const v of [...poses.values(), ...lights.values()]) expect(v.every(Number.isFinite)).toBe(true); }
      expect(at(1.37)).toEqual(first);
    }
  });

  it("keeps its bows, sticks and strings still for whoever wants less motion", () => {
    const scene = new Scene(bandOf("violin", "cello", "drums", "guitar"), 2.5), at = (t: number) => { const b = new Notebook(); scene.show(b, t, false, undefined, true); return [...b.poses]; };
    expect(at(0.2)).toEqual(at(0.7));
  });
});

describe("somebody who is silenced", () => {
  // Quavers for twelve seconds on everything that moves.
  const names = ["violin", "drums", "vibraphone", "grand"] as const;
  const tune = () => playersFrom(names.flatMap((name, v) => Array.from({ length: 48 }, (_, i) => sound((LOW[name] ?? 62) + (name === "drums" ? [0, 6, 2, 6][i % 4]! : [0, 4, 7, 4][i % 4]!), PROGRAMS[name], v, i * 0.25, 0.25))));
  /** Everything of one player's at `t`: poses, then lights. */
  const look = (scene: Scene, who: number, t: number, yours: string | null = null) => {
    const book = new Notebook(), seat = scene.seats[who]!, sticks = who === 1 ? 2 : who === 2 ? 4 : 0;
    scene.show(book, t, false, undefined, false, yours);
    const things = [seat.thing, ...Array.from({ length: sticks }, (_, k) => seat.firstStick + k)], of = <T,>(m: Map<string, T>) => [...m].filter(([key]) => things.includes(Number(key.split(" ")[0]))).map(([, v]) => v);
    return { poses: of(book.poses).flat(), lights: of(book.lights).map(([sounds = 0, hand = 0]) => Math.abs(sounds) + hand) };
  };
  const silenced = (who: number, from: number, to: number | null = null) => {
    const players = tune(), scene = new Scene(players, 2.5), seat = scene.seats[who]!;
    scene.learn(seat, { ...players[who]!, notes: players[who]!.notes.map((n) => ({ ...n, volume: 0 })) }); scene.hush(seat, true, from);
    if (to !== null) { scene.learn(seat, players[who]!); scene.hush(seat, false, to); }
    return scene;
  };
  const apart = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

  it.each([0, 1, 2, 3])("%i shows no light, stops within a second where nothing touches anything, and stays there, whatever is asked when", (who) => {
    fc.assert(fc.property(fc.double({ min: 0.5, max: 9, noNaN: true }), fc.array(fc.double({ min: 0, max: 12, noNaN: true }), { minLength: 2, maxLength: 6 }), (from, times) => {
      const scene = silenced(who, from), still = look(scene, who, from + 1).poses;
      for (const t of times) {
        const { poses, lights } = look(scene, who, t);
        expect(Math.max(...lights)).toBe(0);
        // Before that moment too: somebody goes back in the piece, and he is still silenced.
        if (t < from || t > from + 0.8) expect(apart(poses, still), `at ${t}`).toBeLessThan(1e-6);
      }
      const seat = scene.seats[who]!;
      if (seat.sticks) expect(Math.min(...seat.sticks.at(seat.still!.at).map((s) => s.lift))).toBeGreaterThan(8);
    }), { numRuns: 25 });
  });

  it.each([0, 1, 2, 3])("%i is back in the music half a second after being let in, without a jump", (who) => {
    fc.assert(fc.property(fc.double({ min: 0.5, max: 4, noNaN: true }), fc.double({ min: 1, max: 5, noNaN: true }), (from, long) => {
      const to = from + long, scene = silenced(who, from, to), always = new Scene(tune(), 2.5);
      for (const t of [to + 0.41, to + 1, to + 2.3]) { const [a, b] = [look(scene, who, t), look(always, who, t)]; expect(apart(a.poses, b.poses)).toBeLessThan(1e-6); expect(apart(a.lights, b.lights)).toBeLessThan(1e-6); }
      // Nothing goes further from one picture to the next than what plays does, or a hand that comes back.
      let last = look(scene, who, to).poses, most = 0;
      for (let t = to; t < to + 0.6; t += 1 / 60) { const now = look(scene, who, t).poses; most = Math.max(most, apart(now, last)); last = now; }
      let usual = 0, before = look(always, who, 1).poses;
      for (let t = 1; t < 4; t += 1 / 60) { const now = look(always, who, t).poses; usual = Math.max(usual, apart(now, before)); before = now; }
      expect(most).toBeLessThan(Math.max(9, usual * 1.6));
    }), { numRuns: 15 });
  });

  it("leaves everybody else alone, and shows you what you are to play", () => {
    const scene = silenced(1, 2), always = new Scene(tune(), 2.5);
    for (const who of [0, 2, 3]) expect(look(scene, who, 5).poses).toEqual(look(always, who, 5).poses);
    expect(Math.max(...look(scene, 1, 5.02, scene.seats[1]!.player.id).lights)).toBeGreaterThan(0.3);
  });
});

describe("an eye that is moved by hand", () => {
  /** Whether a point is inside of a key, a bar: they are boxes, so nothing of ours is needed to say so. */
  const inKey = (seat: Seat, [x, y, z]: readonly [number, number, number]) => seat.figure.parts.find(({ key, mat, box: { min, max } }) => {
    if (!key || mat === "cell" || !/^k/.test(key)) return false;
    // Along each of its own three edges, as they stand in the room.
    const corner = placed(seat.body, inSpace([min[0], min[1], min[2]])), edges = [[max[0], min[1], min[2]], [min[0], max[1], min[2]], [min[0], min[1], max[2]]].map((p) => placed(seat.body, inSpace(p as [number, number, number])).map((v, k) => v - corner[k]!));
    return edges.every((edge) => { const long = edge.reduce((n, v) => n + v * v, 0), along = [x, y, z].reduce((n, v, k) => n + (v - corner[k]!) * edge[k]!, 0) / long; return along > 0.001 && along < 0.999; });
  })?.key;
  const acts = fc.array(fc.oneof(
    fc.record({ by: fc.double({ min: 0.5, max: 5, noNaN: true }), x: fc.double({ min: -1, max: 1, noNaN: true }), y: fc.double({ min: -1, max: 1, noNaN: true }) }),
    fc.record({ round: fc.double({ min: -300, max: 300, noNaN: true }), down: fc.double({ min: -90, max: 90, noNaN: true }) }),
  ), { minLength: 1, maxLength: 8 });
  type Act = { by: number; x: number; y: number } | { round: number; down: number };
  const eyeAfter = (names: readonly (keyof typeof PROGRAMS)[], who: number, all: readonly Act[], solid = true) => {
    const players = bandOf(...names), scene = new Scene(players, 2.5), camera = new Camera(scene.seats, players);
    camera.aspect = 2.5; if (solid) camera.solids = solidsOf(scene.seats); camera.go(who);
    const eyes = all.map((act) => {
      const v = camera.view(0, false);
      if ("by" in act) camera.zoom(v, act.by, act.x, act.y); else camera.turn(v, act.round, act.down);
      return shotOf(camera.view(0, false)).eye;
    });
    return { scene, camera, eyes };
  };
  // Kimi's three steps into the key of a D.
  const INTO_A_KEY: Act[] = [{ by: 3.882997, x: -0.761913, y: -0.407874 }, { round: -250.466079, down: -66.761221 }, { by: 1.703814, x: -0.388655, y: 0.538655 }];

  it("knows inside from outside", () => {
    const { scene } = eyeAfter(["grand", "cello", "drums"], 0, []), { around } = solidsOf(scene.seats);
    for (const seat of scene.seats) for (const part of seat.figure.parts.filter((p) => /^k\d+$/.test(p.key ?? "") && p.mat !== "ebony")) {
      // The middle of a white key's front, where no black one is beside it.
      const { min, max } = part.box, at = (z: number) => placed(seat.body, inSpace([(min[0] + max[0]) / 2, max[1] - 2, z]));
      expect(around(at((min[2] + max[2]) / 2)), `${part.key}`).toBe(true);
      expect(around(at(max[2] + 1)), `above ${part.key}`).toBe(false);
    }
    expect(scene.seats.every((s) => !around([s.outer[0]![0], s.outer[0]![1], 400]))).toBe(true);
  });

  it("is never inside of anything, and every way out still ends at the whole band", () => {
    const bands = [["grand"], ["vibraphone"], ["drums"], ["cello"], ["grand", "violin", "cello", "drums"]] as const;
    fc.assert(fc.property(fc.constantFrom(...bands), fc.nat(), acts, (names, who, all) => {
      const { scene, camera, eyes } = eyeAfter(names, who % names.length, all as Act[]), { around } = solidsOf(scene.seats);
      eyes.forEach((eye, i) => { expect(around(eye), `after ${i + 1}`).toBe(false); for (const seat of scene.seats) expect(inKey(seat, eye)).toBeUndefined(); });
      for (let n = 0; !camera.free; n++) { expect(n).toBeLessThan(60); camera.zoom(camera.view(0, false), 1 / 1.3); }
    }), { numRuns: 150, examples: [[bands[0], 0, INTO_A_KEY]] });
  });

  it("…which is worth something: without that it would be", () => {
    const { scene, eyes } = eyeAfter(["grand"], 0, INTO_A_KEY, false);
    expect(solidsOf(scene.seats).around(eyes.at(-1)!) || inKey(scene.seats[0]!, eyes.at(-1)!)).toBeTruthy();
  });
});
