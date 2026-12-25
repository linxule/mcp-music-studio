/** The drummer's place: which piece sounds a note, where the feet go, and what every stick falls on. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { DRUM_NAMES, KIT } from "../src/sound/gm";
import { agogo, drumKit, drumPiece, toms, woodblocks, type Figure } from "../src/stage/figures";
import { Camera, shotOf } from "../src/stage/camera";
import { inSpace } from "../src/stage/hold";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import { about, placed, seenAt, turned } from "../src/stage/ink/space";
import { pick } from "../src/stage/pick";
import { Scene } from "../src/stage/scene";
import { add, scale, type Part, type Vec3 } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";
import { Sticks, type StickAt } from "../src/stage/sticks";

const player = (program: number, pitches: readonly number[]) => playersFrom(pitches.map((pitch, i): Sound => ({ id: i, voice: 0, program, pitch, at: 1 + i, hold: 0.5, release: 0.1, gain: 1, fades: 1 })))[0]!;
/** The stick that is on something when the first note sounds. */
const stroke = (program: number, ...pitches: number[]) => { const p = player(program, pitches); return new Sticks(figureOf(p).figure, p.notes, instrumentOf(p).struck).at(1).find((s) => Math.abs(s.lift) < 1e-9); };
const kit = drumKit(true), of = (key: string, figure: Figure = kit) => figure.parts.filter((p) => p.key === key);
const middle = ({ box: { min, max } }: Part) => [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2] as const;

/** Is `p` in something solid? */
function within({ faces, box: { min, max } }: Part, p: Vec3): boolean {
  if (p.some((v, i) => v < min[i]! || v > max[i]!)) return false;
  let over = 0;
  for (const { pts, n } of faces) {
    if (Math.abs(n[2]) < 1e-6) continue;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = [pts[i]!, pts[j]!]; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside; }
    if (inside && pts[0]![2] - (n[0] * (p[0] - pts[0]![0]) + n[1] * (p[1] - pts[0]![1])) / n[2] > p[2]) over++;
  }
  return over % 2 === 1;
}
const along = ({ tip, along }: StickAt, from = 0, to = 40) => Array.from({ length: (to - from) * 2 + 1 }, (_, i) => add(tip, scale(along, from + i / 2)));

