/** The band in its room: every instrument held, every key where one can press it. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { inSpace } from "../src/stage/hold";
import { placed, seenAt, seenBy } from "../src/stage/ink/space";
import { INSTRUMENTS } from "../src/stage/instruments";
import type { Renderer } from "../src/stage/ink/ink";
import { pick, pressAt, solidsOf } from "../src/stage/pick";
import { Scene, type Seat } from "../src/stage/scene";
import { playersFrom, type Player } from "../src/stage/stage-model";
import { wordsOf } from "../src/stage/words";
import { cornersOf } from "./helpers/corners";

const sound = (pitch: number, program: number, voice: number, at = 0, hold = 1): Sound => ({ id: voice * 100 + at, voice, program, pitch, at, hold, release: 0.2, gain: 1, fades: 1 });
const PROGRAMS = { grand: 0, keys: 4, vibraphone: 11, drums: 128, guitar: 24, electric: 27, bass: 33, violin: 40, viola: 41, cello: 42, contrabass: 43, flute: 73, piccolo: 72, recorder: 74, whistle: 78, clarinet: 71, trumpet: 56, trombone: 57, tuba: 58, horn: 60, soprano: 64, alto: 65, tenor: 66, baritone: 67, oboe: 68, english: 69, bassoon: 70, harp: 46 };
/** All that somebody has a figure for, from the list, and the lowest note of what it usually plays. */
const LOW: Record<number, number> = Object.fromEntries(INSTRUMENTS.flatMap((i) => Object.entries(i.programs).map(([program, [low]]) => [program, low])));
type Who = keyof typeof PROGRAMS | number;
const bandOf = (...names: Who[]): Player[] => playersFrom(names.flatMap((name, v) => { const program = typeof name === "number" ? name : PROGRAMS[name]; return [0, 4, 7].map((k, i) => sound(LOW[program]! + (program === 128 ? [0, 2, 6][i]! : k), program, v, i)); }));
/** Every pose and light that a scene gives. */
class Notebook implements Renderer {
  dpr = 1; foot = 0; poses = new Map<string, readonly number[]>(); lights = new Map<string, number[]>();
  show(): void {} draw(): void {} free(): void {}
  pose(thing: number, k: number, pose: readonly number[]): void { this.poses.set(`${thing} ${k}`, [...pose]); }
  light(thing: number, part: number, ...how: number[]): void { this.lights.set(`${thing} ${part}`, how); }
}
const BANDS = [["grand", "contrabass", "drums"], ["violin", "violin", "viola", "cello"], ["grand", "violin", "cello", "drums"], ["flute", "clarinet", "violin", "cello", "grand"], ["guitar", "bass", "drums"], ["flute", "whistle", "clarinet", "guitar", "electric", "bass", "vibraphone", "keys", "drums"], ["violin", "grand"], ["trumpet", "trombone", "grand", "bass", "drums"], ["trumpet", "trumpet", "horn", "trombone", "tuba"], ["flute", "clarinet", "horn"],
  ["alto", "tenor", "grand", "contrabass", "drums"], ["flute", "oboe", "clarinet", "bassoon", "harp"], ["harp", "flute", "viola"], ["soprano", "alto", "tenor", "baritone"], ["flute", "oboe", "clarinet", "bassoon", "horn", "trumpet", "trombone", "tuba", "harp", "drums"]] as const;

