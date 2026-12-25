// The saxophones (src/stage/figures/saxophone.ts): which hole a note comes out of, which cups lie shut, what a finger works, and where the hands are.
import { describe, expect, it } from "vitest";
import { saxophone } from "../src/stage/figures";
import { inSpace } from "../src/stage/hold";
import { instrumentOf } from "../src/stage/instruments";
import { aimed } from "../src/stage/ink/space";
import type { Vec3 } from "../src/stage/solids";

const ALL = [[64, 2], [65, 9], [66, 14], [67, 21]] as const;
/** From the top: a cup, whether it stands open, and the written note that comes out of it if it is the first that is open. */
const HOLES: readonly (readonly [key: string, open: boolean, note: number])[] = [
  ["Cv", true, 73], ["Sc", false, 72], ["L1", true, 72], ["Bv", true, 71], ["Sb", false, 70], ["L2", true, 70], ["L3", true, 69], ["Gs", false, 68], ["Gv", true, 67], ["Fc", false, 66], ["R1", true, 66], ["R2", true, 65], ["R3", true, 64],
  ["Eb", false, 63], ["C", true, 62], ["Ck", false, 61], ["Bk", true, 60], ["Bl", true, 59], ["A", true, 58],
];
/** Above them, all shut: for the highest notes, and for the octave. */
const HIGH = ["Hf", "Fk", "Se", "Pe", "Pd", "Vent"];

type Figure = ReturnType<typeof saxophone>;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const middle = (p: readonly Vec3[]) => [0, 1, 2].map((k) => p.reduce((sum, v) => sum + v[k]!, 0) / p.length) as unknown as Vec3;
const points = (p: Figure["parts"][number]) => p.faces.flatMap((f) => f.pts);
/** Each cup with the chimney it is on: where that is, how far the cup is from it, and how much further when its key is pressed. */
const cupsOf = (fig: Figure) => fig.parts.flatMap((cup, i) => {
  const wall = fig.parts[i - 1];
  if (!cup.limb || !wall || wall.key || wall.mat !== "brass") return [];
  const [at, deg] = fig.hinges!.get(cup.limb)!, w = (-deg * Math.PI) / 180, from = middle(points(wall)), to = middle(points(cup)), way = [0, 1, 2].map((k) => to[k]! - from[k]!) as unknown as Vec3, out = way.map((x) => x / Math.hypot(...way)) as unknown as Vec3;
  const turned: Vec3 = [at[0] + (to[0] - at[0]) * Math.cos(w) - (to[1] - at[1]) * Math.sin(w), at[1] + (to[0] - at[0]) * Math.sin(w) + (to[1] - at[1]) * Math.cos(w), to[2]];
  return [{ key: cup.key!, at: from, gap: Math.min(...points(cup).map((v) => dot(v, out))) - Math.max(...points(wall).map((v) => dot(v, out))), goes: dot(turned, out) - dot(to, out) }];
});