describe("a drum kit", () => {
  it("has a piece for every note that it lights, and each can be pressed", () => {
    for (let p = KIT[0]; p <= KIT[1]; p++) for (const key of kit.light([p])) expect(kit.parts.some((part) => part.key === key || part.limb === key), `${p} ${key}`).toBe(true);
    for (const key of new Set(kit.parts.flatMap((p) => p.key ?? []))) expect(kit.light([kit.pitchOf(key)!]), key).toContain(key);
  });

  it("has a place for every drum, also for what is on no kit, and a stick or a foot goes there, but for a shaker, which moves by itself", () => {
    for (let p = KIT[0]; p <= KIT[1]; p++) {
      const [piece] = kit.light([p]), name = `${p} ${DRUM_NAMES[p - 35] ?? ""}`;
      expect(of(piece!).length, name).toBeGreaterThan(0);
      if (/kick/.test(piece!) || p === 44) { expect(stroke(128, p), name).toBeUndefined(); expect(kit.light([p]), name).toContain(p === 44 ? "d:hatfoot" : "beater"); continue; }
      if (piece === "d:shaker") { expect(stroke(128, p), name).toBeUndefined(); expect(kit.moves, name).toHaveProperty(piece); continue; }
      const { tip } = stroke(128, p)!, [x, y] = middle(of(piece!)[0]!), { min, max } = of(piece!)[0]!.box;
      expect(Math.hypot((tip[0] - x) / (max[0] - min[0]), (tip[1] - y) / (max[1] - min[1])), name).toBeLessThan(0.5);
    }
    const on = (name: string) => drumPiece(35 + DRUM_NAMES.indexOf(name));
    expect(["hand-clap", "tambourine", "maracas", "hi-bongo", "low-bongo", "open-hi-conga", "low-conga", "claves", "high-agogo", "open-triangle"].map(on)).toEqual(["snare", "hat", "shaker", "tom1", "tom2", "tom2", "ftom", "block", "cowbell", "ride"]);
    // A triangle is not the ride's bow.
    const [u, v] = middle(of("d:ride")[0]!); for (const p of [80, 81]) { const { tip } = stroke(128, p)!; expect(Math.hypot(tip[0] - u, tip[1] - v)).toBeLessThan(7.6); }
  });

  it("strikes a piece once, whatever sounds on it at the same time", () => {
    const at = (...pitches: number[]) => new Sticks(kit, pitches.map((pitch, id) => ({ id, pitch, start: 1, end: 1.4, volume: 1, loud: 1, fades: 1 }))).at(1).filter((s) => Math.abs(s.lift) < 1e-9).length;
    expect([at(38, 39), at(42, 54), at(39, 42), at(39)]).toEqual([1, 1, 2, 1]);
  });

  it("shuts the hi-hat with the foot, and opens it", () => {
    expect(kit.light([44])).toEqual(["d:hat", "d:hatfoot"]);
    expect(kit.light([46])).toEqual(["d:hat", "open"]);
    const [upper, lower] = of("d:hat").map((p) => p.box);
    // Shut, and yet two: closer than a millimetre their seam cannot be seen.
    expect(upper!.min[2] - lower!.max[2]).toBeLessThan(0.2);
    expect(upper!.min[2] - lower!.max[2]).toBeGreaterThan(0.1);
  });

  it("leaves room for a shoe on both pedals", () => {
    // From the toe to a heel that stands on the floor behind the plate.
    const boards = [of("d:hatfoot")[0]!, of("d:kick").find((p) => p.mat === "chrome")!];
    for (const board of boards) {
      const { min, max } = board.box, in_ = ([x, y, z]: Vec3) => x > min[0] && x < max[0] && y > min[1] + 4 && y < max[1] + 8 && z < 16 && z > (y > max[1] + 2.5 ? 0.6 : max[2] - ((y - min[1]) / (max[1] - min[1])) * 7.8 + 0.2);
      for (const part of kit.parts) if (part !== board && part.limb !== "beater") for (const { pts } of part.faces) pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length]!;
        for (let k = 0; k <= 20; k++) expect(in_(add(scale(a, 1 - k / 20), scale(b, k / 20))), `${part.key ?? part.mat} over ${board.key}`).toBe(false);
      });
    }
  });

  it("is sat at behind the snare", () => {
    const [stool, snare] = [middle(kit.parts.find((p) => p.mat === "seat")!), middle(of("d:snare")[0]!)];
    expect(Math.abs(stool[0] - snare[0])).toBeLessThan(6);
    expect(stool[1]).toBeGreaterThan(snare[1] + 30);
  });

  it("throws the beater against the skin, from well before it", () => {
    const felt = kit.parts.find((p) => p.limb === "beater" && p.key)!, [at, deg, axis] = kit.hinges!.get("beater")!, skin = 61.4;
    const nearest = (down: number) => { const pose = about(inSpace(at), turned(axis!, deg * down)); return Math.min(...felt.faces.flatMap((f) => f.pts.map((p) => -placed(pose, inSpace(p))[1]))); };
    expect(nearest(0)).toBeGreaterThan(skin + 8);
    expect(nearest(1)).toBeCloseTo(skin, 5);
  });

  it("is struck without a stick going through anything", () => {
    for (let pitch = KIT[0]; pitch <= KIT[1]; pitch++) if (!/kick|shaker/.test(kit.light([pitch])[0]!) && pitch !== 44) {
      const s = stroke(128, pitch)!;
      expect(s, `${pitch}`).toBeDefined();
      for (const p of along(s)) for (const part of kit.parts) if (part.limb !== "d:shaker") expect(within(part, p), `${pitch} through ${part.key ?? part.mat}`).toBe(false);
    }
  });

  it("has the side stick lie across the snare, and the ride's bell struck on the bell", () => {
    const [x, y] = middle(of("d:snare")[0]!), { max } = of("d:snare")[0]!.box, lies = along(stroke(128, 37)!), from = ([a, b]: Vec3) => Math.hypot(a - x, b - y);
    expect(from(lies[0]!)).toBeLessThan(17.8 - 4);
    const rim = lies.findIndex((p, i) => i > 10 && from(p) > 18), over = lies[rim]![2] - max[2];
    expect(over).toBeGreaterThan(0.6); expect(over).toBeLessThan(1.1);
    expect((lies.length - rim) / 2).toBeGreaterThan(7);
    const [u, v] = middle(of("d:ride")[0]!), out = (pitch: number) => { const { tip } = stroke(128, pitch)!; return Math.hypot(tip[0] - u, tip[1] - v); };
    expect(out(53)).toBeLessThan(7.6); expect(out(51)).toBeGreaterThan(12);
  });

  it("brings a shaker only for whoever shakes it, and lets a cymbal that is heard backwards ring", () => {
    expect(figureOf(player(128, [36, 38])).figure.parts.some((p) => p.key === "d:shaker")).toBe(false);
    for (const p of [70, 82]) expect(figureOf(player(128, [36, p])).figure.parts.some((p) => p.key === "d:shaker")).toBe(true);
    for (const p of [36, 49, 60, 84]) expect(figureOf(player(119, [p])).figure.light([p])).toEqual(["d:crash"]);
  });
});