it("whoever has come close stays there when somebody gets another figure, goes with whoever has to move, and is never inside of anything", () => {
  const seen = { same: 0, moved: 0, back: 0 };
  // A shaker for the drummer, a row more on the kalimba, a fifth kettle, another tuning, a cello instead of a violin, more bells, more bottles, more singers.
  for (const [program, few, more] of [[128, [36, 38], 70], [108, [60, 62, 64, 65, 67], 61], [47, [41, 45, 50], 59], [107, [72, 74, 76, 79], 73], [48, [60], 36], [112, [72, 79], 48], [76, [60], 96], [53, [60], 84]] as [number, number[], number][])
    for (const wide of [0.9, 2.4]) {
      const band = (...pitches: number[]) => playersFrom([40, 41, program, 0, 73].flatMap((p, voice) => (p === program ? pitches : [62]).map((pitch, i) => sound(pitch, p, voice, i))));
      const before = new Scene(band(...few), wide), after = new Scene(band(...few, more), wide, before), who = before.seats.findIndex((s) => s.player.program === program);
      expect(after.seats[who]!.key).not.toBe(before.seats[who]!.key);
      const cameraOf = (scene: Scene) => { const c = new Camera(scene.seats, scene.seats.map((s) => s.player)); c.aspect = wide; c.solids = solidsOf(scene.seats); return c; }, walls = solidsOf(after.seats);
      for (const one of [who, 0, 4]) for (const round of [-150, -90, 0, 60, 120]) for (const steps of [1, 3, 5]) {
        const was = cameraOf(before), now = cameraOf(after), [from, to] = [before.seats[one]!.at, after.seats[one]!.at];
        was.go(one); was.turn(was.view(0, false), round, -4); for (let k = 0; k < steps; k++) was.zoom(was.view(0), 1.5);
        const then = was.view(0), by = [to.x - from.x, to.y - from.y, 0] as const;
        now.go(one); now.keep(was.held, after.seats.map((s, i) => [s.at.x - before.seats[i]!.at.x, s.at.y - before.seats[i]!.at.y, 0]));
        const view = now.view(0), there = { ...then, at: then.at.map((v, i) => v + by[i]!) };
        expect(walls.around(shotOf(view).eye), `${program} ${wide} ${one} ${round} ${steps}`).toBe(false);
        expect([view.round, view.down]).toEqual([then.round, then.down]);
        if (walls.around(shotOf(there as unknown as typeof then).eye)) { seen.back++; expect(view.away).toBeGreaterThan(then.away); }
        else { seen[by[0] || by[1] ? "moved" : "same"]++; expect(view).toEqual(there); }
      }
    }
  // Rarely is there something where one has been: once in seven hundred of these.
  expect([seen.same > 100, seen.moved > 100, seen.back > 0], JSON.stringify(seen)).toEqual([true, true, true]);
});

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
  const ALL = INSTRUMENTS.flatMap((i) => Object.entries(i.programs).map(([program, [low, high]]) => [i.kind, Number(program), low, high] as const));
  const NEAR = [0, -0.03, 0.03, -0.06, 0.06, -0.09, 0.09];
  /** The thumbs' keys and holes, behind the tube: nobody can press them from in front, but they are in the picture. */
  const THUMBS: Record<number, RegExp> = { 70: /^(Bt|Cs|D|W|Wp)$/, 71: /^(Reg|T)$/, 77: /^Th?$/, 79: /^T$/, 109: /^T$/ };

  it.each(ALL)("%s (%i) is held above the floor, and close by each of its usual notes can be pressed where it is lit", (_, program, low, high) => {
    const players = playersFrom(Array.from({ length: high - low + 1 }, (_, k) => sound(low + k, program, 0, k)));
    for (const wide of [2.5, 1.85]) {
      const scene = new Scene(players, wide), seat = scene.seats[0]!, { figure } = seat, camera = new Camera(scene.seats, players), words = wordsOf(figure);
      expect(Math.min(...seat.outer.map((p) => p[2]))).toBeGreaterThan(-1);
      camera.aspect = wide; camera.go(0, false, seat.hands);
      const shot = shotOf(camera.view(0, false)), cannot: string[] = [];
      for (let pitch = low; pitch <= high; pitch++) {
        const lit = figure.light([pitch]).filter((key) => seat.byKey.has(key));
        // Where one of what is lit is the key of that very note, it is that one: a wind's lowest finger, a string's stop. A fork has none, nor has a woodblock that stands for three notes: then it is any.
        const own = lit.filter((key) => key !== "blow" && figure.pitchOf(key) !== null && (figure.pitchOf(key)! - pitch) % 12 === 0), keys = own.length ? own : lit.filter((key) => key !== "blow");
        if (!keys.length) continue;
        const places = (key: string) => { const at = words.filter((w) => w.key === key).map((w) => placed(seat.body, w.at)); return (at.length ? at : [pressAt(seat, key)]).map((p) => seenAt(shot, wide, p)).filter(([x, y]) => Math.abs(x) < 1 && Math.abs(y) < 1); };
        // Beside its middle, if something lies over that: within the width of a finger.
        const found = keys.some((key) => places(key).some(([x, y]) => THUMBS[program]?.test(key) || NEAR.some((dx) => NEAR.some((dy) => keys.includes(pick(scene.seats, shot, wide, x + dx / wide, y + dy, 0.02)?.key ?? "")))));
        if (!found) cannot.push(`${pitch}: ${lit.join(" ")}`);
      }
      expect(cannot, `${wide} wide`).toEqual([]);
    }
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
      const across = new Scene(bandOf(...(names as unknown as (keyof typeof PROGRAMS)[])), wide).seats.map((s) => { const x = cornersOf(s).map((p) => p[0]!); return { from: Math.min(...x), to: Math.max(...x), at: s.place[3]!, row: s.place[7]! }; });
      for (let a = 0; a < across.length; a++) for (let b = 0; b < a; b++) {
        const [p, q] = [across[a]!, across[b]!];
        if (Math.abs(p.row - q.row) > 80) continue;
        // A harp, 100 cm deep, stands in the bend of a piano: seen from the front they overlap, and there are 38 cm of floor between them.
        expect(Math.min(p.to, q.to) - Math.max(p.from, q.from), `${names[a]} and ${names[b]}, ${wide}`).toBeLessThan(names.includes("grand" as never) ? 48 : 0);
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
    expect(scene.seats.map((s) => [...s.struck].filter(([, by]) => by.sounds > 0.9).map(([key]) => key))).toEqual([["s1", "s1f5"], ["k48", "w48"], ["d:kick", "beater"]]);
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
  const tune = () => playersFrom(names.flatMap((name, v) => Array.from({ length: 48 }, (_, i) => sound(LOW[PROGRAMS[name]]! + (name === "drums" ? [0, 6, 2, 6][i % 4]! : [0, 4, 7, 4][i % 4]!), PROGRAMS[name], v, i * 0.25, 0.25))));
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
  it("has all of an instrument in the picture, from whichever side somebody looks at it, whatever the picture's shape", () => {
    const cut: string[] = [];
    for (const [program, low] of Object.entries(LOW)) for (const wide of [0.6, 1.3, 2.3]) {
      const players = playersFrom([0, 4, 7].map((k, i) => sound(low + k, Number(program), 0, i))), scene = new Scene(players, wide), camera = new Camera(scene.seats, players);
      camera.aspect = wide;
      // Those of every part there is, and not only of the ones that are kept.
      const corners = [...scene.corners, ...cornersOf(scene.seats[0]!)];
      for (let round = -180; round < 180; round += 10) for (const down of [-10, 5, 20, 40, 60, 75, 85]) {
        const see = seenBy(shotOf(camera.home({ round, down })), wide), far = corners.reduce((most, p) => { const [x, y] = see(p); return Math.max(most, Math.abs(x), Math.abs(y)); }, 0);
        if (far > 1) cut.push(`${scene.seats[0]!.kind} (${program}) in ${wide} from ${round}, ${down}: ${far.toFixed(2)}`);
      }
    }
    expect(cut).toEqual([]);
  });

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
