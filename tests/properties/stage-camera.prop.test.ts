/** Where the Stage's camera stands, whatever is pressed, turned, zoomed and resized, and whatever is played. */
import { met } from "../helpers/met";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Camera, Lead, blend, castsOf, shortest, shotOf, type Subject, type View } from "../../src/stage/camera";
import { outermost, seenAt } from "../../src/stage/ink/space";
import type { Vec3 } from "../../src/stage/solids";
import type { Player, StageNote } from "../../src/stage/stage-model";

const ASPECTS = [0.75, 1.3, 1.78, 2.6, 4];
const place = fc.record({ x: fc.integer({ min: -250, max: 250 }), y: fc.integer({ min: -60, max: 180 }), w: fc.integer({ min: 10, max: 90 }), h: fc.integer({ min: 20, max: 190 }), round: fc.integer({ min: -170, max: 170 }), down: fc.integer({ min: 5, max: 60 }) });
const subjectOf = ({ x, y, w, h, round, down }: { x: number; y: number; w: number; h: number; round: number; down: number }): Subject => {
  const outer = [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [0, h].map((z): Vec3 => [x + i * w, y + j * w, z]))), a = (round * Math.PI) / 180, b = (down * Math.PI) / 180;
  return { outer, near: { points: [-1, 1].flatMap((i) => [-1, 1].map((k): Vec3 => [x + i * w * 0.3, y, h * 0.7 + k * 8])), ahead: [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), -Math.sin(b)] } };
};
const playerOf = (notes: [number, number, number][], i: number): Player => ({
  id: `voice ${i}`, label: "", program: 40, parts: [`voice ${i}`], seat: 0, low: 40, high: 80, named: false,
  notes: notes.map(([start, length, pitch], id): StageNote => ({ start, end: start + length, pitch, volume: 1, loud: 1, fades: 1, id })).sort((a, b) => a.start - b.start), longest: Math.max(0.1, ...notes.map((n) => n[1])),
} as unknown as Player);
const tune = fc.array(fc.tuple(fc.integer({ min: 0, max: 80 }), fc.integer({ min: 1, max: 8 }), fc.integer({ min: 40, max: 80 })), { minLength: 1, maxLength: 14 });
const bandArb = fc.array(fc.tuple(place, tune), { minLength: 1, maxLength: 5 });

const inside = (v: View, aspect: number, points: readonly Vec3[]) => points.every((p) => { const [x, y, d] = seenAt(shotOf(v), aspect, p); return d > 0 && Math.abs(x) <= 1.0001 && Math.abs(y) <= 1.0001; });
const finite = (v: View) => [...v.at, v.round, v.down, v.away, v.lens].every(Number.isFinite) && v.away > 0;

const act = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("zoom" as const), by: fc.double({ min: 0.4, max: 2.5, noNaN: true }), x: fc.double({ min: -1, max: 1, noNaN: true }), y: fc.double({ min: -1, max: 1, noNaN: true }) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("turn" as const), dx: fc.integer({ min: -180, max: 180 }), dy: fc.integer({ min: -90, max: 90 }) }) },
  fc.record({ kind: fc.constant("go" as const), to: fc.option(fc.integer({ min: 0, max: 4 })), whole: fc.boolean() }),
  fc.record({ kind: fc.constant("shape" as const), aspect: fc.constantFrom(...ASPECTS) }),
);