it.each([["the cowbell and the block of a kit", 128, [56, 76]], ["agogo bells", 113, [60, 72]], ["woodblocks", 115, [60, 63, 66, 69, 72]]] as const)("%s: what one sees into stays dark while they sound, and a press on it is one on them", (_, program, pitches) => {
  const own = player(program, pitches), scene = new Scene([own], 2), seat = scene.seats[0]!, camera = new Camera(scene.seats, [own]);
  camera.aspect = 2; camera.go(0, false, seat.hands);
  const shot = shotOf(camera.view(0, false));
  for (const pitch of pitches) {
    const [key] = seat.figure.light([pitch]), { box } = seat.figure.parts.find((p) => p.key === key)!;
    const mouth = seat.figure.parts.find((p) => p.mat === "hollow" && Math.abs(p.box.min[1] - box.max[1]) < 0.05 && p.box.min[0] > box.min[0] && p.box.max[0] < box.max[0])!;
    expect(mouth.key).toBeUndefined();
    for (const k of [0.2, 0.5, 0.8]) {
      const [x, y] = seenAt(shot, 2, placed(seat.body, inSpace([mouth.box.min[0] + k * (mouth.box.max[0] - mouth.box.min[0]), mouth.box.max[1], (mouth.box.min[2] + mouth.box.max[2]) / 2])));
      expect(pick(scene.seats, shot, 2, x, y)?.key, `${key} ${k}`).toBe(key);
    }
  }
});

describe("what stands in a row", () => {
  it.each([["toms", 117, toms, 4], ["synth drums", 118, toms, 4], ["woodblocks", 115, woodblocks, 5], ["agogo bells", 113, agogo, 2]] as const)("%s: the lowest and largest at the left, and a line that rises goes to the right", (_, program, make, n) => {
    for (const [low, high] of [[60, 60], [60, 72], [36, 84], [59, 62]] as const) {
      const row = make(low, high), all = Array.from({ length: n }, (_, i) => of(`b${i}`, row)[0]!), at = (p: number) => Number(row.light([p])[0]!.slice(1));
      all.forEach((part, i) => {
        expect(row.light([row.pitchOf(`b${i}`)!])).toEqual([`b${i}`]);
        if (!i) return;
        expect(middle(part)[0]).toBeGreaterThan(middle(all[i - 1]!)[0]);
        expect(part.box.max[0] - part.box.min[0]).toBeLessThan(all[i - 1]!.box.max[0] - all[i - 1]!.box.min[0]);
      });
      for (let p = low; p < high; p++) expect(at(p + 1)).toBeGreaterThanOrEqual(at(p));
      if (high - low >= 12) expect([at(low), at(high)]).toEqual([0, n - 1]);
    }
    expect(figureOf(player(program, [60, 72])).figure.light([60, 72])).toEqual(["b0", `b${n - 1}`]);
    const { tip } = stroke(program, 60, 72)!, { min, max } = of("b0", make(60, 72))[0]!.box;
    expect(tip[0] > min[0] && tip[0] < max[0] && tip[1] > min[1] && tip[1] < max[1] && tip[2] < max[2] + 1).toBe(true);
  });
});
