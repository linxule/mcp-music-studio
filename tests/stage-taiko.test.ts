/** The taiko: what is counted on it, which note is struck where, and by which hand. */
import { describe, expect, it } from "vitest";
import type { Figure } from "../src/stage/figures";
import { Camera, shotOf } from "../src/stage/camera";
import { placed, seenAt } from "../src/stage/ink/space";
import { inSpace } from "../src/stage/hold";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import { labelOf, shortName } from "../src/stage/labels";
import { pick } from "../src/stage/pick";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";
import { Sticks } from "../src/stage/sticks";

const player = (...pitches: number[]) => playersFrom(pitches.map((pitch, i) => ({ id: i, voice: 0, program: 116, pitch, at: i * 0.4, hold: 0.3, release: 0.2, gain: 1, fades: 1 })))[0]!;
const drum = (...pitches: number[]): Figure => figureOf(player(...pitches)).figure;
const has = (figure: Figure, key: string) => figure.parts.find((p) => p.key === key && p.faces.length)!;

describe("the taiko", () => {
  it("has the measures of a nagado-daiko of 1.6 shaku, upright on its frame", () => {
    const { parts, size } = drum(48), barrel = parts.filter((p) => p.mat === "lacquer").find((p) => p.box.max[2] - p.box.min[2] > 40)!;
    expect(barrel.box.max[0] - barrel.box.min[0]).toBeCloseTo(56.4, 0);
    expect(size[2]).toBe(66);
    expect(Math.min(...parts.map((p) => p.box.min[2]))).toBe(0);
    const skins = parts.filter((p) => p.mat === "skin");
    expect(Math.min(...skins.map((p) => p.box.min[2]))).toBe(6);
    expect(Math.max(...skins.map((p) => p.box.max[2]))).toBe(66);
  });

  it("has every tack on the skin: one that sinks in loses its outline", () => {
    const rows = drum(48).parts.filter((p) => p.mat === "lacquer" && p.box.max[2] - p.box.min[2] < 10), mid = drum(48).size[0] / 2;
    expect(rows).toHaveLength(2);
    for (const { faces } of rows) for (const [x, y, z] of faces.flatMap((f) => f.pts)) expect(Math.hypot(x - mid, y - mid)).toBeGreaterThan(28.2 - 4.2 * ((z - 36) / 30) ** 2 + 0.45);
  });

  it("is not called a drum, which is a word for the kit", () => {
    expect([116, 114, 118].map((program) => shortName(labelOf(program)))).toEqual(["Taiko", "Steel Drums", "Drum"]);
  });

  it("strikes the middle, and the edge for what is an octave or more over the part's lowest note", () => {
    for (let low = 24; low <= 72; low++) {
      const figure = drum(low, low + 24);
      for (let p = low; p <= low + 24; p++) expect(figure.light([p]), `${p} over ${low}`).toEqual([p - low < 12 ? "don" : "ka"]);
      expect(figure.light([low, low + 5])).toEqual(["don"]);
      expect(figure.light([low, low + 12])).toEqual(["don", "ka"]);
      for (const key of ["don", "ka"]) expect(figure.light([figure.pitchOf(key)!])).toEqual([key]);
    }
    // A part that stays within an octave, however high, never leaves the skin.
    expect(drum(72, 76, 83).light([72, 76, 83])).toEqual(["don"]);
  });

  it("has the edge round the middle and over the tacks, and both look up", () => {
    const figure = drum(48), [don, ka] = [has(figure, "don"), has(figure, "ka")], tacks = figure.parts.filter((p) => p.mat === "lacquer" && p.box.min[2] > 50)[0]!;
    expect(don.box.min[0]).toBeGreaterThan(ka.box.min[0] + 3);
    expect(don.box.max[2]).toBe(ka.box.max[2]);
    // They overlap a little, the middle below: rings of so many and so many sides leave gaps.
    const reach = (part: typeof don) => part.faces.flatMap((f) => f.pts).map(([x, y]) => Math.hypot(x - figure.size[0] / 2, y - figure.size[1] / 2));
    expect(Math.max(...reach(don))).toBeGreaterThan(Math.min(...reach(ka)) + 0.1);
    expect(ka.box.min[2]).toBeGreaterThan(tacks.box.max[2] - 0.5);
    for (const part of [don, ka]) expect(part.faces.some((f) => f.n[2] > 0.99) && !part.faces.some((f) => f.n[2] < -0.3)).toBe(true);
  });

  it("is pressed where it is struck, all round its edge", () => {
    const players = [player(48, 60)], { seats } = new Scene(players, 2), camera = new Camera(seats, players), seat = seats[0]!, [w, , top] = seat.figure.size;
    camera.aspect = 2; camera.go(0, false, seat.hands);
    const shot = shotOf(camera.view(0, false)), at = (r: number, deg: number) => { const a = (deg * Math.PI) / 180, [x, y] = seenAt(shot, 2, placed(seat.body, inSpace([w / 2 + r * Math.cos(a), w / 2 + r * Math.sin(a), top]))); return pick(seats, shot, 2, x, y)?.key; };
    for (let deg = 0; deg < 360; deg += 15) expect([at(21.5, deg), at(17, deg)], `${deg}`).toEqual(["ka", "don"]);
  });

  it("is struck by two hands in turn, each on its own side, with the sticks on the skin", () => {
    const who = player(48, 48, 48, 60, 60, 60), { figure } = figureOf(who), { struck, hold } = instrumentOf(who), sticks = new Sticks(figure, who.notes, struck), mid = figure.size[0] / 2;
    const seen = new Set<string>();
    who.notes.forEach((n, i) => {
      const at = sticks.at(n.start), hand = at[0]!.lift < at[1]!.lift ? 0 : 1, { tip, along } = at[hand]!, r = Math.hypot(tip[0] - mid, tip[1] - mid);
      expect(at[hand]!.lift).toBeCloseTo(0, 5);
      expect(Math.sign(tip[0] - mid)).toBe(hand ? 1 : -1);
      if (i < 3) expect(r).toBeLessThan(6); else { expect(r).toBeGreaterThan(19.5); expect(r).toBeLessThan(24); }
      // The lowest point of its end, 1.25 from its middle, touches and does not go in.
      expect(tip[2] - 1.25 * Math.hypot(along[0], along[1]) - figure.size[2]).toBeGreaterThan(-0.05);
      expect(tip[2] - 1.25 - figure.size[2]).toBeLessThan(0.1);
      seen.add(`${hand} ${i < 3}`);
    });
    expect(seen.size).toBe(4);
    // Whoever plays is behind it, and the sticks come from there; the audience is toward -y.
    const { pose } = hold(figure, { sits: false, face: 0 }), { tip, along } = sticks.at(0)[0]!, [here, hand] = [tip, tip.map((v, k) => v + along[k]! * 40) as unknown as typeof tip].map((p) => placed(pose, inSpace(p)));
    expect(hand![1]).toBeGreaterThan(here![1] + 20);
  });
});