describe.each(ALL)("saxophone %i", (program, by) => {
  const fig = saxophone(program), curved = program !== 64, low = program === 67, cups = cupsOf(fig), holes = HOLES.filter(([key]) => key !== "A" || low);
  const lights = (written: number, pressed?: string) => new Set(fig.light([written - by], { pressed }));

  it("has every hole of a real one, in the order of its notes", () => {
    // 25, on a baritone one more; the one over a bent neck is made otherwise.
    expect(cups.map((c) => c.key).sort()).toEqual([...HIGH, ...holes.map(([key]) => key), ...(curved && !low ? [] : ["Neck"])].sort());
    const height = (key: string) => cups.find((c) => c.key === key)!.at[2], down = holes.map(([key]) => key), turn = curved ? down.indexOf("C") : down.length;
    // Down the tube to the bow, and up the bell. The vent for the octave is above them all.
    for (let i = 1; i < turn; i++) expect(height(down[i]!), `${down[i]} under ${down[i - 1]}`).toBeLessThan(height(down[i - 1]!));
    for (let i = turn + 1; i < down.length; i++) expect(height(down[i]!), `${down[i]} above ${down[i - 1]}`).toBeGreaterThan(height(down[i - 1]!));
    for (const key of HIGH) expect(height(key), key).toBeGreaterThan(height("Cv"));
  });

  it("has its holes as far apart as its notes need, and none out of its place", () => {
    // Half a wave, in centimetres; a hole is nearer than that, and by about as much as the one beside it.
    const half = (written: number) => 17250 / (440 * 2 ** ((written - by - 69) / 12)), height = (key: string) => cups.find((c) => c.key === key)!.at[2];
    const stack = holes.slice(0, holes.findIndex(([key]) => key === "R3") + 1), ratio = (height("Cv") - height("R3")) / (half(64) - half(73));
    expect(ratio).toBeGreaterThan(0.9); expect(ratio).toBeLessThan(1.05);
    // The side F sharp's is small, and small ones are higher up.
    const nearer = stack.filter(([key]) => key !== "Fc").map(([key, , note]) => [key, half(note) + height(key)] as const);
    nearer.slice(1).forEach(([key, n], i) => expect(Math.abs(n - nearer[i]![1]), `${nearer[i]![0]} and ${key}`).toBeLessThan(2.2));
  });

  it("lets each note out of its own hole, down to the bell, and with the keys beside the first fingering too", () => {
    const out = (lit: ReadonlySet<string>) => holes.find(([key, open]) => open !== lit.has(key))?.[2] ?? (low ? 57 : 58);
    for (let w = low ? 57 : 58; w <= 73; w++) expect(out(lights(w)), `${w}: ${[...lights(w)].join(" ")}`).toBe(w);
    // The small B flat, the side C and the side F sharp, as one plays them, and nothing of the first fingering with them.
    for (const [key, w, fingers] of [["Bis", 70, "L1"], ["Sc", 72, "L1"], ["Fa", 66, "L1 L2 L3 R1"]] as const) {
      const lit = lights(fig.pitchOf(key)! + by, key);
      expect([fig.pitchOf(key)! + by, out(lit), [...lit].filter((k) => /^([LR]\d|S.|Bis|Fa)$/.test(k)).sort().join(" ")]).toEqual([w, w, [key, ...fingers.split(" ")].sort().join(" ")]);
    }
    expect([...lights(89, "Ff")].sort()).toEqual(["Bv", "Cv", "Ff", "Fk", "L2", "Neck", "Oct", "blow"]);
  });

  it("opens what lies shut, and shuts what stands open", () => {
    const shut = new Set([...HIGH, "Neck", ...holes.filter(([, open]) => !open).map(([key]) => key)]);
    for (const { key, gap, goes } of cups) { expect(gap > 0.1, key).toBe(!shut.has(key)); expect(goes > 0, key).toBe(shut.has(key)); }
  });

  it("speaks an octave higher by the vent on the body up to G sharp, and by the upper one from A", () => {
    for (let w = 58; w <= 90; w++) expect(["Vent", "Neck"].filter((key) => lights(w).has(key)), `${w}`).toEqual(w < 74 ? [] : [w < 81 ? "Vent" : "Neck"]);
    expect(lights(90)).toContain("Hf");
  });

  it("lies in hands that are as large on one as on another", () => {
    const at = (key: string) => middle(points(fig.parts.find((p) => p.key === key)!)), span = (a: string, b: string) => Math.hypot(...[0, 1, 2].map((k) => at(a)[k]! - at(b)[k]!));
    // 5 and 6.8 cm on a Yamaha alto; 5 to 6 on a tenor and a baritone.
    for (const hand of ["L", "R"]) { expect(span(`${hand}1`, `${hand}3`)).toBeGreaterThan(3.5); expect(span(`${hand}1`, `${hand}3`)).toBeLessThan(7.5); }
  });
});

it("has a baritone's bell stand beside its body, and not lean away from it", () => {
  // From low B's cup up to low A's: on a real one 0 to 1.6 degrees.
  const at = new Map(cupsOf(saxophone(67)).map((c) => [c.key, c.at])), [, y, z] = at.get("Bk")!, [, top, high] = at.get("A")!;
  expect(high - z).toBeGreaterThan(20); expect((Math.atan2(Math.abs(top - y), high - z) * 180) / Math.PI).toBeLessThan(2);
});

it("ends below the middle, but a baritone beside the left hand; and a straight one is held as a clarinet is", () => {
  // How deep one can look into the bell, against the whole height.
  const bell = (program: number) => { const fig = saxophone(program), { box } = fig.parts.find((p) => p.mat === "hollow")!; return (box.min[2] + box.max[2]) / 2 / fig.size[2]; };
  expect([65, 66].every((p) => bell(p) > 0.3 && bell(p) < 0.45)).toBe(true);
  expect(bell(67)).toBeGreaterThan(0.6);
  // How far from upright its tube is.
  const lean = (program: number) => { const { pose } = instrumentOf({ program, low: 60 }).hold(saxophone(program), { sits: false, face: 0 }), up = aimed(pose, inSpace([0, 0, 1])); return (Math.acos(up[2] / Math.hypot(...up)) * 180) / Math.PI; };
  expect([64, 65, 66, 67].map((p) => lean(p) > 30 && lean(p) < 50)).toEqual([true, false, false, false]);
});