describe("where the Stage looks", () => {
  const start = (band: [Parameters<typeof subjectOf>[0], [number, number, number][]][], aspect: number) => {
    const subjects = band.map(([p]) => subjectOf(p)), camera = new Camera(subjects, band.map(([, notes], i) => playerOf(notes, i)));
    camera.aspect = aspect;
    return { camera, all: subjects.flatMap((s) => s.outer), subjects };
  };
  const doIt = (camera: Camera, a: typeof act extends fc.Arbitrary<infer T> ? T : never, n: number, t: number) => {
    if (a.kind === "zoom") camera.zoom(camera.view(t), a.by, a.x, a.y);
    else if (a.kind === "turn") camera.turn(camera.view(t), a.dx, a.dy);
    else if (a.kind === "go") camera.go(a.to === null ? null : a.to % n, a.whole);
    else camera.aspect = a.aspect;
  };

  it("from anywhere, going out ends at the whole band, uncut, and every step goes further out", () => {
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), fc.array(act, { maxLength: 12 }), fc.integer({ min: 0, max: 90 }), fc.tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true })), (band, aspect, acts, t, [x, y]) => {
      const { camera, all } = start(band, aspect);
      camera.go(null);
      for (const a of acts) { doIt(camera, a, band.length, t); expect(finite(camera.view(t))).toBe(true); }
      let steps = 0;
      while (!camera.free) {
        const before = camera.view(t);
        camera.zoom(before, 0.8, x, y);
        if (!camera.free) expect(camera.view(t).away).toBeGreaterThan(before.away);
        if (++steps > 60) throw new Error("no way out");
      }
      expect(inside(camera.view(t), camera.aspect, all)).toBe(true);
    }), { numRuns: 400 });
  });

  it("whoever turns the whole band still sees all of it, from every side and on a page of every shape", () => {
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), fc.array(fc.tuple(fc.integer({ min: -180, max: 180 }), fc.integer({ min: -90, max: 90 }), fc.constantFrom(...ASPECTS)), { minLength: 1, maxLength: 6 }), (band, aspect, turns) => {
      const { camera, all } = start(band, aspect);
      for (const [dx, dy, then] of turns) {
        camera.turn(camera.view(0, false), dx, dy);
        const { round, down } = camera.view(0);
        // A phone is turned, a player leaves the whole window: from the same side, and as large as there is room.
        for (const shape of [camera.aspect, then]) { camera.aspect = shape; expect(camera.view(0)).toEqual(camera.home({ round, down })); expect(inside(camera.view(0), shape, all)).toBe(true); }
      }
    }), { numRuns: 200 });
  });

  it("a player who is pressed is in the picture: where the hands are, or all of them", () => {
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), fc.nat(), fc.boolean(), (band, aspect, k, whole) => {
      const { camera, subjects } = start(band, aspect), i = k % band.length;
      camera.go(i, whole);
      expect(inside(camera.view(0, false), aspect, whole ? subjects[i]!.outer : subjects[i]!.near.points)).toBe(true);
    }), { numRuns: 200 });
  });

  it("the same people with something else: whoever has turned them, or has come closer, still sees them so", () => {
    let whole = 0, close = 0, moved = 0;
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), fc.array(act, { maxLength: 8 }), fc.integer({ min: 0, max: 90 }), fc.nat(), fc.tuple(fc.integer({ min: -90, max: 90 }), fc.integer({ min: -30, max: 30 })), (band, aspect, acts, t, k, [dx, dy]) => {
      const { camera, all } = start(band, aspect);
      for (const a of acts) doIt(camera, a, band.length, t);
      const seen = camera.view(t), { held, focus } = camera;
      const back = (now: typeof band) => {
        const it = start(now, camera.aspect);
        it.camera.go(focus); it.camera.keep(held, now.map(([to], i): Vec3 => [to.x - band[i]![0].x, to.y - band[i]![0].y, 0]));
        return it;
      };
      // Nobody stands elsewhere: it is the same picture, to the last figure.
      const same = back(band).camera;
      expect(same.free).toBe(camera.free);
      if (!held.hand && !held.from) return;
      expect(same.view(t)).toEqual(seen);
      // Somebody has something larger, and stands elsewhere: it is seen from the same side, one of them as near as before, and all of them whole.
      const other = band.map(([p, notes], i): typeof band[number] => (i === k % band.length ? [{ ...p, x: p.x + dx, y: p.y + dy, w: p.w * 1.5 }, notes] : [p, notes])), after = back(other), now = after.camera.view(t);
      expect([now.round, now.down]).toEqual([seen.round, seen.down]);
      if (!held.hand) { whole++; expect(inside(now, camera.aspect, after.all)).toBe(true); return; }
      close++; if (held.about === k % band.length && (dx || dy)) moved++;
      expect(now.away).toBe(seen.away);
      now.at.forEach((v, axis) => expect(v - seen.at[axis]!).toBeCloseTo(held.about === k % band.length ? [dx, dy, 0][axis]! : 0, 9));
    }), { numRuns: 400, examples: [
      // Two who stand close, turned on a wide page that is a narrow one then: the second gets something half as wide again, and was cut off.
      [[[{ x: 0, y: 0, w: 10, h: 20, round: 0, down: 5 }, [[0, 1, 40]]], [{ x: 2, y: 1, w: 11, h: 20, round: 0, down: 5 }, [[0, 1, 40]]]], 0.75, [{ kind: "shape", aspect: 4 }, { kind: "turn", dx: -77, dy: 0 }, { kind: "shape", aspect: 1.3 }], 49, 431248839, [0, 0]],
      // So near that everybody is behind the eye: it is about nobody, and stays where it is when somebody moves.
      [[[{ x: 0, y: 0, w: 10, h: 85, round: 0, down: 5 }, [[0, 1, 40]]]], 1.3, [{ kind: "turn", dx: -160, dy: 45 }, { kind: "turn", dx: 71, dy: 20 }, { kind: "zoom", by: 2.396892670215481, x: 0, y: 0 }, { kind: "zoom", by: 2.4579319850665837, x: 0, y: 0 }], 25, 0, [0, -1]],
    ] });
    met({ whole, close, moved });
  });

  it("left alone, nobody who plays is cut off, from their first note to their last", () => {
    let alone = 0;
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), (band, aspect) => {
      const { camera, subjects } = start(band, aspect), players = band.map(([, notes], i) => playerOf(notes, i));
      if (castsOf(players).some((c) => c.who.length < players.length)) alone++;
      for (let t = 0; t < 90; t += 0.5) {
        const v = camera.view(t);
        expect(finite(v)).toBe(true);
        // Somebody alone may be seen from close by: then where their sound is made.
        const playing = players.flatMap((p, i) => (p.notes.some((n) => n.start <= t && n.end >= t) ? [i] : []));
        for (const i of playing) expect(inside(v, aspect, subjects[i]!.outer) || (playing.length === 1 && inside({ ...v, away: v.away * 1.02 }, aspect, subjects[i]!.near.points)), `${i} at ${t}`).toBe(true);
      }
    }), { numRuns: 60, examples: [
      // Whoever stands beside a soloist is shown too, and that must not let go of somebody who still plays.
      [[[{ x: 29, y: 0, w: 10, h: 20, round: 0, down: 5 }, [[0, 1, 40]]], [{ x: 0, y: 0, w: 10, h: 20, round: 0, down: 5 }, [[6, 7, 40], [0, 1, 40], [20, 1, 40]]], [{ x: -29, y: 0, w: 10, h: 20, round: 0, down: 5 }, [[5, 7, 40], [18, 1, 40], [0, 1, 40], [23, 1, 40]]]], 0.75],
    ] });
    met({ alone });
  });

  it("it begins with everybody, also when one begins alone, and goes up to them", () => {
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), (band, aspect) => {
      // The first plays alone for half a minute, then the others come in.
      const notes = band.map(([where], i): [typeof where, [number, number, number][]] => [where, i ? [[30, 20, 60]] : [[0, 50, 60]]]);
      fc.pre(band.length > 1);
      const { camera, subjects, all } = start(notes as typeof band, aspect);
      expect(inside(camera.view(0), aspect, all)).toBe(true);
      expect(camera.view(15).away).toBeLessThan(camera.near(0).away * 1.3);
      expect(inside(camera.view(15), aspect, subjects[0]!.near.points)).toBe(true);
      expect(inside(camera.view(30), aspect, all)).toBe(true);
    }), { numRuns: 100 });
  });

  it("left alone it never jumps", () => {
    fc.assert(fc.property(bandArb, (band) => {
      const { camera } = start(band, 2.5);
      let last = camera.view(0);
      for (let t = 1 / 30; t < 90; t += 1 / 30) {
        const v = camera.view(t), size = v.away * v.lens, far = (a: View, b: View) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]) / size, step = far(last, v);
        // Three heights of the picture in a second: that is quick.
        expect(step).toBeLessThan(0.1);
        // And no jump, however small: a way has a middle, a jump is all in one half.
        if (step > 0.02) { const mid = camera.view(t - 1 / 60); expect(Math.max(far(last, mid), far(mid, v)) / step).toBeLessThan(0.7); }
        expect(Math.abs(Math.log(v.away / last.away))).toBeLessThan(0.05);
        // A direction, not a number: 190 degrees are -170.
        expect(Math.abs(shortest(last, v))).toBeLessThan(2);
        last = v;
      }
    }), { numRuns: 25, examples: [
      // Somebody with their back to us: as far round to the right as to the left, and the camera sways.
      [[[{ x: -64, y: 0, w: 71, h: 20, round: 0, down: 5 }, [[0, 1, 40]]], [{ x: 0, y: 0, w: 10, h: 20, round: -170, down: 5 }, [[53, 1, 40], [56, 3, 40], [0, 1, 40]]]]],
      // The quickest way so far: two small ones a metre and a half behind each other.
      [[[{ x: 74, y: 0, w: 10, h: 20, round: 0, down: 5 }, [[56, 6, 40], [68, 1, 40], [0, 1, 40]]], [{ x: 0, y: 153, w: 10, h: 20, round: 0, down: 5 }, [[59, 4, 40], [72, 2, 40], [0, 1, 40]]]]],
    ] });
  });

  it("turns toward whoever has the tune in one go: it does not stop on the way, nor start or end with a jerk", () => {
    fc.assert(fc.property(fc.array(tune, { minLength: 2, maxLength: 4 }), (tunes) => {
      const lead = new Lead(tunes.map(playerOf)), at = Array.from({ length: 2800 }, (_, k) => lead.at(k / 30)[0]!), step = at.slice(1).map((v, k) => v - at[k]!);
      expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...at)).toBeLessThanOrEqual(1 + 1e-9);
      step.slice(1).forEach((d, k) => { if (Math.abs(d - step[k]!) > 0.003) throw new Error(`a jerk of ${d - step[k]!} at ${k / 30}`); });
      // On its way a quarter of a second before and after, and standing still between: that is a stop.
      step.slice(7, -7).forEach((d, k) => { if (Math.min(step[k]! * Math.sign(d || 1), step[k + 14]! * Math.sign(d || 1)) > 0.004 && Math.abs(d) < 0.001) throw new Error(`a stop at ${k / 30}`); });
    }), { numRuns: 60 });
  });

  it("coming closer from the band one comes to somebody, and not between their chairs", () => {
    fc.assert(fc.property(bandArb, fc.constantFrom(...ASPECTS), fc.integer({ min: 1, max: 12 }), (band, aspect, steps) => {
      const { camera, subjects } = start(band, aspect);
      camera.go(null);
      for (let k = 0; k < steps; k++) camera.closer(camera.view(0), 1.5);
      const v = shotOf(camera.view(0));
      // What somebody plays is in the picture, and after a few steps well inside of it.
      const most = steps < 3 ? 1 : 0.75;
      const played = subjects.map(({ near: { points } }) => seenAt(v, aspect, points.reduce((a, b) => [a[0] + b[0] / points.length, a[1] + b[1] / points.length, a[2] + b[2] / points.length], [0, 0, 0])));
      expect(played.some(([x, y, far]) => far > 0 && Math.abs(x) < most && Math.abs(y) < most)).toBe(true);
    }), { numRuns: 300 });
  });

  it("goes the short way round, and one way round only, wherever it comes from and goes to", () => {
    const angle = fc.double({ min: -180, max: 180, noNaN: true }), sway = fc.double({ min: -6, max: 6, noNaN: true });
    fc.assert(fc.property(angle, angle, fc.array(sway, { minLength: 30, maxLength: 30 }), (a, b, sways) => {
      const at = (round: number): View => ({ at: [0, 0, 0], round, down: 10, away: 100, lens: 0.2, close: 0 }), about = shortest(at(a), at(b));
      expect(Math.abs(about)).toBeLessThanOrEqual(180);
      // Both ends sway a little while it goes.
      const seen = sways.map((d, i) => blend(at(a + d / 6), at(b + d), (i + 1) / 31, about));
      seen.slice(1).forEach((v, i) => expect(Math.abs(shortest(seen[i]!, v))).toBeLessThan(180 / 31 + 13));
      expect(Math.abs(shortest(blend(at(a), at(b), 0.999999, about), at(b)))).toBeLessThan(0.01);
    }), { numRuns: 300, examples: [[0, -179.9, Array(30).fill(3)], [0, 180, Array.from({ length: 30 }, (_, i) => (i % 2 ? 5 : -5))]] });
  });

  it("after a hand it stays with everybody until the music sets out again", () => {
    const { camera, all } = start([[{ x: -150, y: 0, w: 20, h: 100, round: 10, down: 20 }, [[0, 40, 60]]], [{ x: 150, y: 0, w: 20, h: 100, round: 10, down: 20 }, [[20, 20, 60]]]], 2.5);
    expect(inside(camera.view(8), 2.5, all)).toBe(false);
    camera.go(null);
    expect(inside(camera.view(8), 2.5, all)).toBe(true);
    camera.tame = false;
    expect(inside(camera.view(8), 2.5, all)).toBe(false);
  });

  it("knows the outermost points of a cloud well enough to frame it", () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.integer({ min: -99, max: 99 }), fc.integer({ min: -99, max: 99 }), fc.integer({ min: 0, max: 99 })), { minLength: 1, maxLength: 60 }), (points) => {
      const few = outermost(points as unknown as Vec3[]);
      for (const k of [0, 1, 2]) expect(Math.max(...points.map((p) => p[k]!)) - Math.max(...few.map((p) => p[k]!))).toBeLessThan(12);
    }), { examples: [[[[72, -59, 78], [-17, -52, 76], [-56, 49, 76], [-11, -30, 90]]]] });
  });

  it("goes from one view to another the short way round, and arrives", () => {
    const at = (round: number): View => ({ at: [0, 0, 0], round, down: 10, away: 100, lens: 0.2, close: 0 });
    expect(Math.abs(blend(at(170), at(-170), 0.5).round)).toBeCloseTo(180);
    expect(blend(at(0), at(40), 1)).toEqual(at(40));
  });
});
